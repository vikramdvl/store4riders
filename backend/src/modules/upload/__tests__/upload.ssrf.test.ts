import { describe, it, expect, vi, afterEach } from "vitest";
import dns from "dns/promises";
import {
  assertSafeExternalUrl,
  fetchSafeExternalResponse,
  MAX_EXTERNAL_IMAGE_BYTES,
  readExternalImageBuffer,
} from "../upload.service";
import { hasValidUploadMagicBytes, resolveUploadMimeType } from "../upload.validator";

describe("UploadService SSRF Guard (assertSafeExternalUrl)", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("blocks non-HTTP(S) protocols", async () => {
    await expect(assertSafeExternalUrl("file:///etc/passwd")).rejects.toThrow(/HTTP and HTTPS/i);
    await expect(assertSafeExternalUrl("ftp://example.com/file.png")).rejects.toThrow(/HTTP and HTTPS/i);
  });

  it("blocks localhost and internal hostnames", async () => {
    await expect(assertSafeExternalUrl("http://localhost:4000/api/v1/health")).rejects.toThrow(/internal or local/i);
    await expect(assertSafeExternalUrl("http://metadata.internal/latest")).rejects.toThrow(/internal or local/i);
  });

  it("blocks private, loopback, and cloud metadata IPv4 addresses", async () => {
    await expect(assertSafeExternalUrl("http://127.0.0.1:4000/secret")).rejects.toThrow(/private or reserved/i);
    await expect(assertSafeExternalUrl("http://169.254.169.254/latest/meta-data/")).rejects.toThrow(/private or reserved/i);
    await expect(assertSafeExternalUrl("http://10.0.0.1/admin")).rejects.toThrow(/private or reserved/i);
    await expect(assertSafeExternalUrl("http://192.168.1.1/")).rejects.toThrow(/private or reserved/i);
  });

  it("blocks hostnames whose DNS resolves to a private or loopback IP (DNS rebinding / nip.io)", async () => {
    const lookupSpy = vi.spyOn(dns, "lookup").mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }] as any);
    await expect(assertSafeExternalUrl("https://127.0.0.1.nip.io/image.png")).rejects.toThrow(/resolves to a private or reserved/i);
    lookupSpy.mockRestore();
  });

  it("blocks HTTP redirects targeting private/metadata IPs and enforces max redirect hops", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 302,
        headers: new Headers({ location: "http://169.254.169.254/latest/meta-data/" }),
      });
    global.fetch = mockFetch as any;

    await expect(fetchSafeExternalResponse("https://vendor.example.com/pic.jpg")).rejects.toThrow(
      /private or reserved/i
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://vendor.example.com/pic.jpg",
      expect.objectContaining({ redirect: "manual" })
    );

    // Too many redirects
    mockFetch.mockReset();
    mockFetch.mockResolvedValue({
      ok: false,
      status: 302,
      headers: new Headers({ location: "https://vendor.example.com/next.jpg" }),
    });
    await expect(
      fetchSafeExternalResponse("https://vendor.example.com/start.jpg", { maxRedirects: 2 })
    ).rejects.toThrow(/Too many redirects/i);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("follows safe relative redirects cleanly", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 301,
        headers: new Headers({ location: "/cdn/final.webp" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "image/webp" }),
      });
    global.fetch = mockFetch as any;

    const { response, finalUrl } = await fetchSafeExternalResponse("https://vendor.example.com/old.jpg");
    expect(response.ok).toBe(true);
    expect(finalUrl).toBe("https://vendor.example.com/cdn/final.webp");
  });
});

describe("readExternalImageBuffer — content-type & size cap guards", () => {
  it("rejects non-image content-types before buffering body", async () => {
    const arrayBufferSpy = vi.fn();
    const res = {
      headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
      arrayBuffer: arrayBufferSpy,
    } as unknown as Response;

    await expect(readExternalImageBuffer(res)).rejects.toThrow(/non-image content-type/i);
    expect(arrayBufferSpy).not.toHaveBeenCalled();
  });

  it("rejects oversized content-length before buffering body", async () => {
    const arrayBufferSpy = vi.fn();
    const res = {
      headers: new Headers({
        "content-type": "image/png",
        "content-length": String(MAX_EXTERNAL_IMAGE_BYTES + 1024),
      }),
      arrayBuffer: arrayBufferSpy,
    } as unknown as Response;

    await expect(readExternalImageBuffer(res)).rejects.toThrow(/exceeds maximum allowed size/i);
    expect(arrayBufferSpy).not.toHaveBeenCalled();
  });

  it("aborts streaming reads when chunked payload exceeds maxBytes", async () => {
    const cancelSpy = vi.fn().mockResolvedValue(undefined);
    let reads = 0;
    const fakeStream = {
      getReader: () => ({
        read: async () => {
          reads++;
          if (reads <= 3) return { done: false, value: new Uint8Array(600) };
          return { done: true, value: undefined };
        },
        cancel: cancelSpy,
      }),
    };
    const res = {
      headers: new Headers({ "content-type": "image/webp" }),
      body: fakeStream,
    } as unknown as Response;

    await expect(readExternalImageBuffer(res, 1000)).rejects.toThrow(/exceeds maximum allowed size/i);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });
});

describe("Upload MIME & Magic Bytes Validation", () => {
  it("normalizes image/jpg and infers MIME when browser omits file.type", () => {
    expect(resolveUploadMimeType("image/jpg", "photo.jpg")).toBe("image/jpeg");
    expect(resolveUploadMimeType("", "banner.webp")).toBe("image/webp");
    expect(resolveUploadMimeType("text/html", "evil.html")).toBeNull();
  });

  it("validates image magic bytes and rejects spoofed HTML payloads", () => {
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const spoofedHtml = Buffer.from("<html><script>alert(1)</script></html>");

    expect(hasValidUploadMagicBytes(validPng, "image/png")).toBe(true);
    expect(hasValidUploadMagicBytes(validJpeg, "image/jpeg")).toBe(true);
    expect(hasValidUploadMagicBytes(spoofedHtml, "image/png")).toBe(false);
    expect(hasValidUploadMagicBytes(spoofedHtml, "image/jpeg")).toBe(false);
  });
});
