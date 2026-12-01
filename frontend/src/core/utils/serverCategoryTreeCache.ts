const DEFAULT_CATEGORY_TREE_TTL_MS = 5 * 60 * 1000;

interface CategoryTreeCacheEntry {
  data: any[];
  expiresAt: number;
}

const cacheStore = new Map<string, CategoryTreeCacheEntry>();
const inFlightRequests = new Map<string, Promise<any[]>>();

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
  const normalizedBase = normalizeApiBase(apiBase);
  const now = Date.now();
  const cached = cacheStore.get(normalizedBase);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const existingRequest = inFlightRequests.get(normalizedBase);
  if (existingRequest) {
    return existingRequest;
  }

  const requestPromise = (async () => {
    try {
      const res = await fetch(`${normalizedBase}/categories/tree`, {
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return [];
      const json = await res.json();
      const tree = Array.isArray(json?.data) ? json.data : [];
      if (tree.length > 0) {
        cacheStore.set(normalizedBase, {
          data: tree,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return tree;
    } catch {
      return [];
    } finally {
      inFlightRequests.delete(normalizedBase);
    }
  })();

  inFlightRequests.set(normalizedBase, requestPromise);
  return requestPromise;
}

/**
 * Clears the in-memory SSR category tree cache (called during admin revalidation).
 */
export function clearServerCategoryTreeCache(): void {
  cacheStore.clear();
}
