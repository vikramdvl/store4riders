import { normalizeLegacyMediaUrl, resolveDirectExternalImageUrl } from "@store4riders/shared-utils";
import * as s3Storage from "../storage/s3";
import { UploadService } from "../../modules/upload/upload.service";
import { logger } from "./logger";

const DEFAULT_CONCURRENCY = 4;

/**
 * Checks whether S3 mirroring is safely available in the current runtime.
 * Returns false if S3 credentials are missing or mocked out in tests.
 */
function canMirrorToS3(): boolean {
  try {
    return typeof s3Storage.isS3Configured === "function" && s3Storage.isS3Configured();
  } catch {
    return false;
  }
}

function getConfiguredCdnHost(): string {
  try {
    if (typeof s3Storage.getPublicCdnBaseUrl === "function") {
      return new URL(s3Storage.getPublicCdnBaseUrl()).hostname.toLowerCase();
    }
  } catch {
    // Fall back to default CloudFront hostname below
  }
  return "d2zuvpvc0pfkya.cloudfront.net";
}

/**
 * Returns true if the URL is an external third-party HTTP(S) image URL that should
 * be mirrored to Store4Riders S3 + CloudFront CDN.
 *
 * Strictly skips:
 * - Empty values, relative paths (`/uploads/...`), `data:`, `blob:`
 * - URLs already hosted on Store4Riders CloudFront CDN or active/legacy S3 buckets
 * - Presigned S3 URLs (never interfere with signed upload/download URLs)
 * - Store4Riders own storefront/API origins and localhost
 */
export function isExternalMirrorableImageUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === "/no-image.svg") return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;

  // Never mirror presigned URLs
  if (/[?&](?:X-Amz-Signature|Signature)=/i.test(trimmed)) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();
  const cdnHost = getConfiguredCdnHost();

  // Already on configured Store4Riders CloudFront CDN
  if (host === cdnHost || host === "d2zuvpvc0pfkya.cloudfront.net") {
    return false;
  }

  // Already on active or legacy Store4Riders S3 buckets (virtual-hosted or path-style)
  if (
    /^store4riders(?:-media)?\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(host) ||
    (/^s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(host) &&
      (pathname.startsWith("/store4riders/") || pathname.startsWith("/store4riders-media/")))
  ) {
    return false;
  }

  // Skip Store4Riders own domains and local hosts
  if (
    host === "store4riders.com" ||
    host.endsWith(".store4riders.com") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "127.0.0.1"
  ) {
    return false;
  }

  return true;
}

export interface MediaMirrorWarning {
  url: string;
  reason: string;
}

export interface MirrorMediaOptions {
  /** Shared cache across a batch/CSV import so duplicate URLs are uploaded only once. */
  cache?: Map<string, string>;
  /** Shared in-flight promise map to deduplicate concurrent mirrors of the same URL. */
  inFlight?: Map<string, Promise<string>>;
  /** Max concurrent image downloads/uploads (default: 4). */
  concurrency?: number;
  /** Context label for structured warning logs (e.g. "ProductService.updateProduct"). */
  context?: string;
  /** Optional collector for failed/skipped external images so Admin UI can show clear feedback. */
  warnings?: MediaMirrorWarning[];
}

export interface MirrorContext {
  cache: Map<string, string>;
  inFlight: Map<string, Promise<string>>;
  concurrency: number;
  context: string;
  warnings: MediaMirrorWarning[];
}

export function createMirrorContext(options: MirrorMediaOptions = {}): MirrorContext {
  return {
    cache: options.cache ?? new Map<string, string>(),
    inFlight: options.inFlight ?? new Map<string, Promise<string>>(),
    concurrency: Math.max(1, Math.min(options.concurrency ?? DEFAULT_CONCURRENCY, 8)),
    context: options.context ?? "externalMediaMirror",
    warnings: options.warnings ?? [],
  };
}

/**
 * Formats a concise, human-readable Admin message summarizing any external images
 * that could not be copied to CloudFront (while the product itself saved safely).
 */
export function formatMediaMirrorWarningMessage(
  baseMessage: string,
  warnings: MediaMirrorWarning[]
): string {
  if (!warnings || warnings.length === 0) return baseMessage;
  const uniqueReasons = Array.from(new Set(warnings.map((w) => w.reason).filter(Boolean)));
  const previewReasons = uniqueReasons.slice(0, 2).join("; ");
  const extraCount = uniqueReasons.length > 2 ? ` (+${uniqueReasons.length - 2} more)` : "";
  const count = warnings.length;
  const imgWord = count === 1 ? "image" : "images";
  return `${baseMessage} — ${count} external ${imgWord} could not be copied to CloudFront (original link kept)${
    previewReasons ? `: ${previewReasons}${extraCount}` : ""
  }.`;
}

/**
 * Mirrors a single external image URL to Store4Riders S3 + CloudFront CDN using
 * `UploadService.importAndUploadImages` (SSRF-guarded, hotlink-retry, smart WebP).
 *
 * Never throws and never degrades a valid URL into a local `/uploads/...` path:
 * if S3 is unconfigured, the URL is already hosted on Store4Riders, or download/upload
 * fails, returns the normalized original URL safely.
 */
export async function mirrorExternalImageUrl(
  rawUrl?: string | null,
  altText?: string,
  options?: MirrorMediaOptions | MirrorContext
): Promise<string> {
  if (!rawUrl || typeof rawUrl !== "string") return rawUrl || "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  const normalized = normalizeLegacyMediaUrl(trimmed);
  if (!isExternalMirrorableImageUrl(normalized)) {
    return normalized || trimmed;
  }

  const directSourceUrl = resolveDirectExternalImageUrl(normalized);

  if (!canMirrorToS3()) {
    return directSourceUrl || normalized;
  }

  const ctx =
    options && "cache" in options && "inFlight" in options && options.cache instanceof Map && options.inFlight instanceof Map
      ? (options as MirrorContext)
      : createMirrorContext(options);

  const cached = ctx.cache.get(directSourceUrl);
  if (cached) return cached;

  const existingPromise = ctx.inFlight.get(directSourceUrl);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<string> => {
    try {
      const { imported, errors } = await UploadService.importAndUploadImages([
        { url: directSourceUrl, altText },
      ]);
      const uploadedUrl = imported?.[0]?.s3Url;

      // Only accept a hosted HTTP(S) CDN/S3 URL; never overwrite with a local fallback path
      if (uploadedUrl && /^https?:\/\//i.test(uploadedUrl)) {
        ctx.cache.set(directSourceUrl, uploadedUrl);
        logger.info(
          { context: ctx.context, sourceUrl: directSourceUrl, hostedUrl: uploadedUrl },
          "Mirrored external product image to Store4Riders CDN"
        );
        return uploadedUrl;
      }

      const reason = errors?.[0]?.error || "Unknown download/upload error";
      logger.warn(
        { context: ctx.context, sourceUrl: directSourceUrl, reason },
        "External image mirror skipped; preserving original URL"
      );
      ctx.warnings.push({ url: normalized, reason });
      ctx.cache.set(directSourceUrl, normalized);
      return normalized;
    } catch (err: any) {
      const reason = err?.message || "Unexpected error while downloading image";
      logger.warn(
        { context: ctx.context, sourceUrl: directSourceUrl, error: reason },
        "External image mirror threw unexpected error; preserving original URL"
      );
      ctx.warnings.push({ url: normalized, reason });
      ctx.cache.set(directSourceUrl, normalized);
      return normalized;
    } finally {
      ctx.inFlight.delete(directSourceUrl);
    }
  })();

  ctx.inFlight.set(directSourceUrl, task);
  return task;
}

/**
 * Executes async mirror work for a list of unique URLs with bounded concurrency.
 */
async function mirrorUniqueUrls(
  entries: Array<{ url: string; altText?: string }>,
  ctx: MirrorContext
): Promise<Map<string, string>> {
  const uniqueMap = new Map<string, string | undefined>();
  for (const entry of entries) {
    if (!entry.url) continue;
    const normalized = normalizeLegacyMediaUrl(entry.url.trim());
    if (isExternalMirrorableImageUrl(normalized) && !uniqueMap.has(normalized)) {
      uniqueMap.set(normalized, entry.altText);
    }
  }

  const results = new Map<string, string>();
  const uniqueList = Array.from(uniqueMap.entries());
  if (uniqueList.length === 0) return results;

  let cursor = 0;
  const workerCount = Math.min(ctx.concurrency, uniqueList.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < uniqueList.length) {
      const idx = cursor++;
      const [url, altText] = uniqueList[idx];
      const finalUrl = await mirrorExternalImageUrl(url, altText, ctx);
      results.set(url, finalUrl);
    }
  });

  await Promise.all(workers);
  return results;
}

/**
 * Mirrors all external image URLs on a product payload (images, colorImages,
 * variant imageUrl/images, thumbnail/image, sizeChart/size_chart) to Store4Riders
 * S3 + CloudFront CDN without mutating non-image fields or throwing on failures.
 *
 * Returns a new shallow-cloned object when changes are made, or the input object
 * untouched when S3 is unconfigured or no external image URLs are present.
 */
export async function mirrorProductMediaUrls<T extends Record<string, any>>(
  data: T,
  options?: MirrorMediaOptions | MirrorContext
): Promise<T> {
  if (!data || typeof data !== "object") return data;
  if (!canMirrorToS3()) return data;

  const ctx =
    options && "cache" in options && "inFlight" in options && options.cache instanceof Map && options.inFlight instanceof Map
      ? (options as MirrorContext)
      : createMirrorContext(options);

  const candidates: Array<{ url: string; altText?: string }> = [];
  const collect = (raw?: unknown, altText?: string) => {
    if (typeof raw === "string" && isExternalMirrorableImageUrl(raw)) {
      candidates.push({ url: raw, altText });
    }
  };

  const productName = typeof data.name === "string" ? data.name : undefined;

  if (Array.isArray(data.images)) {
    for (const img of data.images) {
      if (img && typeof img === "object") {
        collect(img.url, typeof img.altText === "string" ? img.altText : productName);
      }
    }
  }

  if (data.colorImages && typeof data.colorImages === "object") {
    const entries =
      data.colorImages instanceof Map
        ? Array.from(data.colorImages.entries())
        : Object.entries(data.colorImages);
    for (const [colorKey, val] of entries) {
      collect(val, productName ? `${productName} - ${colorKey}` : String(colorKey));
    }
  }

  if (Array.isArray(data.variants)) {
    for (const v of data.variants) {
      if (!v || typeof v !== "object") continue;
      collect(v.imageUrl, typeof v.altText === "string" ? v.altText : productName);
      if (Array.isArray(v.images)) {
        for (const img of v.images) {
          if (img && typeof img === "object") {
            collect(img.url, typeof img.altText === "string" ? img.altText : productName);
          }
        }
      }
    }
  }

  collect(data.thumbnail, productName);
  collect(data.image, productName);
  collect(data.sizeChart, productName ? `${productName} Size Chart` : "Size Chart");
  collect(data.size_chart, productName ? `${productName} Size Chart` : "Size Chart");

  if (candidates.length === 0) return data;

  const urlMap = await mirrorUniqueUrls(candidates, ctx);
  const resolveUrl = (raw?: unknown): string | unknown => {
    if (typeof raw !== "string") return raw;
    const normalized = normalizeLegacyMediaUrl(raw.trim());
    return urlMap.get(normalized) ?? raw;
  };

  const next: Record<string, any> = { ...data };

  if (Array.isArray(data.images)) {
    next.images = data.images.map((img: any) =>
      img && typeof img === "object" && typeof img.url === "string"
        ? { ...img, url: resolveUrl(img.url) }
        : img
    );
  }

  if (data.colorImages && typeof data.colorImages === "object") {
    const isMap = data.colorImages instanceof Map;
    const entries: Array<[string, unknown]> = isMap
      ? Array.from((data.colorImages as Map<string, unknown>).entries())
      : Object.entries(data.colorImages as Record<string, unknown>);
    const updatedEntries: Array<[string, unknown]> = entries.map(([k, v]) => [
      k,
      typeof v === "string" ? resolveUrl(v) : v,
    ]);
    next.colorImages = isMap ? new Map(updatedEntries) : Object.fromEntries(updatedEntries);
  }

  if (Array.isArray(data.variants)) {
    next.variants = data.variants.map((v: any) => {
      if (!v || typeof v !== "object") return v;
      const updatedVariant: Record<string, any> = { ...v };
      if (typeof v.imageUrl === "string") {
        updatedVariant.imageUrl = resolveUrl(v.imageUrl);
      }
      if (Array.isArray(v.images)) {
        updatedVariant.images = v.images.map((img: any) =>
          img && typeof img === "object" && typeof img.url === "string"
            ? { ...img, url: resolveUrl(img.url) }
            : img
        );
      }
      return updatedVariant;
    });
  }

  if (typeof data.thumbnail === "string") next.thumbnail = resolveUrl(data.thumbnail);
  if (typeof data.image === "string") next.image = resolveUrl(data.image);
  if (typeof data.sizeChart === "string") next.sizeChart = resolveUrl(data.sizeChart);
  if (typeof data.size_chart === "string") next.size_chart = resolveUrl(data.size_chart);

  return next as T;
}

/**
 * Mirrors external image URLs inside a MongoDB `$set` dot-notation variant patch
 * (such as `variants.$.imageUrl` and `variants.$.images`).
 */
export async function mirrorVariantUpdateSet(
  updateFields: Record<string, any>,
  options?: MirrorMediaOptions | MirrorContext
): Promise<Record<string, any>> {
  if (!updateFields || typeof updateFields !== "object") return updateFields;
  if (!canMirrorToS3()) return updateFields;

  const ctx =
    options && "cache" in options && "inFlight" in options && options.cache instanceof Map && options.inFlight instanceof Map
      ? (options as MirrorContext)
      : createMirrorContext(options);

  const hasImageUrl = typeof updateFields["variants.$.imageUrl"] === "string";
  const hasImages = Array.isArray(updateFields["variants.$.images"]);
  if (!hasImageUrl && !hasImages) return updateFields;

  const candidates: Array<{ url: string; altText?: string }> = [];
  if (hasImageUrl && isExternalMirrorableImageUrl(updateFields["variants.$.imageUrl"])) {
    candidates.push({ url: updateFields["variants.$.imageUrl"] });
  }
  if (hasImages) {
    for (const img of updateFields["variants.$.images"]) {
      if (img && typeof img === "object" && isExternalMirrorableImageUrl(img.url)) {
        candidates.push({ url: img.url, altText: img.altText });
      }
    }
  }

  if (candidates.length === 0) return updateFields;

  const urlMap = await mirrorUniqueUrls(candidates, ctx);
  const resolveUrl = (raw: string): string => urlMap.get(normalizeLegacyMediaUrl(raw.trim())) ?? raw;

  const next = { ...updateFields };
  if (hasImageUrl) {
    next["variants.$.imageUrl"] = resolveUrl(updateFields["variants.$.imageUrl"]);
  }
  if (hasImages) {
    next["variants.$.images"] = updateFields["variants.$.images"].map((img: any) =>
      img && typeof img === "object" && typeof img.url === "string"
        ? { ...img, url: resolveUrl(img.url) }
        : img
    );
  }
  return next;
}
