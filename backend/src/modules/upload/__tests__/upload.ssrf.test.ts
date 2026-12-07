import { describe, it, expect, vi } from "vitest";
import dns from "dns/promises";
import { assertSafeExternalUrl } from "../upload.service";
import { hasValidUploadMagicBytes, resolveUploadMimeType } from "../upload.validator";

describe("UploadService SSRF Guard (assertSafeExternalUrl)", () => {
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
