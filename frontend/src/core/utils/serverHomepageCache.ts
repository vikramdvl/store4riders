const DEFAULT_HOMEPAGE_CACHE_TTL_MS = 5 * 60 * 1000;

export interface HomepageServerPayload {
  backendProducts: any[];
  browseGearProducts: any[];
  touringGearProducts?: any[];
  storeSettings: any;
  homepageConfig: any;
  storeReviews: any[];
}

interface HomepageCacheEntry {
  data: HomepageServerPayload;
  expiresAt: number;
}

interface HomepageCacheState {
  cachedEntry: HomepageCacheEntry | null;
  inFlightPromise: Promise<HomepageServerPayload> | null;
  generation: number;
}

const GLOBAL_HOMEPAGE_CACHE_KEY = Symbol.for("store4riders.serverHomepageCache");

function getHomepageCacheState(): HomepageCacheState {
  const g = globalThis as Record<symbol, HomepageCacheState | undefined>;
  if (!g[GLOBAL_HOMEPAGE_CACHE_KEY]) {
    g[GLOBAL_HOMEPAGE_CACHE_KEY] = {
      cachedEntry: null,
      inFlightPromise: null,
      generation: 0,
    };
  }
  return g[GLOBAL_HOMEPAGE_CACHE_KEY];
}

/**
 * Serves homepage SSR data from a short-lived Node in-memory cache so live
 * `force-dynamic` requests respond in milliseconds without ever caching empty
 * build-time fallback responses.
 */
export async function getCachedHomepageServerData(
  fetcher: () => Promise<HomepageServerPayload>,
  ttlMs: number = DEFAULT_HOMEPAGE_CACHE_TTL_MS
): Promise<HomepageServerPayload> {
  const state = getHomepageCacheState();
  const now = Date.now();
  if (state.cachedEntry && state.cachedEntry.expiresAt > now) {
    return state.cachedEntry.data;
  }

  if (state.inFlightPromise) {
    return state.inFlightPromise;
  }

  const requestGeneration = state.generation;
  let settled = false;
  let promise: Promise<HomepageServerPayload> | null = null;
  promise = (async () => {
    try {
      const data = await fetcher();
      const hasProducts = Array.isArray(data.backendProducts) && data.backendProducts.length > 0;
      const hasConfig = Boolean(data.homepageConfig);
      if (hasProducts && hasConfig && state.generation === requestGeneration) {
        state.cachedEntry = {
          data,
          expiresAt: Date.now() + ttlMs,
        };
      }
      return data;
    } finally {
      settled = true;
      if (promise && state.inFlightPromise === promise) {
        state.inFlightPromise = null;
      }
    }
  })();

  if (!settled) {
    state.inFlightPromise = promise;
  }
  return promise;
}

/**
 * Clears the in-memory homepage SSR cache (called during admin revalidation).
 */
export function clearServerHomepageCache(): void {
  const state = getHomepageCacheState();
  state.generation += 1;
  state.cachedEntry = null;
  state.inFlightPromise = null;
}
