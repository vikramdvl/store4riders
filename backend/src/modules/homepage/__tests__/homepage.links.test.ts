import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { IHomepageConfig } from "@store4riders/shared-types";

vi.mock("@/core/cache/redis", () => ({
  getCache: vi.fn(),
  setCache: vi.fn(),
  deleteCache: vi.fn(),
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
import { HomepageRepository } from "../homepage.repository";
import { ProductRepository } from "../../product/product.repository";
import { CategoryRepository } from "../../category/category.repository";
import { getCache, setCache, deleteCache } from "@/core/cache/redis";

function buildBaseConfig(overrides: Partial<IHomepageConfig> = {}): IHomepageConfig {
  return {
    hero: {
      title: "Hero",
      subtitle: "Sub",
      ctaText: "Shop",
      ctaLink: "/products",
      bgImages: ["/heropic1.jpg"],
      showOverlay: true,
      slides: [
        {
          id: "slide-1",
          imageUrl: "/heropic1.jpg",
          title: "Hero",
          subtitle: "Sub",
          ctaText: "Shop",
          ctaLink: "/products",
        },
      ],
    },
    seo: {
      title: "Store4Riders",
      description: "Desc",
      keywords: [],
    },
    sections: {
      featuredCategories: {
        sectionTitle: "FEATURED",
        helmets: { title: "Helmets", subtitle: "Full Face", imageUrl: "/h.jpg", linkUrl: "/helmets" },
        gloves: { title: "Gloves", subtitle: "Gauntlet", imageUrl: "/g.jpg", linkUrl: "/gloves" },
        jackets: { title: "Jackets", subtitle: "Mesh", imageUrl: "/j.jpg", linkUrl: "/jackets" },
      },
      browseProducts: {
        sectionTitle: "BROWSE",
        defaultTab: "featured",
      },
      aboutUs: {
        title: "About",
        paragraphs: ["p1"],
      },
      testimonials: {
        sectionTitle: "Reviews",
        items: [],
      },
      ridersFavourites: {
        sectionTitle: "FAVOURITES",
        items: [],
      },
      categoryShowcase: {
        sectionTitle: "RIDER'S ESSENTIAL GEAR",
        cards: [
          {
            id: "boots",
            title: "RIDING BOOTS",
            description: "Boots",
            linkUrl: "/riding-gear/riding-boots",
            placeholderText: "BOOTS",
          },
          {
            id: "pants",
            title: "RIDING PANTS",
            description: "Pants",
            linkUrl: "/riding-pants",
            placeholderText: "PANTS",
          },
          {
            id: "luggage",
            title: "MOTORCYCLE LUGGAGE",
            description: "Luggage",
            linkUrl: "/luggage",
            placeholderText: "LUGGAGE",
          },
          {
            id: "accessories-spares",
            title: "BIKE ACCESSORIES AND SPARES",
            description: "Accessories",
            linkUrl: "/bike-accessories",
            placeholderText: "ACCESSORIES",
          },
        ],
      },
      socialMedia: {
        instagramHandle: "@store4riders",
        bannerTop: {
          title: "RIDING BOOTS",
          subtitle: "Shop boots",
          imageUrl: "/b1.jpg",
          linkUrl: "/riding-gear/riding-boots",
        },
        bannerBottom: {
          title: "MOTORCYCLE LUGGAGE",
          subtitle: "Shop luggage",
          imageUrl: "/b2.jpg",
          linkUrl: "/bike-luggage",
        },
        reels: [],
      },
    },
    ...overrides,
  };
}

describe("HomepageService link normalization and broken-link healing", () => {
  const originalIgToken = process.env.INSTAGRAM_ACCESS_TOKEN;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.INSTAGRAM_ACCESS_TOKEN;
    vi.mocked(getCache).mockResolvedValue(null);
    vi.mocked(setCache).mockResolvedValue(undefined as never);
    vi.mocked(deleteCache).mockResolvedValue(undefined as never);
    vi.mocked(ProductRepository.findActiveSlugs).mockResolvedValue(new Set());
    vi.mocked(CategoryRepository.findAll).mockResolvedValue([]);
  });

  afterEach(() => {
    if (originalIgToken !== undefined) {
      process.env.INSTAGRAM_ACCESS_TOKEN = originalIgToken;
    } else {
      delete process.env.INSTAGRAM_ACCESS_TOKEN;
    }
  });

  it("normalizes legacy showcase, social banner, and featured category links to canonical routes", async () => {
    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(buildBaseConfig());

    const result = await HomepageService.getPublicConfig();

    expect(result.sections.featuredCategories.helmets.linkUrl).toBe("/motorcycle-helmets");
    expect(result.sections.featuredCategories.gloves.linkUrl).toBe("/riding-gear/riding-gloves");
    expect(result.sections.featuredCategories.jackets.linkUrl).toBe("/riding-gear/riding-jackets");

    const cards = result.sections.categoryShowcase?.cards || [];
    expect(cards.find((c) => c.id === "boots")?.linkUrl).toBe("/riding-gear/motorcycle-riding-boots");
    expect(cards.find((c) => c.id === "pants")?.linkUrl).toBe("/riding-gear/riding-pants");
    expect(cards.find((c) => c.id === "luggage")?.linkUrl).toBe("/motorcycle-bags-bike-luggage");
    expect(cards.find((c) => c.id === "accessories-spares")?.linkUrl).toBe("/motorcycle-accessories-online");

    expect(result.sections.socialMedia?.bannerTop?.linkUrl).toBe("/riding-gear/motorcycle-riding-boots");
    expect(result.sections.socialMedia?.bannerBottom?.linkUrl).toBe("/motorcycle-bags-bike-luggage");
  });

  it("heals deleted single-product links in showcase cards and banners back to canonical category fallbacks", async () => {
    const config = buildBaseConfig();
    config.sections.categoryShowcase!.cards = [
      {
        id: "boots",
        title: "RIDING BOOTS",
        description: "Boots",
        linkUrl: "/products/active-forma-boot",
        placeholderText: "BOOTS",
      },
      {
        id: "pants",
        title: "RIDING PANTS",
        description: "Pants",
        linkUrl: "/products/discontinued-riding-pant",
        placeholderText: "PANTS",
      },
      {
        id: "luggage",
        title: "MOTORCYCLE LUGGAGE",
        description: "Luggage",
        linkUrl: "/deleted-root-luggage-slug",
        placeholderText: "LUGGAGE",
      },
      {
        id: "accessories-spares",
        title: "BIKE ACCESSORIES AND SPARES",
        description: "Accessories",
        linkUrl: "/active-custom-category",
        placeholderText: "ACCESSORIES",
      },
    ];
    config.sections.socialMedia!.bannerBottom!.linkUrl = "/products/deleted-tail-bag";

    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(config);
    vi.mocked(ProductRepository.findActiveSlugs).mockResolvedValue(new Set(["active-forma-boot"]));
    vi.mocked(CategoryRepository.findAll).mockResolvedValue([
      { slug: "active-custom-category", isDeleted: false } as never,
    ]);

    const result = await HomepageService.getPublicConfig();
    const cards = result.sections.categoryShowcase?.cards || [];

    expect(cards.find((c) => c.id === "boots")?.linkUrl).toBe("/products/active-forma-boot");
    expect(cards.find((c) => c.id === "pants")?.linkUrl).toBe("/riding-gear/riding-pants");
    expect(cards.find((c) => c.id === "luggage")?.linkUrl).toBe("/motorcycle-bags-bike-luggage");
    expect(cards.find((c) => c.id === "accessories-spares")?.linkUrl).toBe("/active-custom-category");
    expect(result.sections.socialMedia?.bannerBottom?.linkUrl).toBe("/motorcycle-bags-bike-luggage");
    // Admin uploaded images must remain intact when healing links
    expect(result.sections.socialMedia?.bannerBottom?.imageUrl).toBe("/b2.jpg");
    expect(result.sections.featuredCategories.helmets.imageUrl).toBe("/h.jpg");
  });

  it("normalizes hero slide CTA links while preserving slide images and policy links", async () => {
    const config = buildBaseConfig();
    config.hero.ctaLink = "/luggage";
    config.hero.slides = [
      {
        id: "slide-1",
        imageUrl: "/admin-hero-custom.webp",
        title: "Shop Luggage",
        subtitle: "Sub",
        ctaText: "Explore",
        ctaLink: "/riding-pants",
      },
    ];
    config.sections.socialMedia!.bannerTop = {
      title: "RIDING JACKETS",
      subtitle: "Shop jackets",
      imageUrl: "/admin-jacket-banner.webp",
      linkUrl: "/about-us-store4riders",
    };

    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(config);

    const result = await HomepageService.getPublicConfig();

    expect(result.hero.ctaLink).toBe("/motorcycle-bags-bike-luggage");
    expect(result.hero.slides?.[0].ctaLink).toBe("/riding-gear/riding-pants");
    expect(result.hero.slides?.[0].imageUrl).toBe("/admin-hero-custom.webp");
    expect(result.sections.socialMedia?.bannerTop?.linkUrl).toBe("/about-us-store4riders");
    expect(result.sections.socialMedia?.bannerTop?.imageUrl).toBe("/admin-jacket-banner.webp");
  });

  it("deletes both current and legacy cache keys when invalidating homepage cache", async () => {
    await HomepageService.invalidateCache();

    expect(deleteCache).toHaveBeenCalledWith("cache:homepage:config:v2");
    expect(deleteCache).toHaveBeenCalledWith("cache:homepage:config");
  });

  it("strips sslip.io and staging.store4riders.com origins from social banner links on read and save", async () => {
    const config = buildBaseConfig();
    config.sections.socialMedia!.bannerTop!.linkUrl =
      "https://s4r.65.254.81.79.sslip.io/riding-gear/off-road-motocross-riding-gear";
    config.sections.socialMedia!.bannerBottom!.linkUrl =
      "https://staging.store4riders.com/riding-gear/touring-gear";

    vi.mocked(HomepageRepository.getConfig).mockResolvedValue(config);
    vi.mocked(HomepageRepository.updateSections).mockImplementation(async (sections) => ({
      ...config,
      sections,
    }));

    const publicConfig = await HomepageService.getPublicConfig();
    expect(publicConfig.sections.socialMedia?.bannerTop?.linkUrl).toBe(
      "/riding-gear/off-road-motocross-riding-gear"
    );
    expect(publicConfig.sections.socialMedia?.bannerBottom?.linkUrl).toBe(
      "/riding-gear/touring-gear"
    );

    const updated = await HomepageService.updateSections(config.sections);
    expect(HomepageRepository.updateSections).toHaveBeenCalledWith(
      expect.objectContaining({
        socialMedia: expect.objectContaining({
          bannerTop: expect.objectContaining({
            linkUrl: "/riding-gear/off-road-motocross-riding-gear",
          }),
          bannerBottom: expect.objectContaining({
            linkUrl: "/riding-gear/touring-gear",
          }),
        }),
      })
    );
    expect(updated.sections.socialMedia?.bannerTop?.linkUrl).toBe(
      "/riding-gear/off-road-motocross-riding-gear"
    );
  });
});
