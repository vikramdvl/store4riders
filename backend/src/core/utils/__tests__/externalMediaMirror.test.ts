import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockIsS3Configured, mockGetPublicCdnBaseUrl, mockImportAndUploadImages } = vi.hoisted(() => ({
  mockIsS3Configured: vi.fn(() => true),
  mockGetPublicCdnBaseUrl: vi.fn(() => "https://d2zuvpvc0pfkya.cloudfront.net"),
  mockImportAndUploadImages: vi.fn(),
}));

vi.mock("../../storage/s3", () => ({
  isS3Configured: mockIsS3Configured,
  getPublicCdnBaseUrl: mockGetPublicCdnBaseUrl,
}));

vi.mock("../../../modules/upload/upload.service", () => ({
  UploadService: {
    importAndUploadImages: mockImportAndUploadImages,
  },
}));

import {
  createMirrorContext,
  formatMediaMirrorWarningMessage,
  isExternalMirrorableImageUrl,
  mirrorExternalImageUrl,
  mirrorProductMediaUrls,
  mirrorVariantUpdateSet,
} from "../externalMediaMirror";

describe("externalMediaMirror — Admin Save & CSV Import CDN Mirroring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsS3Configured.mockReturnValue(true);
    mockGetPublicCdnBaseUrl.mockReturnValue("https://d2zuvpvc0pfkya.cloudfront.net");
  });

  describe("isExternalMirrorableImageUrl", () => {
    it("identifies third-party vendor/CDN URLs as mirrorable", () => {
      expect(
        isExternalMirrorableImageUrl(
          "https://d32yu5nuptb5qv.cloudfront.net/products/SCX-1/original/product_1752415144_7809344.webp"
        )
      ).toBe(true);
      expect(
        isExternalMirrorableImageUrl("https://solacegears.com/cdn/shop/files/Thrift_Blue.png?v=1785994621")
      ).toBe(true);
      expect(
        isExternalMirrorableImageUrl("https://skm-global.b-cdn.net/wp-content/uploads/2022/11/SMK_GL136.png")
      ).toBe(true);
      expect(
        isExternalMirrorableImageUrl("https://cdn.shopify.com/s/files/1/0969/2790/8120/files/BB-BM-004.webp")
      ).toBe(true);
    });

    it("skips Store4Riders CDN, active/legacy S3 buckets, presigned URLs, local paths, and non-URLs", () => {
      expect(
        isExternalMirrorableImageUrl("https://d2zuvpvc0pfkya.cloudfront.net/uploads/123-helmet.webp")
      ).toBe(false);
      expect(
        isExternalMirrorableImageUrl(
          "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/m/a/maddog.jpg"
        )
      ).toBe(false);
      expect(
        isExternalMirrorableImageUrl(
          "https://store4riders-media.s3.ap-south-1.amazonaws.com/catalog/product/m/a/maddog.jpg"
        )
      ).toBe(false);
      expect(
        isExternalMirrorableImageUrl(
          "https://s3.ap-south-2.amazonaws.com/store4riders/brand-logos/maddog-logo-2.png"
        )
      ).toBe(false);
      expect(
        isExternalMirrorableImageUrl(
          "https://example.com/photo.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=deadbeef"
        )
      ).toBe(false);
      expect(isExternalMirrorableImageUrl("https://www.store4riders.com/images/banner.webp")).toBe(false);
      expect(isExternalMirrorableImageUrl("http://localhost:3000/test.jpg")).toBe(false);
      expect(isExternalMirrorableImageUrl("http://127.0.0.1/secret.png")).toBe(false);
      expect(isExternalMirrorableImageUrl("/uploads/local.webp")).toBe(false);
      expect(isExternalMirrorableImageUrl("/no-image.svg")).toBe(false);
      expect(isExternalMirrorableImageUrl("data:image/png;base64,abc")).toBe(false);
      expect(isExternalMirrorableImageUrl("blob:https://www.store4riders.com/123")).toBe(false);
      expect(isExternalMirrorableImageUrl("<table><tr><td>S</td></tr></table>")).toBe(false);
      expect(isExternalMirrorableImageUrl("")).toBe(false);
    });
  });

  describe("mirrorExternalImageUrl", () => {
    it("is a complete no-op when S3 is not configured", async () => {
      mockIsS3Configured.mockReturnValue(false);
      const url = "https://solacegears.com/cdn/shop/files/Thrift_Blue.png";
      expect(await mirrorExternalImageUrl(url, "Thrift Blue")).toBe(url);
      expect(mockImportAndUploadImages).not.toHaveBeenCalled();
    });

    it("mirrors external URLs to CloudFront and deduplicates concurrent and repeated calls", async () => {
      const source = "https://d32yu5nuptb5qv.cloudfront.net/products/SCX-1/original/scout.webp";
      const hosted = "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1799000000-scout.webp";

      mockImportAndUploadImages.mockResolvedValue({
        imported: [{ originalUrl: source, s3Url: hosted }],
        errors: [],
      });

      const ctx = createMirrorContext({ context: "test-dedupe" });
      const [r1, r2] = await Promise.all([
        mirrorExternalImageUrl(source, "Scout X", ctx),
        mirrorExternalImageUrl(source, "Scout X", ctx),
      ]);
      const r3 = await mirrorExternalImageUrl(source, "Scout X", ctx);

      expect(r1).toBe(hosted);
      expect(r2).toBe(hosted);
      expect(r3).toBe(hosted);
      expect(mockImportAndUploadImages).toHaveBeenCalledTimes(1);
    });

    it("normalizes Google Drive, Dropbox, and Imgur share links before mirroring and deduplicates with direct URLs", async () => {
      const driveShare = "https://drive.google.com/file/d/1AbCdEfGhIj/view?usp=sharing";
      const driveDirect = "https://lh3.googleusercontent.com/d/1AbCdEfGhIj";
      const hostedDrive = "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1799000002-drive.webp";

      const dropboxShare = "https://www.dropbox.com/s/xyz/helmet.png?dl=0";
      const imgurShare = "https://imgur.com/XyZ1234";

      mockImportAndUploadImages.mockImplementation(async (items: Array<{ url: string }>) => ({
        imported: items.map((it) => ({
          originalUrl: it.url,
          s3Url:
            it.url === driveDirect
              ? hostedDrive
              : `https://d2zuvpvc0pfkya.cloudfront.net/uploads/mirrored-${encodeURIComponent(it.url)}`,
        })),
        errors: [],
      }));

      const ctx = createMirrorContext({ context: "test-share-links" });
      const mirroredDrive = await mirrorExternalImageUrl(driveShare, "Drive Image", ctx);
      const mirroredDirect = await mirrorExternalImageUrl(driveDirect, "Drive Direct", ctx);
      expect(mirroredDrive).toBe(hostedDrive);
      expect(mirroredDirect).toBe(hostedDrive);
      expect(mockImportAndUploadImages).toHaveBeenCalledTimes(1);
      expect(mockImportAndUploadImages).toHaveBeenCalledWith([
        { url: driveDirect, altText: "Drive Image" },
      ]);

      await mirrorExternalImageUrl(dropboxShare, "Dropbox", ctx);
      expect(mockImportAndUploadImages).toHaveBeenLastCalledWith([
        { url: "https://www.dropbox.com/s/xyz/helmet.png?raw=1", altText: "Dropbox" },
      ]);

      await mirrorExternalImageUrl(imgurShare, "Imgur", ctx);
      expect(mockImportAndUploadImages).toHaveBeenLastCalledWith([
        { url: "https://i.imgur.com/XyZ1234.jpg", altText: "Imgur" },
      ]);
    });

    it("preserves original URL if upload returns a local fallback path or fails/throws", async () => {
      const localFallbackSource = "https://solacegears.com/cdn/shop/files/a.png";
      mockImportAndUploadImages.mockResolvedValueOnce({
        imported: [{ originalUrl: localFallbackSource, s3Url: "/uploads/123-a.webp" }],
        errors: [],
      });
      expect(await mirrorExternalImageUrl(localFallbackSource)).toBe(localFallbackSource);

      const errorSource = "https://solacegears.com/cdn/shop/files/missing.png";
      const warnCtx = createMirrorContext({ context: "test-warnings" });
      mockImportAndUploadImages.mockResolvedValueOnce({
        imported: [],
        errors: [{ url: errorSource, error: "External image exceeds maximum allowed size (15 MB)" }],
      });
      expect(await mirrorExternalImageUrl(errorSource, "Oversized", warnCtx)).toBe(errorSource);
      expect(warnCtx.warnings).toEqual([
        { url: errorSource, reason: "External image exceeds maximum allowed size (15 MB)" },
      ]);
      expect(
        formatMediaMirrorWarningMessage("Product updated successfully", warnCtx.warnings)
      ).toContain("1 external image could not be copied to CloudFront");
      expect(
        formatMediaMirrorWarningMessage("Product updated successfully", warnCtx.warnings)
      ).toContain("15 MB");
      expect(formatMediaMirrorWarningMessage("Product updated successfully", [])).toBe(
        "Product updated successfully"
      );

      const throwSource = "https://solacegears.com/cdn/shop/files/timeout.png";
      mockImportAndUploadImages.mockRejectedValueOnce(new Error("Request timed out"));
      expect(await mirrorExternalImageUrl(throwSource)).toBe(throwSource);
    });
  });

  describe("mirrorProductMediaUrls", () => {
    it("mirrors images, colorImages, variants, and image sizeChart without mutating input or non-image fields", async () => {
      const extHero = "https://d32yu5nuptb5qv.cloudfront.net/products/SCX-1/original/hero.webp";
      const extBlue = "https://solacegears.com/cdn/shop/files/blue.png";
      const extChart = "https://skm-global.b-cdn.net/size-chart.png";
      const ownCdn = "https://d2zuvpvc0pfkya.cloudfront.net/uploads/already-hosted.webp";

      mockImportAndUploadImages.mockImplementation(async (items: Array<{ url: string }>) => ({
        imported: items.map((it) => ({
          originalUrl: it.url,
          s3Url: `https://d2zuvpvc0pfkya.cloudfront.net/uploads/mirrored-${encodeURIComponent(
            it.url.split("/").pop() || "img.webp"
          )}`,
        })),
        errors: [],
      }));

      const original = {
        name: "MadDog Scout X",
        videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        colorSwatches: { Blue: "#0055FF" },
        images: [
          { url: extHero, altText: "Hero" },
          { url: ownCdn, altText: "Already hosted" },
        ],
        colorImages: {
          Black: extHero,
          Blue: extBlue,
        },
        variants: [
          {
            sku: "MD-BLU",
            imageUrl: extBlue,
            images: [{ url: extBlue, altText: "Blue Variant" }],
          },
        ],
        sizeChart: extChart,
        size_chart: extChart,
      };

      const mirrored = await mirrorProductMediaUrls(original, { context: "ProductService.createProduct" });

      // Original object untouched
      expect(original.images[0].url).toBe(extHero);
      expect(original.colorImages.Blue).toBe(extBlue);

      // All external URLs mirrored to Store4Riders CloudFront
      expect(mirrored.images[0].url).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/mirrored-hero.webp");
      expect(mirrored.images[1].url).toBe(ownCdn);
      expect(mirrored.colorImages.Black).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/mirrored-hero.webp");
      expect(mirrored.colorImages.Blue).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/mirrored-blue.png");
      expect(mirrored.variants[0].imageUrl).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/mirrored-blue.png");
      expect(mirrored.variants[0].images[0].url).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/mirrored-blue.png");
      expect(mirrored.sizeChart).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/mirrored-size-chart.png");
      expect(mirrored.size_chart).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/mirrored-size-chart.png");

      // Non-image fields preserved untouched
      expect(mirrored.videoUrl).toBe(original.videoUrl);
      expect(mirrored.colorSwatches).toEqual({ Blue: "#0055FF" });

      // Shared URLs (extHero x2, extBlue x3, extChart x2) uploaded strictly ONCE each
      expect(mockImportAndUploadImages).toHaveBeenCalledTimes(3);
    });
  });

  describe("mirrorVariantUpdateSet", () => {
    it("mirrors variants.$.imageUrl and variants.$.images while leaving other fields intact", async () => {
      const extVar = "https://solacegears.com/cdn/shop/files/red.jpg";
      const hostedVar = "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1799000001-red.webp";

      mockImportAndUploadImages.mockResolvedValueOnce({
        imported: [{ originalUrl: extVar, s3Url: hostedVar }],
        errors: [],
      });

      const patch = {
        "variants.$.price": 4999,
        "variants.$.stock": 12,
        "variants.$.imageUrl": extVar,
        "variants.$.images": [{ url: extVar, altText: "Red" }],
      };

      const mirrored = await mirrorVariantUpdateSet(patch, { context: "migrationWorker" });
      expect(mirrored["variants.$.price"]).toBe(4999);
      expect(mirrored["variants.$.stock"]).toBe(12);
      expect(mirrored["variants.$.imageUrl"]).toBe(hostedVar);
      expect(mirrored["variants.$.images"][0].url).toBe(hostedVar);
      expect(mockImportAndUploadImages).toHaveBeenCalledTimes(1);
    });
  });
});
