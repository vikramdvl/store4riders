import { randomInt } from "crypto";
import { ReviewRepository } from "./review.repository";
import { IReview, IStoreReview } from "@store4riders/shared-types";
import { ConflictError, ValidationError, AppError, NotFoundError } from "../../core/errors/AppError";
import { logger } from "../../core/utils/logger";
import { getCache, setCache, deleteCache, clearReviewCaches, clearProductCaches } from "../../core/cache/redis";

const REVIEW_CACHE_TTL = 1800; // 30 minutes (invalidated instantly on review write/sync)
const STORE_REVIEWS_POOL_KEY = "reviews_store_pool_v3";
const STORE_REVIEWS_POOL_LIMIT = 100;
const STORE_REVIEWS_SCAN_LIMIT = 1000;
const FRESH_STORE_REVIEWS_MAX_AGE_DAYS = 60;
const FRESH_STORE_REVIEWS_MIN_RATING = 4;
const FRESH_STORE_REVIEWS_MIN_RECENT_COUNT = 10;
const FRESH_STORE_REVIEWS_FALLBACK_LIMIT = 20;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const RELATIVE_UNIT_MS: Record<string, number> = {
  second: 1000,
  sec: 1000,
  minute: 60 * 1000,
  min: 60 * 1000,
  hour: 60 * 60 * 1000,
  hr: 60 * 60 * 1000,
  day: MS_PER_DAY,
  week: 7 * MS_PER_DAY,
  wk: 7 * MS_PER_DAY,
  month: 30 * MS_PER_DAY,
  mo: 30 * MS_PER_DAY,
  year: 365 * MS_PER_DAY,
  yr: 365 * MS_PER_DAY,
};

function toValidTimestampMs(value?: Date | string | null): number | null {
  if (!value) return null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Resolves a store review's approximate publish timestamp in milliseconds.
 * Prefers exact `isoDate`, then parses SerpApi relative or absolute `date` strings
 * anchored to `updatedAt` / `createdAt` (never newer than `nowMs`).
 */
export function parseStoreReviewTimestampMs(
  review: Partial<IStoreReview>,
  nowMs: number = Date.now()
): number | null {
  const isoMs = toValidTimestampMs(review.isoDate);
  if (isoMs !== null) {
    return isoMs;
  }

  const rawDate = typeof review.date === "string" ? review.date.trim() : "";
  if (!rawDate) {
    return null;
  }

  const storedAnchor = toValidTimestampMs(review.updatedAt) ?? toValidTimestampMs(review.createdAt);
  const anchorMs = storedAnchor !== null ? Math.min(storedAnchor, nowMs) : nowMs;
  const normalized = rawDate.toLowerCase().replace(/^edited\s+/i, "").trim();

  if (/^(just now|today|moments? ago|a moment ago|recently)$/.test(normalized)) {
    return anchorMs;
  }
  if (normalized === "yesterday") {
    return anchorMs - MS_PER_DAY;
  }
  if (normalized === "in the last week") {
    return anchorMs - 7 * MS_PER_DAY;
  }

  const relMatch = normalized.match(
    /^(a|an|\d+)\s+(second|sec|minute|min|hour|hr|day|week|wk|month|mo|year|yr)s?\s+ago$/
  );
  if (relMatch) {
    const count = relMatch[1] === "a" || relMatch[1] === "an" ? 1 : parseInt(relMatch[1], 10);
    const unitMs = RELATIVE_UNIT_MS[relMatch[2]];
    if (Number.isFinite(count) && unitMs) {
      return anchorMs - count * unitMs;
    }
  }

  // Avoid treating a bare 4-digit year (e.g. "2026") as Jan 1 of that year
  if (/^\d{4}$/.test(normalized)) {
    return null;
  }

  const parsedAbsolute = Date.parse(rawDate);
  return Number.isFinite(parsedAbsolute) ? parsedAbsolute : null;
}

/**
 * Selects the fresh randomization pool for storefront displays:
 * - Only reviews rated 4+ stars.
 * - Uses reviews from the last 60 days when at least 10 qualify.
 * - Otherwise falls back to the most recent 20 reviews with a 4+ rating.
 */
export function selectFreshStoreReviewPool(
  pool: IStoreReview[],
  nowMs: number = Date.now()
): IStoreReview[] {
  const cutoffMs = nowMs - FRESH_STORE_REVIEWS_MAX_AGE_DAYS * MS_PER_DAY;
  const maxFutureMs = nowMs + MS_PER_DAY;

  const ratedEntries = pool
    .filter((review) => {
      const rating = Number(review.rating);
      return Number.isFinite(rating) && rating >= FRESH_STORE_REVIEWS_MIN_RATING;
    })
    .map((review) => {
      const reviewMs = parseStoreReviewTimestampMs(review, nowMs);
      const createdMs = toValidTimestampMs(review.createdAt) ?? 0;
      return { review, reviewMs, createdMs };
    });

  ratedEntries.sort((a, b) => {
    const aHasDate = a.reviewMs !== null;
    const bHasDate = b.reviewMs !== null;
    if (aHasDate && bHasDate && a.reviewMs !== b.reviewMs) {
      return (b.reviewMs as number) - (a.reviewMs as number);
    }
    if (aHasDate !== bHasDate) {
      return aHasDate ? -1 : 1;
    }
    return b.createdMs - a.createdMs;
  });

  const withinLast60Days = ratedEntries.filter(
    (entry) =>
      entry.reviewMs !== null &&
      entry.reviewMs >= cutoffMs &&
      entry.reviewMs <= maxFutureMs
  );

  if (withinLast60Days.length >= FRESH_STORE_REVIEWS_MIN_RECENT_COUNT) {
    return withinLast60Days.map((entry) => entry.review);
  }

  return ratedEntries
    .slice(0, FRESH_STORE_REVIEWS_FALLBACK_LIMIT)
    .map((entry) => entry.review);
}

/**
 * @class ReviewService
 * @description Core business logic for Product & Store (Google) Reviews.
 */
export class ReviewService {
  private static async syncProductRatingStats(productId: string): Promise<void> {
    try {
      const stats = await ReviewRepository.calculateRatingStats(productId);
      const { ProductRepository } = await import("../product/product.repository");
      await ProductRepository.updateRatingStats(productId, stats.avgRating, stats.reviewCount);
      await clearProductCaches(Boolean(productId)).catch(() => {});
      logger.info(`Updated rating stats for product ${productId}`, stats);
    } catch (err: any) {
      logger.error("Failed to update product rating stats", { error: err.message, productId });
    }
    await deleteCache(`reviews_product_v1_${productId}`);
  }

  static async addReview(userId: string, data: Partial<IReview>): Promise<IReview> {
    const existing = await ReviewRepository.findByUserAndProduct(userId, data.productId!);
    if (existing) {
      throw new ConflictError("You have already reviewed this product");
    }

    const review = await ReviewRepository.create({ ...data, userId });
    await this.syncProductRatingStats(data.productId!);
    return review;
  }

  static async listAdminReviews(params: {
    page: number;
    limit: number;
    status?: "all" | "pending" | "approved" | "rejected";
    search?: string;
    rating?: number;
  }) {
    return ReviewRepository.findAllAdmin(params);
  }

  static async moderateReview(
    id: string,
    payload: { status?: "pending" | "approved" | "rejected"; isVerified?: boolean; adminReply?: string }
  ): Promise<IReview> {
    const existing = await ReviewRepository.findById(id);
    if (!existing) {
      throw new NotFoundError("Review");
    }

    const updates: {
      status?: "pending" | "approved" | "rejected";
      isVerified?: boolean;
      adminReply?: string;
      repliedAt?: Date;
    } = {};

    if (payload.status !== undefined) updates.status = payload.status;
    if (payload.isVerified !== undefined) updates.isVerified = payload.isVerified;
    if (payload.adminReply !== undefined) {
      updates.adminReply = payload.adminReply;
      updates.repliedAt = payload.adminReply ? new Date() : undefined;
    }

    const updated = await ReviewRepository.updateModeration(id, updates);
    if (!updated) throw new NotFoundError("Review");

    await this.syncProductRatingStats(String(existing.productId));
    return updated;
  }

  static async deleteReview(id: string): Promise<{ deleted: true; id: string }> {
    const deleted = await ReviewRepository.deleteById(id);
    if (!deleted) {
      throw new NotFoundError("Review");
    }
    await this.syncProductRatingStats(String(deleted.productId));
    return { deleted: true, id };
  }

  static async markHelpful(id: string, userId: string): Promise<IReview> {
    const { review, alreadyVoted } = await ReviewRepository.incrementHelpfulVotes(id, userId);
    if (alreadyVoted) {
      throw new ConflictError("You have already marked this review as helpful");
    }
    if (!review) {
      throw new NotFoundError("Review");
    }
    await deleteCache(`reviews_product_v1_${review.productId}`);
    return review;
  }

  static async getProductReviews(productId: string): Promise<IReview[]> {
    const cacheKey = `reviews_product_v1_${productId}`;
    const cached = await getCache(cacheKey);
    if (cached) return cached as IReview[];

    const reviews = await ReviewRepository.findByProductId(productId);
    await setCache(cacheKey, reviews, REVIEW_CACHE_TTL);
    return reviews;
  }

  static async getStoreReviews(
    limit: number = 10,
    random: boolean = false,
    excludeIds: string[] = []
  ): Promise<IStoreReview[]> {
    // Fast-path: serve both random and non-random store review requests from a cached pool
    if (limit <= STORE_REVIEWS_POOL_LIMIT) {
      let pool = (await getCache(STORE_REVIEWS_POOL_KEY)) as IStoreReview[] | null;
      if (!Array.isArray(pool) || pool.length === 0) {
        pool = await ReviewRepository.getStoreReviews(STORE_REVIEWS_SCAN_LIMIT, false, []);
        if (pool.length === 0 && process.env.SERPAPI_KEY) {
          try {
            logger.info("Store reviews collection is empty in DB. Auto-syncing from Google via SerpApi...");
            pool = await this.syncGoogleReviews();
          } catch (err: any) {
            logger.warn("Auto-syncing Google reviews on empty state failed", { error: err.message });
          }
        }
        if (pool.length > 0) {
          await setCache(STORE_REVIEWS_POOL_KEY, pool, REVIEW_CACHE_TTL);
        }
      }

      // Randomized storefront displays sample strictly from fresh 4+ star reviews
      // (last 60 days when at least 10 qualify, or most recent 20 otherwise).
      const candidatePool = random ? selectFreshStoreReviewPool(pool) : pool;

      const excludeSet = new Set(excludeIds.map((id) => String(id)));
      const filtered = excludeSet.size > 0
        ? candidatePool.filter((r: any) => !excludeSet.has(String(r._id || "")) && !excludeSet.has(String(r.externalId || "")))
        : candidatePool;

      if (random && filtered.length > 1) {
        const shuffled = [...filtered];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = randomInt(i + 1);
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return shuffled.slice(0, limit);
      }

      return filtered.slice(0, limit);
    }

    let reviews = await ReviewRepository.getStoreReviews(limit, random, excludeIds);
    if (reviews.length === 0 && process.env.SERPAPI_KEY) {
      try {
        logger.info("Store reviews collection is empty in DB. Auto-syncing from Google via SerpApi...");
        reviews = await this.syncGoogleReviews();
      } catch (err: any) {
        logger.warn("Auto-syncing Google reviews on empty state failed", { error: err.message });
      }
    }

    return reviews;
  }

  static async getStoreRatingStats(): Promise<{ rating: number; reviewCount: string }> {
    const cacheKey = "reviews_store_stats_v1";
    const cached = await getCache(cacheKey);
    if (cached && typeof cached === "object") {
      return cached as { rating: number; reviewCount: string };
    }

    try {
      const { SettingRepository } = await import("../settings/setting.repository");
      const settings = await SettingRepository.getSettings();
      if (settings.googleLastSyncedAt && settings.googleRating && settings.googleRating > 0) {
        const result = {
          rating: settings.googleRating,
          reviewCount: settings.googleReviewCount ? String(settings.googleReviewCount) : "",
        };
        await setCache(cacheKey, result, REVIEW_CACHE_TTL);
        return result;
      }
    } catch {
      // Fallback to reviews calculation
    }
    const stats = await ReviewRepository.calculateStoreRatingStats();
    const result = {
      rating: stats.avgRating,
      reviewCount: stats.reviewCount > 0 ? `${stats.reviewCount}+` : "",
    };
    await setCache(cacheKey, result, REVIEW_CACHE_TTL);
    return result;
  }

  static async syncGoogleReviews(apiKey?: string, pages: number = 1): Promise<IStoreReview[]> {
    const resolvedKey = apiKey || process.env.SERPAPI_KEY;
    if (!resolvedKey) {
      throw new ValidationError("SerpApi key is required. Please provide it in the request or set SERPAPI_KEY in environment variables.");
    }

    const maxPages = Math.min(Math.max(pages, 1), 10);
    const allReviews: any[] = [];
    let nextToken: string | undefined = undefined;
    let placeRating: number | undefined = undefined;
    let placeReviewsCount: number | undefined = undefined;

    logger.info(`Fetching up to ${maxPages} page(s) of Google Reviews from SerpApi`);

    for (let p = 0; p < maxPages; p++) {
      let url = `https://serpapi.com/search.json?engine=google_maps_reviews&data_id=0x3bc2c00d5a48819f:0xd4b529549919577c&sort_by=newestFirst&api_key=${resolvedKey}`;
      if (nextToken) {
        url += `&next_page_token=${encodeURIComponent(nextToken)}`;
      }

      const response = await fetch(url);
      const data = await response.json();

      if (data.error) {
        if (allReviews.length > 0) break;
        logger.error("SerpApi returned error", { error: data.error });
        throw new AppError(`SerpApi error: ${data.error}`, 502);
      }

      // Extract dynamic live store rating directly from Google Maps place_info
      if (p === 0 && data.place_info) {
        if (typeof data.place_info.rating === "number") {
          placeRating = data.place_info.rating;
        } else if (typeof data.place_info.rating === "string") {
          placeRating = parseFloat(data.place_info.rating);
        }
        if (data.place_info.reviews !== undefined) {
          placeReviewsCount = typeof data.place_info.reviews === "number"
            ? data.place_info.reviews
            : parseInt(String(data.place_info.reviews), 10);
        }
      }

      if (!data.reviews || !Array.isArray(data.reviews) || data.reviews.length === 0) {
        break;
      }

      allReviews.push(...data.reviews);
      nextToken = data.serpapi_pagination?.next_page_token;
      if (!nextToken) break;
    }

    if (allReviews.length === 0) {
      throw new NotFoundError("No reviews returned from SerpApi for this location");
    }

    const mapped = allReviews.map((r: any, idx: number) => {
      const rawIsoDate = r.iso_date || r.iso_date_of_last_edit;
      const parsedIsoDate = rawIsoDate ? new Date(rawIsoDate) : undefined;
      const isoDate =
        parsedIsoDate && !Number.isNaN(parsedIsoDate.getTime()) ? parsedIsoDate : undefined;

      return {
        author: r.user?.name || "Customer",
        rating: typeof r.rating === "number" ? r.rating : 5,
        date: r.date || "Recently",
        ...(isoDate ? { isoDate } : {}),
        text: r.snippet || r.extracted_snippet?.original || "",
        link: r.link || r.share_link || "https://www.google.com/search?q=Store4Riders+Pune#lrd=0x3bc2c00d5a48819f:0xd4b529549919577c,1,,,,",
        avatarUrl: r.user?.thumbnail || undefined,
        source: "google" as const,
        externalId: r.review_id || `google-rev-${(r.user?.name || "customer").toLowerCase().replace(/[^a-z0-9]/g, "-")}-${idx}`,
        isActive: true,
      };
    });

    const saved = await ReviewRepository.saveStoreReviews(mapped);
    logger.info(`Successfully saved ${saved.length} store reviews to database across ${maxPages} page(s)`);

    // Dynamically persist live Google Maps rating to Settings
    if (placeRating !== undefined || placeReviewsCount !== undefined) {
      try {
        const { SettingRepository } = await import("../settings/setting.repository");
        await SettingRepository.updateSettings({
          ...(placeRating !== undefined && !isNaN(placeRating) ? { googleRating: placeRating } : {}),
          ...(placeReviewsCount ? { googleReviewCount: `${placeReviewsCount}+` } : {}),
          googleLastSyncedAt: new Date(),
        });
        logger.info(`Updated Google Store rating: ${placeRating}, reviews: ${placeReviewsCount}`);
      } catch (err: any) {
        logger.warn("Failed to update settings with Google rating", { error: err.message });
      }
    }

    await clearReviewCaches();
    return saved;
  }

  static async getAccountStatus(apiKey?: string): Promise<{
    planName: string;
    searchesPerMonth: number;
    searchesLeft: number;
    usageThisMonth: number;
    renewalDate: string | null;
  } | null> {
    const resolvedKey = apiKey || process.env.SERPAPI_KEY;
    if (!resolvedKey) return null;

    try {
      const res = await fetch(`https://serpapi.com/account.json?api_key=${resolvedKey}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return {
        planName: data.plan_name || "Free Plan",
        searchesPerMonth: data.searches_per_month ?? 250,
        searchesLeft: data.total_searches_left ?? data.plan_searches_left ?? 0,
        usageThisMonth: data.this_month_usage ?? 0,
        renewalDate: data.plan_renewal_date || null,
      };
    } catch {
      return null;
    }
  }
}
