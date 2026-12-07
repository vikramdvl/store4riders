const DEFAULT_CATEGORY_TREE_TTL_MS = 5 * 60 * 1000;

interface CategoryTreeCacheEntry {
  data: any[];
  expiresAt: number;
}

interface CategoryTreeCacheState {
  cacheStore: Map<string, CategoryTreeCacheEntry>;
  inFlightRequests: Map<string, Promise<any[]>>;
  generation: number;
}

const GLOBAL_CATEGORY_TREE_KEY = Symbol.for("store4riders.serverCategoryTreeCache");

function getCategoryTreeCacheState(): CategoryTreeCacheState {
  const g = globalThis as Record<symbol, CategoryTreeCacheState | undefined>;
  if (!g[GLOBAL_CATEGORY_TREE_KEY]) {
    g[GLOBAL_CATEGORY_TREE_KEY] = {
      cacheStore: new Map<string, CategoryTreeCacheEntry>(),
      inFlightRequests: new Map<string, Promise<any[]>>(),
      generation: 0,
    };
  }
  return g[GLOBAL_CATEGORY_TREE_KEY];
}

/**
 * Normalizes an API base URL to a `/v1` root URL.
 */
function normalizeApiBase(apiBase: string): string {
  const trimmed = apiBase.replace(/\/+$/, "");
  if (trimmed.includes("/v1")) return trimmed;
  if (trimmed.endsWith("/api")) return `${trimmed}/v1`;
  return `${trimmed}/api/v1`;
}

/**
 * Fetches and caches the full `/categories/tree` payload in Node memory so
 * payloads larger than Next.js's 2 MB Data Cache limit are cached cleanly
 * without losing category descriptions, FAQs, specs, or size charts.
 */
export async function getCachedServerCategoryTree(
  apiBase: string,
  ttlMs: number = DEFAULT_CATEGORY_TREE_TTL_MS
): Promise<any[]> {
  const state = getCategoryTreeCacheState();
  const normalizedBase = normalizeApiBase(apiBase);
  const now = Date.now();
  const cached = state.cacheStore.get(normalizedBase);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const existingRequest = state.inFlightRequests.get(normalizedBase);
  if (existingRequest) {
    return existingRequest;
  }

  const requestGen = state.generation;
  let settled = false;
  let requestPromise: Promise<any[]> | null = null;
  requestPromise = (async () => {
    try {
      const res = await fetch(`${normalizedBase}/categories/tree`, {
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return [];
      const json = await res.json();
      const tree = Array.isArray(json?.data) ? json.data : [];
      if (tree.length > 0 && state.generation === requestGen) {
        state.cacheStore.set(normalizedBase, {
          data: tree,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return tree;
    } catch {
      return [];
    } finally {
      settled = true;
      if (requestPromise && state.inFlightRequests.get(normalizedBase) === requestPromise) {
        state.inFlightRequests.delete(normalizedBase);
      }
    }
  })();

  if (!settled) {
    state.inFlightRequests.set(normalizedBase, requestPromise);
  }
  return requestPromise;
}

/**
 * Clears the in-memory SSR category tree cache (called during admin revalidation).
 */
export function clearServerCategoryTreeCache(): void {
  const state = getCategoryTreeCacheState();
  state.generation += 1;
  state.cacheStore.clear();
  state.inFlightRequests.clear();
}
