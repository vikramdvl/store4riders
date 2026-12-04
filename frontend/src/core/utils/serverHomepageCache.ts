const DEFAULT_HOMEPAGE_CACHE_TTL_MS = 5 * 60 * 1000;

export interface HomepageServerPayload {
  backendProducts: any[];
  browseGearProducts: any[];
  storeSettings: any;
  homepageConfig: any;
  storeReviews: any[];
}

interface HomepageCacheEntry {
  data: HomepageServerPayload;
  expiresAt: number;
}

let cachedEntry: HomepageCacheEntry | null = null;
let inFlightPromise: Promise<HomepageServerPayload> | null = null;

/**
 * Serves homepage SSR data from a short-lived Node in-memory cache so live
 * `force-dynamic` requests respond in milliseconds without ever caching empty
 * build-time fallback responses.
 */
export async function getCachedHomepageServerData(
  fetcher: () => Promise<HomepageServerPayload>,
  ttlMs: number = DEFAULT_HOMEPAGE_CACHE_TTL_MS
): Promise<HomepageServerPayload> {
  const now = Date.now();
  if (cachedEntry && cachedEntry.expiresAt > now) {
    return cachedEntry.data;
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const data = await fetcher();
      const hasProducts = Array.isArray(data.backendProducts) && data.backendProducts.length > 0;
      const hasConfig = Boolean(data.homepageConfig);
      if (hasProducts && hasConfig) {
        cachedEntry = {
          data,
          expiresAt: Date.now() + ttlMs,
        };
      }
      return data;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

/**
 * Clears the in-memory homepage SSR cache (called during admin revalidation).
 */
export function clearServerHomepageCache(): void {
  cachedEntry = null;
}
