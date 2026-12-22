import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockFindConfig } = vi.hoisted(() => ({
  mockFindConfig: vi.fn(),
}));

vi.mock("../homepage.repository", () => ({
  HomepageRepository: {
    getConfig: mockFindConfig,
    updateHeroAndSeo: vi.fn(),
    updateSections: vi.fn(),
    updateConfig: vi.fn(),
  },
}));

vi.mock("../../product/product.repository", () => ({
  ProductRepository: {
    findActiveSlugs: vi.fn().mockResolvedValue(new Set()),
  },
}));

vi.mock("../../category/category.repository", () => ({
  CategoryRepository: {
    findAll: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("@/core/cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
}));

import { HomepageService } from "../homepage.service";

describe("HomepageService — media URL normalization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rewrites direct S3 /uploads/* and legacy store4riders-media URLs through CloudFront on API reads", async () => {
    mockFindConfig.mockResolvedValueOnce({
      hero: {
        title: "Gear Up",
        ctaLink: "/products",
        slides: [
          {
            id: "s1",
            imageUrl:
              "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/1797000-hero-slide.webp",
            ctaLink: "/products",
          },
        ],
        featuredCards: [
          {
            id: "c1",
            title: "LS2 MX436 Pioneer II Rally Matt Adventure Helmet",
            priceFormatted: "₹ 10,150",
            imageUrl:
              "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/1797834448022-MX436-PIONEER-II-RALLY-MATT-GRAY-BLACK-06.webp",
            ctaText: "SHOP NOW",
            ctaUrl: "/ls2-mx436",
          },
        ],
      },
      sections: {
        featuredCategories: {
          helmets: {
            title: "Helmets",
            imageUrl:
              "https://store4riders-media.s3.ap-south-1.amazonaws.com/uploads/1797000-helmets.webp",
            linkUrl: "/motorcycle-helmets",
          },
        },
        browseCategories: {
          items: [
            {
              id: "b1",
              imageUrl:
                "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/1797000-boots.webp",
              productUrl: "/boots",
            },
          ],
        },
        socialMedia: {
          reels: [
            {
              id: "r1",
              thumbnailUrl:
                "https://store4riders-media.s3.ap-south-1.amazonaws.com/uploads/1797000-reel.webp",
            },
          ],
        },
      },
    });

    const config = await HomepageService.getPublicConfig();

    expect(config.hero?.slides?.[0]?.imageUrl).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797000-hero-slide.webp"
    );
    expect(config.hero?.bgImages?.[0]).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797000-hero-slide.webp"
    );
    expect(config.hero?.featuredCards?.[0]?.imageUrl).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797834448022-MX436-PIONEER-II-RALLY-MATT-GRAY-BLACK-06.webp"
    );
    expect(config.sections?.featuredCategories?.helmets?.imageUrl).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797000-helmets.webp"
    );
    expect(config.sections?.browseCategories?.items?.[0]?.imageUrl).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797000-boots.webp"
    );
    expect(config.sections?.socialMedia?.reels?.[0]?.thumbnailUrl).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797000-reel.webp"
    );
  });
});
