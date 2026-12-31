import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { IHomepageConfig } from "@store4riders/shared-types";

vi.mock("@/core/cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
  getOrSetSWR: vi.fn(async (_key: string, fetcher: () => Promise<any>) => fetcher()),
  bumpCacheVersion: vi.fn().mockResolvedValue("1"),
  markCacheDirty: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/core/storage/s3", () => ({
  uploadBufferToS3: vi.fn().mockResolvedValue("https://d2zuvpvc0pfkya.cloudfront.net/uploads/reel-test.webp"),
  isS3Configured: vi.fn().mockReturnValue(false),
  deleteS3ObjectsByUrls: vi.fn().mockResolvedValue(0),
}));

vi.mock("../homepage.repository", () => ({
  HomepageRepository: {
    getConfig: vi.fn(),
    updateSections: vi.fn(),
  },
}));

vi.mock("../../product/product.repository", () => ({
  ProductRepository: {
    findActiveSlugs: vi.fn(),
  },
}));

vi.mock("../../category/category.repository", () => ({
  CategoryRepository: {
    findAll: vi.fn(),
  },
}));

import { HomepageService } from "../homepage.service";
import { HomepageController } from "../homepage.controller";
import { HomepageRepository } from "../homepage.repository";
import { setCache, deleteCache } from "@/core/cache/redis";
import { deleteS3ObjectsByUrls, isS3Configured, uploadBufferToS3 } from "@/core/storage/s3";

function buildMinimalHomepageConfig(): IHomepageConfig {
  return {
    hero: {
      title: "Hero",
      subtitle: "Sub",
      ctaText: "Shop",
      ctaLink: "/products",
      bgImages: ["/heropic1.jpg"],
      showOverlay: true,
      slides: [],
    },
    seo: {
      metaTitle: "Store4Riders",
      metaDescription: "Riding Gear",
      metaKeywords: "helmets",
    },
    sections: {
      featuredProducts: { title: "Featured", subtitle: "", productIds: [] },
      categoriesShowcase: { title: "Categories", items: [] },
      gearShowcase: { title: "Gear", items: [] },
      ridersFavourites: { title: "Favourites", productIds: [] },
      socialMedia: {
        sectionTitle: "Store4Riders on Insta",
        instagramHandle: "store4riders",
        instagramProfileUrl: "https://www.instagram.com/store4riders/",
        reels: [],
        reelImages: [],
      },
      testimonials: { title: "Testimonials", items: [] },
      trustBadges: { items: [] },
    },
  };
}

describe("HomepageService Instagram Sync & Embed Fallback", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(setCache).mockResolvedValue(undefined as any);
    vi.mocked(deleteCache).mockResolvedValue(undefined as any);
    vi.spyOn(HomepageService, "mirrorInstagramThumbnail").mockImplementation(
      async (url: string) => url
    );
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("extractVideoData gracefully returns nulls when Instagram embed HTML is login-gated without video_url", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => "<html><body>Log in to Instagram</body></html>",
    }) as any;

    const data = await HomepageService.extractVideoData(
      "https://www.instagram.com/reel/DgW4PCkNsFN/"
    );

    expect(data).toEqual({
      videoUrl: null,
      viewsCount: null,
      likesCount: null,
    });
  });

  it("syncInstagramFeed preserves collaborative reels as embed when Meta Graph API omits media_url and embed HTML hides video_url", async () => {
    const baseConfig = buildMinimalHomepageConfig();
    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(baseConfig);
    vi.mocked(HomepageRepository.updateSections).mockImplementation(
      async (sections) => ({ ...baseConfig, sections })
    );

    globalThis.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/media?")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                id: "owned-1",
                media_type: "VIDEO",
                media_product_type: "REELS",
                media_url: "https://cdn.example.com/owned.mp4",
                thumbnail_url: "https://cdn.example.com/owned.jpg",
                permalink: "https://www.instagram.com/reel/OWNED123/",
                caption: "Owned Reel",
                timestamp: "2026-11-20T10:00:00+0000",
                like_count: 100,
              },
            ],
          }),
        };
      }
      if (url.includes("/collaborative_media?")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                id: "collab-1",
                media_type: "VIDEO",
                media_product_type: "REELS",
                // Meta Graph API omits media_url on collaborative_media
                thumbnail_url: "https://cdn.example.com/collab.jpg",
                permalink: "https://www.instagram.com/reel/DgW4PCkNsFN/",
                caption: "Collaborative Reel",
                timestamp: "2026-11-30T10:00:00+0000",
                like_count: 250,
              },
            ],
          }),
        };
      }
      if (url.includes("/tags?")) {
        return { ok: true, json: async () => ({ data: [] }) };
      }
      if (url.includes("instagram.com/reel/")) {
        // Simulate Instagram's login-gated /embed/ HTML with no video_url
        return {
          ok: true,
          text: async () => "<html><body>Login required</body></html>",
        };
      }
      // Profile endpoint
      return {
        ok: true,
        json: async () => ({ username: "store4riders", followers_count: 50000 }),
      };
    }) as any;

    const updated = await HomepageService.syncInstagramFeed("test-token", "test-account");
    const syncedReels = updated.sections.socialMedia?.reels || [];

    expect(syncedReels).toHaveLength(2);
    // Newest (collaborative reel) comes first
    expect(syncedReels[0].id).toBe("collab-1");
    expect(syncedReels[0].videoType).toBe("embed");
    expect(syncedReels[0].videoUrl).toBe("https://www.instagram.com/reel/DgW4PCkNsFN/");

    // Owned reel with direct MP4 stays upload
    expect(syncedReels[1].id).toBe("owned-1");
    expect(syncedReels[1].videoType).toBe("upload");
    expect(syncedReels[1].videoUrl).toBe("https://cdn.example.com/owned.mp4");
  });

  it("reuses already-mirrored CloudFront thumbnails without re-downloading or re-uploading to S3", async () => {
    const baseConfig = buildMinimalHomepageConfig();
    baseConfig.sections.socialMedia!.reels = [
      {
        id: "owned-1",
        title: "Owned Reel",
        thumbnailUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/existing-owned-1.webp",
        videoType: "upload",
        videoUrl: "https://cdn.example.com/owned.mp4",
        instagramUrl: "https://www.instagram.com/reel/OWNED123/",
        order: 1,
        isActive: true,
      },
    ];

    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(baseConfig);
    vi.mocked(HomepageRepository.updateSections).mockImplementation(
      async (sections) => ({ ...baseConfig, sections })
    );

    const mirrorSpy = vi.spyOn(HomepageService, "mirrorInstagramThumbnail");

    globalThis.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/media?")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                id: "owned-1",
                media_type: "VIDEO",
                media_product_type: "REELS",
                media_url: "https://cdn.example.com/owned.mp4",
                thumbnail_url: "https://scontent.cdninstagram.com/v/temp-thumb.jpg",
                permalink: "https://www.instagram.com/reel/OWNED123/",
                caption: "Owned Reel",
                timestamp: "2026-11-20T10:00:00+0000",
                like_count: 100,
              },
            ],
          }),
        };
      }
      if (url.includes("/collaborative_media?") || url.includes("/tags?")) {
        return { ok: true, json: async () => ({ data: [] }) };
      }
      if (url.includes("instagram.com/reel/")) {
        return { ok: true, text: async () => "<html></html>" };
      }
      return { ok: true, json: async () => ({ username: "store4riders" }) };
    }) as any;

    const updated = await HomepageService.syncInstagramFeed("test-token", "test-account");
    expect(mirrorSpy).not.toHaveBeenCalled();
    expect(updated.sections.socialMedia?.reels?.[0].thumbnailUrl).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/existing-owned-1.webp"
    );
  });

  it("getReelVideoUrlById resolves stored direct MP4 URLs and rejects unknown or non-video reels", async () => {
    const baseConfig = buildMinimalHomepageConfig();
    baseConfig.sections.socialMedia!.reels = [
      {
        id: "reel-mp4",
        title: "MP4 Reel",
        thumbnailUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/thumb.webp",
        videoType: "upload",
        videoUrl: "https://instagram.fixr3-4.fna.fbcdn.net/o1/v/t16/f2/m84/sample.mp4",
        instagramUrl: "https://www.instagram.com/reel/ABC/",
        order: 1,
        isActive: true,
      },
      {
        id: "reel-embed",
        title: "Embed Reel",
        thumbnailUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/thumb2.webp",
        videoType: "embed",
        videoUrl: "https://www.instagram.com/reel/XYZ/",
        instagramUrl: "https://www.instagram.com/reel/XYZ/",
        order: 2,
        isActive: true,
      },
    ];
    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(baseConfig);

    const resolved = await HomepageService.getReelVideoUrlById("reel-mp4");
    expect(resolved).toBe("https://instagram.fixr3-4.fna.fbcdn.net/o1/v/t16/f2/m84/sample.mp4");

    await expect(HomepageService.getReelVideoUrlById("reel-embed")).rejects.toThrow(/not found/i);
    await expect(HomepageService.getReelVideoUrlById("missing-id")).rejects.toThrow(/not found/i);
  });

  it("mirrorInstagramVideo uploads fbcdn MP4 to S3/CloudFront when S3 is configured and skips when S3 is not configured", async () => {
    vi.mocked(isS3Configured).mockReturnValue(false);
    const untouched = await HomepageService.mirrorInstagramVideo(
      "https://instagram.fixr3-4.fna.fbcdn.net/o1/v/t16/f2/m84/sample.mp4",
      "r1"
    );
    expect(untouched).toBe("https://instagram.fixr3-4.fna.fbcdn.net/o1/v/t16/f2/m84/sample.mp4");

    vi.mocked(isS3Configured).mockReturnValue(true);
    vi.mocked(uploadBufferToS3).mockResolvedValue(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/reel-r1.mp4"
    );
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-length": "1024" }),
      arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
    }) as any;

    const mirrored = await HomepageService.mirrorInstagramVideo(
      "https://instagram.fixr3-4.fna.fbcdn.net/o1/v/t16/f2/m84/sample.mp4",
      "r1"
    );
    expect(mirrored).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/reel-r1.mp4");
    expect(uploadBufferToS3).toHaveBeenCalledWith(expect.any(Buffer), "reel-r1.mp4", "video/mp4");
  });

  it("syncInstagramFeed deletes only evicted reel S3 URLs while preserving active ones", async () => {
    const baseConfig = buildMinimalHomepageConfig();
    baseConfig.sections.socialMedia!.reels = [
      {
        id: "kept-1",
        title: "Kept Reel",
        thumbnailUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/kept-thumb.webp",
        videoType: "upload",
        videoUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/kept-video.mp4",
        instagramUrl: "https://www.instagram.com/reel/KEPT1/",
        order: 1,
        isActive: true,
        timestamp: "2026-11-30T10:00:00+0000",
      },
      {
        id: "evicted-old",
        title: "Evicted Old Reel",
        thumbnailUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/evicted-thumb.webp",
        videoType: "upload",
        videoUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/evicted-video.mp4",
        instagramUrl: "https://www.instagram.com/reel/OLD25/",
        order: 2,
        isActive: true,
        timestamp: "2025-01-01T10:00:00+0000",
      },
    ];
    // Simulate 24 newer reels replacing evicted-old
    const freshItems = Array.from({ length: 24 }, (_, idx) => ({
      id: idx === 0 ? "kept-1" : `new-${idx}`,
      media_type: "VIDEO",
      media_product_type: "REELS",
      media_url: idx === 0 ? "https://cdn.example.com/kept.mp4" : `https://cdn.example.com/new-${idx}.mp4`,
      thumbnail_url: "https://cdn.example.com/thumb.jpg",
      permalink: idx === 0 ? "https://www.instagram.com/reel/KEPT1/" : `https://www.instagram.com/reel/NEW${idx}/`,
      caption: `Reel ${idx}`,
      timestamp: `2026-12-${String(24 - Math.min(idx, 23)).padStart(2, "0")}T10:00:00+0000`,
      like_count: 10,
    }));

    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(baseConfig);
    vi.mocked(HomepageRepository.updateSections).mockImplementation(
      async (sections) => ({ ...baseConfig, sections })
    );
    vi.mocked(deleteS3ObjectsByUrls).mockResolvedValue(2);

    globalThis.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/media?")) {
        return { ok: true, json: async () => ({ data: freshItems }) };
      }
      if (url.includes("/collaborative_media?") || url.includes("/tags?")) {
        return { ok: true, json: async () => ({ data: [] }) };
      }
      if (url.includes("instagram.com/reel/")) {
        return { ok: true, text: async () => "<html></html>" };
      }
      return { ok: true, json: async () => ({ username: "store4riders" }) };
    }) as any;

    await HomepageService.syncInstagramFeed("test-token", "test-account");

    expect(deleteS3ObjectsByUrls).toHaveBeenCalledTimes(1);
    const deletedUrls = vi.mocked(deleteS3ObjectsByUrls).mock.calls[0][0];
    expect(deletedUrls).toContain("https://d2zuvpvc0pfkya.cloudfront.net/uploads/evicted-thumb.webp");
    expect(deletedUrls).toContain("https://d2zuvpvc0pfkya.cloudfront.net/uploads/evicted-video.mp4");
    expect(deletedUrls).not.toContain("https://d2zuvpvc0pfkya.cloudfront.net/uploads/kept-thumb.webp");
    expect(deletedUrls).not.toContain("https://d2zuvpvc0pfkya.cloudfront.net/uploads/kept-video.mp4");
  });

  it("extractVideoData properly decodes JSON unicode-escaped Meta URLs (\\u0026, \\u003d, \\/)", async () => {
    const escapedHtml =
      '{"video_url":"https:\\/\\/instagram.fbom19-6.fna.fbcdn.net\\/o1\\/v\\/t2\\/f2\\/m86\\/sample.mp4?efg\\u003dabc\\u0026oh\\u003d123\\u0026oe\\u003d456","video_view_count":1234}';
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => escapedHtml,
    }) as any;

    const data = await HomepageService.extractVideoData(
      "https://www.instagram.com/reel/ESCAPED123/"
    );

    expect(data.videoUrl).toBe(
      "https://instagram.fbom19-6.fna.fbcdn.net/o1/v/t2/f2/m86/sample.mp4?efg=abc&oh=123&oe=456"
    );
    expect(data.viewsCount).toBe(1234);
  });

  it("streamReelVideo forwards Range/206, normalizes octet-stream to video/mp4, and supports HEAD without body", async () => {
    const baseConfig = buildMinimalHomepageConfig();
    baseConfig.sections.socialMedia!.reels = [
      {
        id: "stream-1",
        title: "Stream Reel",
        thumbnailUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/thumb.webp",
        videoType: "upload",
        videoUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/reel-1.mp4",
        instagramUrl: "https://www.instagram.com/reel/STREAM1/",
        order: 1,
        isActive: true,
      },
    ];
    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(baseConfig);

    globalThis.fetch = vi.fn().mockImplementation(async () =>
      new Response(new Uint8Array([0, 1, 2, 3]), {
        status: 206,
        headers: {
          "content-type": "application/octet-stream",
          "content-range": "bytes 0-3/1000",
          "content-length": "4",
        },
      })
    ) as any;

    const getRes = await HomepageController.streamReelVideo(
      { method: "GET", headers: new Headers({ range: "bytes=0-3" }) },
      "stream-1"
    );
    expect(getRes.status).toBe(206);
    expect(getRes.headers.get("content-type")).toBe("video/mp4");
    expect(getRes.headers.get("accept-ranges")).toBe("bytes");
    expect(getRes.headers.get("content-range")).toBe("bytes 0-3/1000");
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff");

    const headRes = await HomepageController.streamReelVideo(
      { method: "HEAD", headers: new Headers() },
      "stream-1"
    );
    expect(headRes.status).toBe(206);
    expect(headRes.body).toBeNull();
  });

  it("streamReelVideo auto-refreshes expired Meta CDN URL (403) once from Instagram permalink and returns 502 on upstream failure", async () => {
    const expiredUrl = "https://instagram.fbom19-6.fna.fbcdn.net/o1/v/t2/f2/m86/expired.mp4?oh=old";
    const freshUrl = "https://instagram.fbom19-6.fna.fbcdn.net/o1/v/t2/f2/m86/fresh.mp4?oh=new";
    const baseConfig = buildMinimalHomepageConfig();
    baseConfig.sections.socialMedia!.reels = [
      {
        id: "meta-1",
        title: "Meta Reel",
        thumbnailUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/thumb.webp",
        videoType: "upload",
        videoUrl: expiredUrl,
        instagramUrl: "https://www.instagram.com/reel/META1/",
        order: 1,
        isActive: true,
      },
    ];
    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(baseConfig);

    vi.spyOn(HomepageService, "extractVideoData").mockResolvedValue({
      videoUrl: freshUrl,
      viewsCount: null,
      likesCount: null,
    });

    globalThis.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === expiredUrl) {
        return new Response("expired", { status: 403 });
      }
      if (url === freshUrl) {
        return new Response(new Uint8Array([1, 2]), {
          status: 206,
          headers: {
            "content-type": "video/mp4",
            "content-range": "bytes 0-1/100",
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as any;

    const refreshedRes = await HomepageController.streamReelVideo(
      { method: "GET", headers: new Headers({ range: "bytes=0-1" }) },
      "meta-1"
    );
    expect(refreshedRes.status).toBe(206);
    expect(refreshedRes.headers.get("content-type")).toBe("video/mp4");

    // Simulate network failure on both stored and refreshed URL -> clean 502 instead of crash
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("ECONNRESET")) as any;
    const failedRes = await HomepageController.streamReelVideo(
      { method: "GET", headers: new Headers() },
      "meta-1"
    );
    expect(failedRes.status).toBe(502);
  });
});
