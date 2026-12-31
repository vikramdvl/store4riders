/**
 * @file homepage.service.ts
 * @description Core business logic for Homepage & SEO configuration.
 * Coordinates database retrieval via Repository and manages Redis caching.
 */
import { HomepageRepository } from "./homepage.repository";
import { ProductRepository } from "../product/product.repository";
import { CategoryRepository } from "../category/category.repository";
import {
  IHomepageConfig,
  IHeroSectionConfig,
  IHomepageSeoConfig,
  IHomepageSectionsConfig,
  IInstagramReel,
  ISocialMediaSectionConfig,
} from "@store4riders/shared-types";
import {
  normalizeHomepageLinkUrl,
  normalizeLegacyMediaUrl,
  resolveCategoryShowcaseDefaultUrl,
  getInstagramEmbedUrl,
  isDirectVideoUrl,
} from "@store4riders/shared-utils";
import {
  getCache,
  setCache,
  deleteCache,
  getOrSetSWR,
  bumpCacheVersion,
  markCacheDirty,
} from "@/core/cache/redis";
import {
  uploadBufferToS3,
  isS3Configured,
  deleteS3ObjectsByUrls,
} from "@/core/storage/s3";
import { optimizeToWebpUnderMaxBytes } from "@/core/utils/imageOptimizer";
import { logger } from "@/core/utils/logger";
import { AppError, NotFoundError, ValidationError } from "../../core/errors/AppError";

const LEGACY_HOMEPAGE_CACHE_KEY = "cache:homepage:config";
const HOMEPAGE_CACHE_KEY = "cache:homepage:config:v2";
const HOMEPAGE_CACHE_TTL = 3600; // 1 hour
const INSTAGRAM_AUTO_SYNC_TTL = 3600; // 1 hour (syncs fresh reels & views automatically every hour with 0% risk of quota or bloat)
const INSTAGRAM_LAST_SYNC_KEY = "cache:instagram:last_synced_at";

const KNOWN_SINGLE_SEGMENT_ROUTES = new Set([
  "products",
  "sale",
  "brands",
  "guides",
  "about",
  "contact",
  "returns",
  "support",
  "warranty",
  "about-us-store4riders",
  "contact-store4riders",
  "returns-replacements-store4riders",
  "shipping-policies-store4riders",
  "store4riders-conditions-of-use-and-sale",
  "privacy-policy-cookie-restriction-mode",
  "legal-stuff",
  "store4riders-store-policies",
  "rider-assist",
  "cash-on-delivery",
  "googlepay-phonepay",
  "collaboration",
  "motorcycle-helmets",
  "riding-gear",
  "motorcycle-bags-bike-luggage",
  "motorcycle-accessories-online",
  "bike-spares",
  "spares",
  "exhausts",
  "gadgets",
  "riding-gear-for-women",
  "merchandise",
]);

const MAX_REEL_THUMBNAIL_BYTES = 45 * 1024; // 45 KB target for crisp, fast-loading WebP covers
const MAX_REEL_THUMBNAIL_WIDTH = 480;
const MAX_REEL_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB safety cap per reel MP4

function formatCompactCount(num: number): string {
  if (num >= 1000000) {
    const val = Math.floor(num / 100000) / 10;
    return `${val.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (num >= 10000) {
    const val = Math.floor(num / 100) / 10;
    return `${val.toFixed(1)}K`;
  }
  if (num >= 1000) {
    const val = Math.floor(num / 100) / 10;
    return `${val.toFixed(1).replace(/\.0$/, "")}K`;
  }
  return num.toLocaleString("en-IN");
}

function parseCompactCount(val?: string): number {
  if (!val) return 0;
  const s = val.trim().toUpperCase();
  if (s.endsWith("M")) return (parseFloat(s) || 0) * 1000000;
  if (s.endsWith("K")) return (parseFloat(s) || 0) * 1000;
  return parseFloat(s.replace(/,/g, "")) || 0;
}

export class HomepageService {
  /**
   * Fetches public homepage configuration with caching.
   */
  static async getPublicConfig(): Promise<IHomepageConfig> {
    const fetchFreshHomepageConfig = async (): Promise<IHomepageConfig> => {
      const config = await HomepageRepository.getConfig();
      let normalized = this.normalizeConfig(config);
      normalized = await this.healBrokenShowcaseAndBannerLinks(normalized);

      // Auto-sync Instagram:
      // 1. First-time boot if empty
      // 2. Periodic background refresh every 6 hours (Stale-While-Revalidate without blocking page load)
      if (process.env.INSTAGRAM_ACCESS_TOKEN) {
        const reelsCount = normalized.sections?.socialMedia?.reels?.length || 0;
        if (reelsCount === 0) {
          try {
            logger.info("Instagram reels collection is empty. Initializing first-time sync from Instagram Graph API...");
            normalized = await this.syncInstagramFeed();
          } catch (err: any) {
            logger.warn("Auto-syncing Instagram feed on empty state failed:", { error: err.message });
          }
        } else {
          Promise.resolve(getCache(INSTAGRAM_LAST_SYNC_KEY))
            .then(async (lastSync) => {
              if (!lastSync) {
                await setCache(INSTAGRAM_LAST_SYNC_KEY, Date.now(), INSTAGRAM_AUTO_SYNC_TTL);
                HomepageService.syncInstagramFeed().catch((syncErr) => {
                  logger.warn("Background auto-sync of Instagram feed failed:", syncErr?.message);
                });
              }
            })
            .catch(() => {});
        }
      }

      return normalized;
    };

    return getOrSetSWR(HOMEPAGE_CACHE_KEY, fetchFreshHomepageConfig, {
      softTtlSeconds: 900, // 15 min soft TTL
      hardTtlSeconds: 86400, // 24 hr hard TTL
      fetchTimeoutMs: 10000,
      lockTtlMs: 15000,
      namespace: "homepage",
      maxBytes: 4 * 1024 * 1024,
      validate: (val) => Boolean(val && typeof val === "object"),
    });
  }

  /**
   * Fetches full configuration for the admin panel.
   */
  static async getAdminConfig(): Promise<IHomepageConfig> {
    const config = await HomepageRepository.getConfig();
    return this.normalizeConfig(config);
  }

  /**
   * Normalizes legacy or default category destination URLs and hero slider slides.
   */
  private static normalizeConfig(config: IHomepageConfig): IHomepageConfig {
    if (!config) return config;

    // Normalize Hero Slides and overlay visibility
    if (config.hero) {
      const isHeroOverlayEnabled = config.hero.showOverlay !== false;
      config.hero.showOverlay = isHeroOverlayEnabled;
      const normalizedHeroCtaLink = normalizeHomepageLinkUrl(config.hero.ctaLink, "/products");
      config.hero.ctaLink = normalizedHeroCtaLink;
      const normMedia = (u?: string) => (typeof u === "string" && u.trim() ? normalizeLegacyMediaUrl(u) : u);

      if (!config.hero.slides || config.hero.slides.length === 0) {
        const bgImgs = config.hero.bgImages && config.hero.bgImages.length > 0
          ? config.hero.bgImages.map((img) => normMedia(img) || img)
          : ["/heropic1.jpg", "/heropic2.jpg"];

        config.hero.slides = bgImgs.map((img, idx) => ({
          id: `slide-${idx + 1}`,
          imageUrl: img,
          title: config.hero.title || "RIDING GEAR THAT KEEPS YOU SAFE",
          subtitle: config.hero.subtitle || "BROWSE THE COLLECTION",
          ctaText: config.hero.ctaText || "Shop Now",
          ctaLink: normalizedHeroCtaLink,
          showOverlay: isHeroOverlayEnabled,
        }));
      } else {
        // Ensure every slide has defaults and respects overlay toggle without altering admin images
        config.hero.slides = config.hero.slides.map((s, idx) => ({
          id: s.id || `slide-${idx + 1}`,
          imageUrl: normMedia(s.imageUrl) || s.imageUrl,
          title: s.title ?? config.hero.title ?? "RIDING GEAR THAT KEEPS YOU SAFE",
          subtitle: s.subtitle ?? config.hero.subtitle ?? "BROWSE THE COLLECTION",
          ctaText: s.ctaText ?? config.hero.ctaText ?? "Shop Now",
          ctaLink: normalizeHomepageLinkUrl(s.ctaLink, normalizedHeroCtaLink),
          showOverlay: isHeroOverlayEnabled ? (s.showOverlay !== false) : false,
        }));
      }

      if (config.hero.slides.length > 0) {
        config.hero.bgImages = config.hero.slides.map((s) => s.imageUrl);
      }

      if (Array.isArray(config.hero.featuredCards)) {
        config.hero.featuredCards = config.hero.featuredCards.map((card) =>
          card
            ? {
                ...card,
                ...(card.imageUrl ? { imageUrl: normMedia(card.imageUrl) || card.imageUrl } : {}),
                ...(card.ctaUrl ? { ctaUrl: normalizeHomepageLinkUrl(card.ctaUrl, "/products") } : {}),
              }
            : card
        );
      }
    }

    const normMediaUrl = (u?: string) => (typeof u === "string" && u.trim() ? normalizeLegacyMediaUrl(u) : u);

    if (config.sections?.topBanner?.linkUrl) {
      config.sections.topBanner = {
        ...config.sections.topBanner,
        linkUrl: normalizeHomepageLinkUrl(config.sections.topBanner.linkUrl, "/products"),
      };
    }

    if (config.sections?.featuredCategories) {
      const fc = config.sections.featuredCategories;
      if (fc.helmets) {
        fc.helmets.linkUrl = normalizeHomepageLinkUrl(fc.helmets.linkUrl, "/motorcycle-helmets");
        if (fc.helmets.imageUrl) fc.helmets.imageUrl = normMediaUrl(fc.helmets.imageUrl) || fc.helmets.imageUrl;
      }
      if (fc.gloves) {
        fc.gloves.linkUrl = normalizeHomepageLinkUrl(fc.gloves.linkUrl, "/riding-gear/riding-gloves");
        if (fc.gloves.imageUrl) fc.gloves.imageUrl = normMediaUrl(fc.gloves.imageUrl) || fc.gloves.imageUrl;
      }
      if (fc.jackets) {
        fc.jackets.linkUrl = normalizeHomepageLinkUrl(fc.jackets.linkUrl, "/riding-gear/riding-jackets");
        if (fc.jackets.imageUrl) fc.jackets.imageUrl = normMediaUrl(fc.jackets.imageUrl) || fc.jackets.imageUrl;
      }
    }

    if (config.sections) {
      if (Array.isArray(config.sections.browseCategories?.items)) {
        config.sections.browseCategories = {
          ...config.sections.browseCategories,
          items: config.sections.browseCategories.items.map((item) =>
            item
              ? {
                  ...item,
                  ...(item.imageUrl ? { imageUrl: normMediaUrl(item.imageUrl) || item.imageUrl } : {}),
                  ...(item.productUrl
                    ? { productUrl: normalizeHomepageLinkUrl(item.productUrl, "/products") }
                    : {}),
                }
              : item
          ),
        };
      }

      if (!config.sections.ridersFavourites) {
        config.sections.ridersFavourites = {
          sectionTitle: "RIDERS' FAVOURITES",
          subtitle: "",
          items: [],
        };
      } else if (Array.isArray(config.sections.ridersFavourites.items)) {
        config.sections.ridersFavourites = {
          ...config.sections.ridersFavourites,
          items: config.sections.ridersFavourites.items.map((item) =>
            item
              ? {
                  ...item,
                  ...(item.imageUrl ? { imageUrl: normMediaUrl(item.imageUrl) || item.imageUrl } : {}),
                  ...(item.productUrl
                    ? { productUrl: normalizeHomepageLinkUrl(item.productUrl, "/products") }
                    : {}),
                }
              : item
          ),
        };
      }
      if (!config.sections.categoryShowcase) {
        config.sections.categoryShowcase = {
          sectionTitle: "RIDER'S ESSENTIAL GEAR",
          subtitle: "",
          cards: [],
        };
      } else {
        if (Array.isArray(config.sections.categoryShowcase.cards)) {
          config.sections.categoryShowcase.cards = config.sections.categoryShowcase.cards.map((card) => {
            if (!card) return card;
            const defaultUrl = resolveCategoryShowcaseDefaultUrl(card) || "/products";
            const normalizedLinkUrl = normalizeHomepageLinkUrl(card.linkUrl, defaultUrl);
            const normalizedGuideLinkUrl = card.guideLinkUrl
              ? normalizeHomepageLinkUrl(card.guideLinkUrl, card.guideLinkUrl)
              : card.guideLinkUrl;
            return {
              ...card,
              ...(card.imageUrl ? { imageUrl: normMediaUrl(card.imageUrl) || card.imageUrl } : {}),
              linkUrl: normalizedLinkUrl,
              ...(normalizedGuideLinkUrl !== undefined ? { guideLinkUrl: normalizedGuideLinkUrl } : {}),
            };
          });
        }
        if (config.sections.categoryShowcase.bottomNoteLinkUrl) {
          config.sections.categoryShowcase.bottomNoteLinkUrl = normalizeHomepageLinkUrl(
            config.sections.categoryShowcase.bottomNoteLinkUrl,
            "/products?q=motocross"
          );
        }
      }

      if (config.sections.touringGear) {
        config.sections.touringGear = {
          ...config.sections.touringGear,
          ...(config.sections.touringGear.seeMoreLink
            ? {
                seeMoreLink: normalizeHomepageLinkUrl(
                  config.sections.touringGear.seeMoreLink,
                  "/products?q=touring"
                ),
              }
            : {}),
          ...(Array.isArray(config.sections.touringGear.items)
            ? {
                items: config.sections.touringGear.items.map((item) =>
                  item
                    ? {
                        ...item,
                        ...(item.imageUrl ? { imageUrl: normMediaUrl(item.imageUrl) || item.imageUrl } : {}),
                        ...(item.productUrl
                          ? { productUrl: normalizeHomepageLinkUrl(item.productUrl, "/products") }
                          : {}),
                      }
                    : item
                ),
              }
            : {}),
        };
      }

      if (config.sections.socialMedia) {
        if (config.sections.socialMedia.bannerTop) {
          config.sections.socialMedia.bannerTop = {
            ...config.sections.socialMedia.bannerTop,
            ...(config.sections.socialMedia.bannerTop.imageUrl
              ? {
                  imageUrl:
                    normMediaUrl(config.sections.socialMedia.bannerTop.imageUrl) ||
                    config.sections.socialMedia.bannerTop.imageUrl,
                }
              : {}),
            linkUrl: normalizeHomepageLinkUrl(
              config.sections.socialMedia.bannerTop.linkUrl,
              resolveCategoryShowcaseDefaultUrl(config.sections.socialMedia.bannerTop) ||
                "/riding-gear/motorcycle-riding-boots"
            ),
          };
        }
        if (config.sections.socialMedia.bannerBottom) {
          config.sections.socialMedia.bannerBottom = {
            ...config.sections.socialMedia.bannerBottom,
            ...(config.sections.socialMedia.bannerBottom.imageUrl
              ? {
                  imageUrl:
                    normMediaUrl(config.sections.socialMedia.bannerBottom.imageUrl) ||
                    config.sections.socialMedia.bannerBottom.imageUrl,
                }
              : {}),
            linkUrl: normalizeHomepageLinkUrl(
              config.sections.socialMedia.bannerBottom.linkUrl,
              resolveCategoryShowcaseDefaultUrl(config.sections.socialMedia.bannerBottom) ||
                "/motorcycle-bags-bike-luggage"
            ),
          };
        }
        if (Array.isArray(config.sections.socialMedia.reels)) {
          config.sections.socialMedia.reels = config.sections.socialMedia.reels.map((reel) =>
            reel && reel.thumbnailUrl
              ? { ...reel, thumbnailUrl: normMediaUrl(reel.thumbnailUrl) || reel.thumbnailUrl }
              : reel
          );
        }
      }
    }

    return config;
  }

  /**
   * Validates single-product or single-segment showcase/banner links against active
   * products and categories so deleted or unpublished slugs fall back to canonical
   * category routes instead of serving broken 404 links on the homepage.
   */
  private static async healBrokenShowcaseAndBannerLinks(config: IHomepageConfig): Promise<IHomepageConfig> {
    type CandidateCheck = {
      type: "product-only" | "category-or-product";
      slug: string;
    };

    const parseCandidate = (rawUrl?: string): CandidateCheck | null => {
      if (!rawUrl || typeof rawUrl !== "string") return null;
      const trimmed = rawUrl.trim();
      if (!trimmed || /^https?:\/\//i.test(trimmed) || trimmed.includes("?") || trimmed.includes("#")) {
        return null;
      }
      const cleanPath = trimmed.replace(/^\/+|\/+$/g, "");
      if (!cleanPath) return null;
      const segments = cleanPath.split("/");
      if (segments.length === 2 && segments[0].toLowerCase() === "products") {
        const slug = segments[1].toLowerCase().trim();
        return slug ? { type: "product-only", slug } : null;
      }
      if (segments.length === 1) {
        const slug = segments[0].toLowerCase().trim();
        if (!slug || KNOWN_SINGLE_SEGMENT_ROUTES.has(slug)) return null;
        return { type: "category-or-product", slug };
      }
      return null;
    };

    const cards = config.sections?.categoryShowcase?.cards || [];
    const bannerTop = config.sections?.socialMedia?.bannerTop;
    const bannerBottom = config.sections?.socialMedia?.bannerBottom;

    const productSlugsToCheck = new Set<string>();
    const categoryOrProductSlugsToCheck = new Set<string>();

    const registerCandidate = (candidate: CandidateCheck | null) => {
      if (!candidate) return;
      productSlugsToCheck.add(candidate.slug);
      if (candidate.type === "category-or-product") {
        categoryOrProductSlugsToCheck.add(candidate.slug);
      }
    };

    for (const card of cards) {
      registerCandidate(parseCandidate(card?.linkUrl));
    }
    registerCandidate(parseCandidate(bannerTop?.linkUrl));
    registerCandidate(parseCandidate(bannerBottom?.linkUrl));

    if (productSlugsToCheck.size === 0) {
      return config;
    }

    try {
      const [activeProductSlugs, allCategories] = await Promise.all([
        ProductRepository.findActiveSlugs([...productSlugsToCheck]),
        categoryOrProductSlugsToCheck.size > 0 ? CategoryRepository.findAll() : Promise.resolve([]),
      ]);

      const activeCategorySlugs = new Set(
        (allCategories || [])
          .filter((cat) => !cat.isDeleted && typeof cat.slug === "string")
          .map((cat) => cat.slug.toLowerCase().trim())
      );

      const isLinkAlive = (rawUrl?: string): boolean => {
        const candidate = parseCandidate(rawUrl);
        if (!candidate) return true;
        if (candidate.type === "product-only") {
          return activeProductSlugs.has(candidate.slug);
        }
        return activeCategorySlugs.has(candidate.slug) || activeProductSlugs.has(candidate.slug);
      };

      if (config.sections?.categoryShowcase?.cards) {
        config.sections.categoryShowcase.cards = config.sections.categoryShowcase.cards.map((card) => {
          if (!card || isLinkAlive(card.linkUrl)) return card;
          const fallbackUrl = resolveCategoryShowcaseDefaultUrl(card) || "/products";
          return { ...card, linkUrl: fallbackUrl };
        });
      }

      if (bannerTop && !isLinkAlive(bannerTop.linkUrl)) {
        config.sections!.socialMedia!.bannerTop = {
          ...bannerTop,
          linkUrl: resolveCategoryShowcaseDefaultUrl(bannerTop) || "/riding-gear/motorcycle-riding-boots",
        };
      }

      if (bannerBottom && !isLinkAlive(bannerBottom.linkUrl)) {
        config.sections!.socialMedia!.bannerBottom = {
          ...bannerBottom,
          linkUrl: resolveCategoryShowcaseDefaultUrl(bannerBottom) || "/motorcycle-bags-bike-luggage",
        };
      }
    } catch (err) {
      logger.warn("Failed to heal showcase/banner homepage links:", err);
    }

    return config;
  }

  /**
   * Updates Hero and SEO configuration.
   */
  static async updateHeroAndSeo(
    hero: IHeroSectionConfig,
    seo: IHomepageSeoConfig
  ): Promise<IHomepageConfig> {
    const isHeroOverlayEnabled = hero.showOverlay !== false;
    hero.showOverlay = isHeroOverlayEnabled;
    const normalizedHeroCtaLink = normalizeHomepageLinkUrl(hero.ctaLink, "/products");
    hero.ctaLink = normalizedHeroCtaLink;

    if (hero.slides && hero.slides.length > 0) {
      hero.bgImages = hero.slides.map((s) => s.imageUrl);
      hero.slides = hero.slides.map((s, idx) => ({
        id: s.id || `slide-${idx + 1}`,
        imageUrl: s.imageUrl,
        title: s.title || hero.title,
        subtitle: s.subtitle || hero.subtitle,
        ctaText: s.ctaText || hero.ctaText || "Shop Now",
        ctaLink: normalizeHomepageLinkUrl(s.ctaLink, normalizedHeroCtaLink),
        showOverlay: isHeroOverlayEnabled ? (s.showOverlay !== false) : false,
      }));
    } else if (hero.bgImages && hero.bgImages.length > 0) {
      hero.slides = hero.bgImages.map((img, idx) => ({
        id: `slide-${idx + 1}`,
        imageUrl: img,
        title: hero.title,
        subtitle: hero.subtitle,
        ctaText: hero.ctaText,
        ctaLink: normalizedHeroCtaLink,
        showOverlay: isHeroOverlayEnabled,
      }));
    }

    if (Array.isArray(hero.featuredCards)) {
      hero.featuredCards = hero.featuredCards.map((card) =>
        card?.ctaUrl
          ? { ...card, ctaUrl: normalizeHomepageLinkUrl(card.ctaUrl, "/products") }
          : card
      );
    }

    const updated = await HomepageRepository.updateHeroAndSeo(hero, seo);
    await this.invalidateCache();
    logger.info("Homepage Hero & SEO updated successfully", { showOverlay: isHeroOverlayEnabled });
    return updated;
  }

  /**
   * Updates Homepage sections configuration (titles, cards, reels, etc.).
   */
  static async updateSections(
    sections: IHomepageSectionsConfig
  ): Promise<IHomepageConfig> {
    const normalizedSections =
      this.normalizeConfig({ sections: structuredClone(sections) } as IHomepageConfig).sections ||
      sections;
    const updated = await HomepageRepository.updateSections(normalizedSections);
    await this.invalidateCache();
    logger.info("Homepage Sections updated successfully");
    return updated;
  }

  /**
   * Updates full homepage configuration.
   */
  static async updateConfig(
    data: Partial<IHomepageConfig>
  ): Promise<IHomepageConfig> {
    const normalizedData = this.normalizeConfig(structuredClone(data) as IHomepageConfig);
    const updated = await HomepageRepository.updateConfig(normalizedData);
    await this.invalidateCache();
    logger.info("Full Homepage config updated successfully");
    return updated;
  }

  /**
   * Returns true if the URL is a temporary Meta/Instagram CDN URL that expires.
   */
  private static isMetaCdnUrl(url?: string): boolean {
    if (!url) return false;
    return url.includes("cdninstagram.com") || url.includes("fbcdn.net");
  }

  /**
   * Enterprise Media Mirroring:
   * Downloads temporary Instagram/Meta signed CDN thumbnails, converts them to
   * crisp <= 100KB WebP images, and persists them directly to AWS S3 / CloudFront.
   */
  static async mirrorInstagramThumbnail(
    sourceUrl: string,
    reelId: string
  ): Promise<string> {
    if (!sourceUrl || !sourceUrl.startsWith("http")) return sourceUrl;
    if (!HomepageService.isMetaCdnUrl(sourceUrl)) return sourceUrl;

    try {
      const imgRes = await fetch(sourceUrl, {
        headers: { Accept: "image/*" },
        signal: AbortSignal.timeout(8000),
      });

      if (!imgRes.ok) return sourceUrl;

      const arrayBuffer = await imgRes.arrayBuffer();
      const rawBuffer = Buffer.from(arrayBuffer);

      let uploadBuffer: Buffer = rawBuffer;
      let uploadMime = imgRes.headers.get("content-type") || "image/jpeg";
      let uploadExt = uploadMime.includes("png")
        ? "png"
        : uploadMime.includes("webp")
        ? "webp"
        : "jpg";

      try {
        const optimized = await optimizeToWebpUnderMaxBytes(rawBuffer, {
          maxBytes: MAX_REEL_THUMBNAIL_BYTES,
          maxWidth: MAX_REEL_THUMBNAIL_WIDTH,
        });
        uploadBuffer = optimized.buffer;
        uploadExt = "webp";
        uploadMime = "image/webp";
      } catch (sharpErr: any) {
        logger.warn(`Sharp WebP optimization skipped for reel ${reelId}, uploading original`, {
          error: sharpErr?.message,
        });
      }

      const hostedUrl = await uploadBufferToS3(
        uploadBuffer,
        `reel-${reelId}.${uploadExt}`,
        uploadMime
      );

      logger.info(`Successfully mirrored Instagram reel ${reelId} thumbnail to CloudFront/S3`, {
        url: hostedUrl,
        bytes: uploadBuffer.length,
      });

      return hostedUrl;
    } catch (err: any) {
      logger.warn(`Failed to mirror Instagram thumbnail for reel ${reelId}`, {
        error: err?.message,
      });
      return sourceUrl;
    }
  }

  /**
   * Mirrors a temporary Meta CDN MP4 stream directly to AWS S3 / CloudFront (no local disk writes)
   * when S3 is configured and the file is within MAX_REEL_VIDEO_BYTES.
   */
  static async mirrorInstagramVideo(
    sourceUrl: string,
    reelId: string
  ): Promise<string> {
    if (!sourceUrl || !sourceUrl.startsWith("http")) return sourceUrl;
    if (!HomepageService.isMetaCdnUrl(sourceUrl)) return sourceUrl;
    if (!isS3Configured()) return sourceUrl;

    try {
      const videoRes = await fetch(sourceUrl, {
        headers: { Accept: "video/mp4,video/*;q=0.9,*/*;q=0.8" },
        signal: AbortSignal.timeout(20000),
      });

      if (!videoRes.ok) return sourceUrl;

      const contentLength = Number(videoRes.headers.get("content-length") || 0);
      if (contentLength > MAX_REEL_VIDEO_BYTES) {
        logger.warn(`Skipping S3 video mirror for reel ${reelId}: exceeds size cap`, {
          contentLength,
        });
        return sourceUrl;
      }

      const arrayBuffer = await videoRes.arrayBuffer();
      const videoBuffer = Buffer.from(arrayBuffer);
      if (videoBuffer.length === 0 || videoBuffer.length > MAX_REEL_VIDEO_BYTES) {
        return sourceUrl;
      }

      const hostedUrl = await uploadBufferToS3(
        videoBuffer,
        `reel-${reelId}.mp4`,
        "video/mp4"
      );

      logger.info(`Successfully mirrored Instagram reel ${reelId} video to CloudFront/S3`, {
        url: hostedUrl,
        bytes: videoBuffer.length,
      });

      return hostedUrl;
    } catch (err: any) {
      logger.warn(`Failed to mirror Instagram video for reel ${reelId}`, {
        error: err?.message,
      });
      return sourceUrl;
    }
  }

  /**
   * Syncs live Instagram feed (followers count, media count, reels thumbnails, permalinks, likes).
   * Supports both Meta Graph API (business account) and Instagram Basic Display API.
   */
  static async syncInstagramFeed(
    customToken?: string,
    customAccountId?: string
  ): Promise<IHomepageConfig> {
    let token = customToken || process.env.INSTAGRAM_ACCESS_TOKEN;
    let accountId = customAccountId || process.env.INSTAGRAM_ACCOUNT_ID;

    // Dynamic disk fallback if process.env was not hot-reloaded
    if (!token || !accountId) {
      try {
        const fs = await import("fs");
        const path = await import("path");
        const dotenv = await import("dotenv");
        const possibleEnvPaths = [
          path.resolve(process.cwd(), "backend/.env"),
          path.resolve(process.cwd(), ".env"),
          path.resolve(process.cwd(), "../backend/.env"),
        ];
        for (const envPath of possibleEnvPaths) {
          if (fs.existsSync(/*turbopackIgnore: true*/ envPath)) {
            const parsed = dotenv.parse(fs.readFileSync(/*turbopackIgnore: true*/ envPath, "utf-8"));
            if (!token && parsed.INSTAGRAM_ACCESS_TOKEN) {
              token = parsed.INSTAGRAM_ACCESS_TOKEN;
              process.env.INSTAGRAM_ACCESS_TOKEN = token;
            }
            if (!accountId && parsed.INSTAGRAM_ACCOUNT_ID) {
              accountId = parsed.INSTAGRAM_ACCOUNT_ID;
              process.env.INSTAGRAM_ACCOUNT_ID = accountId;
            }
          }
        }
      } catch (err: any) {
        logger.warn("Could not read .env from disk for Instagram sync", { error: err?.message });
      }
    }

    if (!token) {
      throw new ValidationError(
        "Instagram Access Token is required. Please set INSTAGRAM_ACCESS_TOKEN in backend/.env"
      );
    }

    logger.info("Starting Instagram Live Feed & Stats sync...", { hasAccountId: !!accountId });

    let followersCount: string | undefined = undefined;
    let followingCount: string | undefined = undefined;
    let postsCount: string | undefined = undefined;
    let profileAvatarUrl: string | undefined = undefined;
    let profileName: string | undefined = undefined;
    let bio: string | undefined = undefined;
    let websiteUrl: string | undefined = undefined;
    let username = "store4riders";
    let fetchedReels: IInstagramReel[] = [];

    // 1. Fetch Profile / Account Details (Followers, following, posts, bio, avatar)
    if (accountId) {
      try {
        const userRes = await fetch(
          `https://graph.facebook.com/v19.0/${accountId}?fields=id,username,name,profile_picture_url,followers_count,follows_count,media_count,biography,website&access_token=${token}`,
          { headers: { Accept: "application/json" } }
        );
        if (userRes.ok) {
          const userData = await userRes.json();
          if (userData.username) username = userData.username;
          if (userData.name) profileName = userData.name;
          if (userData.biography) bio = userData.biography;
          if (userData.website) websiteUrl = userData.website;
          if (userData.profile_picture_url) profileAvatarUrl = userData.profile_picture_url;
          if (userData.followers_count !== undefined) {
            followersCount = formatCompactCount(Number(userData.followers_count));
          }
          if (userData.follows_count !== undefined) {
            followingCount = formatCompactCount(Number(userData.follows_count));
          }
          if (userData.media_count !== undefined) {
            postsCount = Number(userData.media_count).toLocaleString("en-IN");
          }
          logger.info(`Instagram profile fetched for @${username}`, {
            profileName,
            followersCount,
            followingCount,
            postsCount,
            hasBio: !!bio,
            hasAvatar: !!profileAvatarUrl,
          });
        } else {
          const errData = await userRes.json().catch(() => ({}));
          logger.warn("Failed to fetch Instagram account details from Graph API", errData);
        }
      } catch (err: any) {
        logger.warn("Error fetching Instagram profile", { error: err.message });
      }
    }

    // Load existing config once so we can reuse already-mirrored CloudFront thumbnails
    const currentConfig = await HomepageRepository.getConfig();
    const currentSections = currentConfig.sections || ({} as any);
    const existingSocial = currentSections.socialMedia || {};
    const rawExistingReels: IInstagramReel[] = Array.isArray(existingSocial.reels)
      ? existingSocial.reels
      : [];

    const existingMirroredThumbById = new Map<string, string>();
    const existingMirroredThumbByUrl = new Map<string, string>();
    const existingMirroredVideoById = new Map<string, string>();
    const existingMirroredVideoByUrl = new Map<string, string>();
    for (const r of rawExistingReels) {
      if (r.thumbnailUrl && !HomepageService.isMetaCdnUrl(r.thumbnailUrl) && r.thumbnailUrl.startsWith("http")) {
        if (r.id) existingMirroredThumbById.set(r.id, r.thumbnailUrl);
        if (r.instagramUrl) {
          existingMirroredThumbByUrl.set(r.instagramUrl.replace(/\/$/, ""), r.thumbnailUrl);
        }
      }
      if (
        r.videoType === "upload" &&
        r.videoUrl &&
        !HomepageService.isMetaCdnUrl(r.videoUrl) &&
        r.videoUrl.startsWith("http") &&
        isDirectVideoUrl(r.videoUrl)
      ) {
        if (r.id) existingMirroredVideoById.set(r.id, r.videoUrl);
        if (r.instagramUrl) {
          existingMirroredVideoByUrl.set(r.instagramUrl.replace(/\/$/, ""), r.videoUrl);
        }
      }
    }

    // 2. Fetch Media (Both Owned Media /media AND Co-Authored / Collaborator Reels /collaborative_media)
    const mediaEndpoint = accountId
      ? `https://graph.facebook.com/v21.0/${accountId}/media?fields=id,caption,media_type,media_product_type,media_url,permalink,thumbnail_url,timestamp,like_count,comments_count,insights.metric(views,total_views)&access_token=${token}&limit=100`
      : `https://graph.instagram.com/me/media?fields=id,caption,media_type,media_url,permalink,thumbnail_url,timestamp&access_token=${token}&limit=100`;

    const collabEndpoint = accountId
      ? `https://graph.facebook.com/v21.0/${accountId}/collaborative_media?fields=id,caption,media_type,media_product_type,media_url,permalink,thumbnail_url,timestamp,like_count,comments_count&access_token=${token}&limit=50`
      : null;

    const tagsEndpoint = accountId
      ? `https://graph.facebook.com/v21.0/${accountId}/tags?fields=id,caption,media_type,media_product_type,media_url,permalink,thumbnail_url,timestamp,like_count,comments_count&access_token=${token}&limit=50`
      : null;

    try {
      const mediaRes = await fetch(mediaEndpoint, { headers: { Accept: "application/json" } });
      if (!mediaRes.ok) {
        const errJson = await mediaRes.json().catch(() => ({}));
        throw new AppError(errJson?.error?.message || "Failed to fetch media from Instagram API", 400);
      }
      const mediaData = await mediaRes.json();
      const items = Array.isArray(mediaData.data) ? [...mediaData.data] : [];

      // Fetch Co-authored / Collaborator Reels from /collaborative_media if available
      if (collabEndpoint) {
        try {
          const collabRes = await fetch(collabEndpoint, { headers: { Accept: "application/json" } });
          if (collabRes.ok) {
            const collabData = await collabRes.json();
            const collabItems = Array.isArray(collabData.data) ? collabData.data : [];
            const existingIds = new Set(items.map((i) => i.id));
            let addedCollabCount = 0;
            collabItems.forEach((ci: any) => {
              if (!existingIds.has(ci.id)) {
                items.push(ci);
                existingIds.add(ci.id);
                addedCollabCount++;
              }
            });
            logger.info(`Fetched ${addedCollabCount} collaborative reels from Meta Graph API`);
          } else {
            const collabErr = await collabRes.json().catch(() => ({}));
            logger.warn("Collaborative media edge check returned non-ok status:", {
              code: collabErr?.error?.code,
              message: collabErr?.error?.message,
            });
          }
        } catch (collabErr: any) {
          logger.warn("Could not query Instagram /collaborative_media endpoint", {
            error: collabErr.message,
          });
        }
      }

      // Fetch Co-authored / Collaborator Reels from /tags if available (fallback)
      if (tagsEndpoint) {
        try {
          const tagsRes = await fetch(tagsEndpoint, { headers: { Accept: "application/json" } });
          if (tagsRes.ok) {
            const tagsData = await tagsRes.json();
            const tagsItems = Array.isArray(tagsData.data) ? tagsData.data : [];
            const existingIds = new Set(items.map((i) => i.id));
            tagsItems.forEach((ti: any) => {
              if (!existingIds.has(ti.id)) {
                items.push(ti);
                existingIds.add(ti.id);
              }
            });
            logger.info(`Fetched ${tagsItems.length} collaborator/tagged items from Meta Graph API`);
          } else {
            const tagsErr = await tagsRes.json().catch(() => ({}));
            logger.warn("Tags edge check for collaborations returned non-ok status:", {
              code: tagsErr?.error?.code,
              message: tagsErr?.error?.message,
            });
          }
        } catch (tagsErr: any) {
          logger.warn("Could not query Instagram /tags endpoint for collaborator reels", {
            error: tagsErr.message,
          });
        }
      }

      // Filter strictly for GENUINE VIDEO REELS (Never import static graphic posters/photos into the Reels section)
      const genuineVideoReels = items.filter(
        (item: any) =>
          item.media_type === "VIDEO" ||
          item.media_product_type === "REELS" ||
          (item.permalink && item.permalink.includes("/reel/"))
      );

      // If genuine video reels exist, use only them. If none exist (rare fallback), use latest items.
      const candidateItems = genuineVideoReels.length > 0 ? genuineVideoReels : items;

      // Sort genuine video reels strictly by timestamp descending so the newest/latest reel ALWAYS comes first
      const sortedReels = [...candidateItems].sort((a: any, b: any) => {
        const timeA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
        const timeB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
        return timeB - timeA;
      });

      // Resolve direct MP4 streams & mirror thumbnails in parallel batches so sync finishes quickly without timeouts.
      // Reels where Meta withholds direct MP4 (e.g. collaborative reels) fall back to Instagram embed playback.
      const TARGET_REELS_COUNT = 24;
      const SYNC_BATCH_SIZE = 5;
      const targetItems = sortedReels.slice(0, TARGET_REELS_COUNT);
      const playableReels: IInstagramReel[] = [];

      for (let start = 0; start < targetItems.length; start += SYNC_BATCH_SIZE) {
        const batch = targetItems.slice(start, start + SYNC_BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (item: any, batchIdx: number): Promise<IInstagramReel> => {
            const idx = start + batchIdx;
            const isVideo =
              item.media_type === "VIDEO" ||
              item.media_product_type === "REELS" ||
              isDirectVideoUrl(item.media_url) ||
              (item.permalink && item.permalink.includes("/reel/"));

            let videoUrl = item.media_url || "";
            let isDirectStream = Boolean(item.media_url && isDirectVideoUrl(item.media_url));

            // Extract direct MP4 stream & authentic live views from Instagram embed when available
            let extractedViewsCount: number | null = null;
            let extractedLikesCount: number | null = null;

            if (isVideo && item.permalink && item.permalink.includes("/reel/")) {
              const extracted = await HomepageService.extractVideoData(item.permalink);
              if (extracted.videoUrl) {
                videoUrl = extracted.videoUrl;
                isDirectStream = true;
              }
              if (extracted.viewsCount !== null && !isNaN(extracted.viewsCount)) {
                extractedViewsCount = extracted.viewsCount;
              }
              if (extracted.likesCount !== null && !isNaN(extracted.likesCount)) {
                extractedLikesCount = extracted.likesCount;
              }
            }

            const isUploadedVideo = isDirectStream && Boolean(videoUrl);
            if (isUploadedVideo) {
              const existingMirroredVideo =
                (item.id && existingMirroredVideoById.get(item.id)) ||
                (item.permalink &&
                  existingMirroredVideoByUrl.get(item.permalink.replace(/\/$/, "")));
              videoUrl = existingMirroredVideo
                ? existingMirroredVideo
                : await HomepageService.mirrorInstagramVideo(
                    videoUrl,
                    item.id || `reel-${idx}`
                  );
            }
            const caption = item.caption
              ? item.caption.split("\n")[0].slice(0, 100)
              : `Store4Riders Reel #${idx + 1}`;
            const rawThumbnail = item.thumbnail_url || item.media_url || "/helmetcat.jpg";
            const existingMirroredThumb =
              (item.id && existingMirroredThumbById.get(item.id)) ||
              (item.permalink &&
                existingMirroredThumbByUrl.get(item.permalink.replace(/\/$/, "")));
            const thumbnail = existingMirroredThumb
              ? existingMirroredThumb
              : await HomepageService.mirrorInstagramThumbnail(
                  rawThumbnail,
                  item.id || `reel-${idx}`
                );

            // Prioritize 100% authentic live views:
            // 1. Official Meta Graph API Insights (total_views or views across all surfaces)
            // 2. Direct Instagram embed video_view_count if Graph API insights unavailable (e.g. collaborative posts)
            let realViewsCount: number | null = null;
            if (item.insights && Array.isArray(item.insights.data)) {
              const totalViewsMetric = item.insights.data.find((m: any) => m.name === "total_views");
              const viewsMetric = item.insights.data.find((m: any) => m.name === "views");
              const chosen = totalViewsMetric || viewsMetric;
              if (
                chosen &&
                Array.isArray(chosen.values) &&
                chosen.values[0] &&
                chosen.values[0].value !== undefined &&
                chosen.values[0].value !== null
              ) {
                realViewsCount = Number(chosen.values[0].value);
              }
            }

            if (realViewsCount === null && extractedViewsCount !== null && !isNaN(extractedViewsCount)) {
              realViewsCount = extractedViewsCount;
            }

            const likesNum =
              extractedLikesCount !== null && extractedLikesCount > 0
                ? extractedLikesCount
                : item.like_count !== undefined
                ? Number(item.like_count)
                : 0;
            const likesFormatted = formatCompactCount(likesNum);

            const viewsFormatted =
              realViewsCount !== null && !isNaN(realViewsCount) && realViewsCount > 0
                ? formatCompactCount(realViewsCount)
                : "";

            return {
              id: item.id || `ig-${idx}`,
              title: caption,
              thumbnailUrl: thumbnail,
              videoType: isUploadedVideo ? "upload" : "embed",
              videoUrl: videoUrl || item.permalink || "",
              instagramUrl: item.permalink || `https://www.instagram.com/${username}/`,
              views: viewsFormatted,
              likes: likesFormatted,
              author: `@${username}`,
              order: idx + 1,
              isActive: true,
              timestamp: item.timestamp,
            };
          })
        );
        playableReels.push(...batchResults);
      }

      fetchedReels = playableReels;

      const videoCount = fetchedReels.filter((r) => r.videoType === "upload").length;
      logger.info(
        `Successfully mapped ${fetchedReels.length} genuine Instagram Video Reels (${videoCount} playable video streams, sorted newest first)`
      );
    } catch (err: any) {
      logger.error("Error fetching Instagram media", { error: err.message });
      throw new AppError(`Instagram Media Sync failed: ${err.message}`, 400);
    }

    // 3. Update Homepage Sections in Database (Smart Merge preserving Admin sequence & custom overrides)
    // Preserve manual embed reels, custom uploads, and genuine playable Instagram video reels
    const existingReels = rawExistingReels.filter((r) => {
      const isManualEmbed = r.videoType === "embed";
      const isCustomUpload = r.videoType === "upload" && !r.id?.startsWith("17") && !r.id?.startsWith("18");
      const isPlayableVideoReel =
        r.videoType === "upload" &&
        isDirectVideoUrl(r.videoUrl);
      return isManualEmbed || isCustomUpload || isPlayableVideoReel;
    });

    let finalReels: IInstagramReel[] = [];

    if (existingReels.length === 0) {
      // First-time or cleaned sync: use fresh genuine video reels directly
      finalReels = fetchedReels;
    } else {
      // Lookup maps for existing reels to match by Instagram ID or permalink URL
      const existingById = new Map<string, IInstagramReel>();
      const existingByUrl = new Map<string, IInstagramReel>();
      existingReels.forEach((r) => {
        if (r.id) existingById.set(r.id, r);
        if (r.instagramUrl) {
          existingByUrl.set(r.instagramUrl, r);
          existingByUrl.set(r.instagramUrl.replace(/\/$/, ""), r);
        }
      });

      const fetchedById = new Map<string, IInstagramReel>();
      fetchedReels.forEach((r) => {
        if (r.id) fetchedById.set(r.id, r);
      });

      // 1. Update existing reels in place: refresh views/likes from Instagram while strictly preserving
      //    the admin's custom sequence (order), manual title overrides, and isActive toggle!
      const updatedExisting = existingReels.map((ex) => {
        const fresh =
          (ex.id && fetchedById.get(ex.id)) ||
          (ex.instagramUrl &&
            fetchedReels.find(
              (f) =>
                f.instagramUrl === ex.instagramUrl ||
                f.instagramUrl?.replace(/\/$/, "") === ex.instagramUrl?.replace(/\/$/, "")
            ));

        if (fresh) {
          const videoUrl =
            fresh.videoType === "upload" && fresh.videoUrl
              ? fresh.videoUrl
              : ex.videoUrl || fresh.videoUrl;
          const videoType = fresh.videoType === "upload" ? "upload" : ex.videoType || fresh.videoType;

          // Never downgrade views or likes: preserve higher counts from live app or admin edits
          const freshViewsNum = parseCompactCount(fresh.views);
          const exViewsNum = parseCompactCount(ex.views);
          const finalViews = exViewsNum > freshViewsNum ? ex.views : (fresh.views || ex.views || "");

          const freshLikesNum = parseCompactCount(fresh.likes);
          const exLikesNum = parseCompactCount(ex.likes);
          const finalLikes = exLikesNum > freshLikesNum ? ex.likes : (fresh.likes || ex.likes || "0");

          return {
            ...ex,
            id: fresh.id || ex.id,
            views: finalViews,
            likes: finalLikes,
            thumbnailUrl: ex.thumbnailUrl || fresh.thumbnailUrl,
            videoType,
            videoUrl,
            // If admin wrote a custom title, keep it; otherwise update with latest caption
            title: ex.title || fresh.title,
            // Admin sequence & active state are 100% PRESERVED
            order: ex.order,
            isActive: ex.isActive !== undefined ? ex.isActive : true,
            timestamp: ex.timestamp || fresh.timestamp,
          };
        }
        // Custom admin uploaded reels (not in Instagram API) are preserved completely
        return ex;
      });

      // 2. Detect genuinely new reels posted on Instagram since last sync
      const brandNewReels = fetchedReels.filter(
        (fresh) =>
          !existingById.has(fresh.id || "") &&
          !existingByUrl.has(fresh.instagramUrl || "") &&
          !existingByUrl.has(fresh.instagramUrl?.replace(/\/$/, "") || "")
      );

      // Merge existing and new reels, sorting chronologically by timestamp descending
      const combinedReels = [...updatedExisting, ...brandNewReels].sort((a, b) => {
        const timeA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
        const timeB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
        return timeB - timeA;
      });

      // Keep up to 24 top reels
      finalReels = combinedReels.slice(0, 24);
      finalReels.forEach((r, idx) => {
        r.order = idx + 1;
      });
    }

    const updatedSocial: ISocialMediaSectionConfig = {
      ...existingSocial,
      sectionTitle: existingSocial.sectionTitle && existingSocial.sectionTitle.toUpperCase() !== "INSTA REELS" ? existingSocial.sectionTitle : "Store4Riders on Insta",
      instagramHandle: username || existingSocial.instagramHandle || "store4riders",
      instagramProfileUrl: `https://www.instagram.com/${username}/`,
      profileName: profileName ?? existingSocial.profileName,
      bio: bio ?? existingSocial.bio,
      websiteUrl: websiteUrl ?? existingSocial.websiteUrl,
      followersCount: followersCount ?? existingSocial.followersCount,
      followingCount: followingCount ?? existingSocial.followingCount,
      postsCount: postsCount ?? existingSocial.postsCount,
      profileAvatarUrl: profileAvatarUrl ?? existingSocial.profileAvatarUrl,
      reels: finalReels.length > 0 ? finalReels : existingSocial.reels,
      reelImages:
        finalReels.length > 0
          ? finalReels.map((r) => r.thumbnailUrl).slice(0, 6)
          : existingSocial.reelImages,
      bannerTop: existingSocial.bannerTop
        ? {
            ...existingSocial.bannerTop,
            linkUrl: normalizeHomepageLinkUrl(existingSocial.bannerTop.linkUrl, ""),
          }
        : { imageUrl: "", linkUrl: "" },
      bannerBottom: existingSocial.bannerBottom
        ? {
            ...existingSocial.bannerBottom,
            linkUrl: normalizeHomepageLinkUrl(existingSocial.bannerBottom.linkUrl, ""),
          }
        : { imageUrl: "", linkUrl: "" },
      lastSyncedAt: new Date().toISOString(),
    };

    const updatedConfig = await HomepageRepository.updateSections({
      ...currentSections,
      socialMedia: updatedSocial,
    });

    // Auto-clean S3 objects belonging to reels evicted from the active sliding window
    const retainedUrls = new Set<string>();
    for (const r of updatedSocial.reels || []) {
      if (r.thumbnailUrl) retainedUrls.add(r.thumbnailUrl);
      if (r.videoUrl) retainedUrls.add(r.videoUrl);
    }
    const evictedS3Urls: string[] = [];
    for (const oldReel of rawExistingReels) {
      if (oldReel.thumbnailUrl && !retainedUrls.has(oldReel.thumbnailUrl) && !HomepageService.isMetaCdnUrl(oldReel.thumbnailUrl)) {
        evictedS3Urls.push(oldReel.thumbnailUrl);
      }
      if (oldReel.videoUrl && !retainedUrls.has(oldReel.videoUrl) && !HomepageService.isMetaCdnUrl(oldReel.videoUrl)) {
        evictedS3Urls.push(oldReel.videoUrl);
      }
    }
    if (evictedS3Urls.length > 0) {
      deleteS3ObjectsByUrls(evictedS3Urls, ["uploads/reel-", "reels/"]).catch(() => {});
    }

    await this.invalidateCache();
    await setCache(INSTAGRAM_LAST_SYNC_KEY, Date.now(), INSTAGRAM_AUTO_SYNC_TTL).catch(() => {});
    return updatedConfig;
  }

  /**
   * Resolves a stored direct video stream URL (and optional Instagram permalink for expiry recovery)
   * for a reel by its ID (SSRF-safe lookup).
   */
  static async getReelPlaybackTargetById(
    reelId: string
  ): Promise<{ videoUrl: string; instagramUrl?: string }> {
    if (!reelId) {
      throw new NotFoundError("Reel video");
    }
    const config = await this.getPublicConfig();
    const reels = config?.sections?.socialMedia?.reels || [];
    const match = reels.find(
      (r: any) => String(r.id || "") === reelId || String(r._id || "") === reelId
    );
    if (!match?.videoUrl || !match.videoUrl.startsWith("https://") || !isDirectVideoUrl(match.videoUrl)) {
      throw new NotFoundError("Reel video");
    }
    return {
      videoUrl: match.videoUrl,
      ...(typeof match.instagramUrl === "string" && match.instagramUrl.startsWith("https://")
        ? { instagramUrl: match.instagramUrl }
        : {}),
    };
  }

  /**
   * Resolves a stored direct video stream URL for a reel by its ID (SSRF-safe lookup).
   */
  static async getReelVideoUrlById(reelId: string): Promise<string> {
    const target = await this.getReelPlaybackTargetById(reelId);
    return target.videoUrl;
  }

  /**
   * Invalidate Redis and in-memory cache.
   */
  static async invalidateCache(): Promise<void> {
    try {
      await bumpCacheVersion("homepage");
      await Promise.all([
        deleteCache(HOMEPAGE_CACHE_KEY),
        deleteCache(LEGACY_HOMEPAGE_CACHE_KEY),
      ]);
      await markCacheDirty({ globalTargets: ["homepage"] });
      const { triggerStorefrontRevalidation } = await import("../../core/utils/storefrontRevalidate");
      triggerStorefrontRevalidation(["/"]);
    } catch (err) {
      logger.warn("Failed to delete homepage cache:", err);
    }
  }

  /**
   * Resolve direct MP4 stream and authentic live video view count & like count
   * directly from Instagram's public embed payload.
   * Works seamlessly for both own reels and co-authored / collaborator reels.
   */
  static async extractVideoData(permalink: string): Promise<{
    videoUrl: string | null;
    viewsCount: number | null;
    likesCount: number | null;
  }> {
    const result = {
      videoUrl: null as string | null,
      viewsCount: null as number | null,
      likesCount: null as number | null,
    };
    const embedUrl = getInstagramEmbedUrl(permalink);
    if (!embedUrl) return result;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(embedUrl, {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) return result;
      const html = await res.text();

      // 1. Direct high-definition MP4 stream (decode JSON unicode & HTML escapes before stripping slashes)
      const vIdx = html.indexOf("video_url");
      if (vIdx !== -1) {
        const httpIdx = html.indexOf("https:", vIdx);
        const endIdx = httpIdx !== -1 ? html.indexOf(".mp4", httpIdx) : -1;
        if (httpIdx !== -1 && endIdx !== -1) {
          const quoteIdx = html.indexOf('"', endIdx);
          if (quoteIdx > endIdx) {
            const rawUrl = html.slice(httpIdx, quoteIdx);
            const decodedUrl = rawUrl
              .replace(/\\u0026/gi, "&")
              .replace(/\\u0025/gi, "%")
              .replace(/\\u003d/gi, "=")
              .replace(/\\u002f/gi, "/")
              .replace(/\\\//g, "/")
              .replace(/\\+$/g, "")
              .replace(/\\+/g, "")
              .replace(/&amp;/g, "&");
            if (decodedUrl.startsWith("https://") && isDirectVideoUrl(decodedUrl)) {
              result.videoUrl = decodedUrl;
            }
          }
        }
      }

      // 2. Real live view count from Instagram payload
      const viewMatch =
        html.match(/video_view_count\\":\s*(\d+)/i) ||
        html.match(/"video_view_count":\s*(\d+)/i) ||
        html.match(/video_play_count\\":\s*(\d+)/i) ||
        html.match(/"video_play_count":\s*(\d+)/i);
      if (viewMatch && viewMatch[1]) {
        result.viewsCount = parseInt(viewMatch[1], 10);
      }

      // 3. Real live like count
      const likeMatch =
        html.match(/edge_liked_by\\":{\\"count\\":\s*(\d+)/i) ||
        html.match(/"edge_liked_by":\s*{\s*"count":\s*(\d+)/i);
      if (likeMatch && likeMatch[1]) {
        result.likesCount = parseInt(likeMatch[1], 10);
      }

      return result;
    } catch {
      return result;
    }
  }

  /**
   * Resolve direct high-definition MP4 stream from Instagram's public embed payload.
   * Enables native in-browser playback so users never get redirected away to Instagram.
   */
  static async extractVideoMp4(permalink: string): Promise<string | null> {
    const data = await this.extractVideoData(permalink);
    return data.videoUrl;
  }
}
