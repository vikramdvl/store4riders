import type { MetadataRoute } from "next";
import { GUIDE_CATEGORIES, GUIDE_POSTS } from "@/modules/guides";
import {
  LEGACY_BREADCRUMB_ROLLUP_MAP,
  areCategorySlugsEquivalent,
  isLegacyNonMenuCategory,
} from "@/core/utils/navCategories";
import { LEGACY_DISCONTINUED_SLUG_REDIRECTS } from "@/core/utils/urlRedirects";

const isTestSlug = (slug: string) =>
  /^(?:test(?:[-_]|$)|root[-_]test)|[-_]test(?:[-_]|$)/i.test(slug);

const safeOptionalDate = (value: unknown): Date | undefined => {
  if (!value) return undefined;
  const parsed = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

const TRANSIENT_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504]);
const FETCH_TIMEOUT_MS = 8000;
const FETCH_RETRY_DELAY_MS = 300;
const PAGINATED_LIMIT = 100;
const PAGINATED_CONCURRENCY = 4;
const MAX_PRODUCT_FALLBACK_PAGES = 50;
const MAX_BLOG_FALLBACK_PAGES = 20;

interface SitemapSnapshot {
  categories?: MetadataRoute.Sitemap;
  brands?: MetadataRoute.Sitemap;
  products?: MetadataRoute.Sitemap;
  guideCategories?: MetadataRoute.Sitemap;
  guidePosts?: MetadataRoute.Sitemap;
}

const GLOBAL_SITEMAP_SNAPSHOT_KEY = Symbol.for("store4riders.sitemapSnapshot");

function getSnapshotStore(): Map<string, SitemapSnapshot> {
  const g = globalThis as Record<symbol, Map<string, SitemapSnapshot> | undefined>;
  if (!g[GLOBAL_SITEMAP_SNAPSHOT_KEY]) {
    g[GLOBAL_SITEMAP_SNAPSHOT_KEY] = new Map<string, SitemapSnapshot>();
  }
  return g[GLOBAL_SITEMAP_SNAPSHOT_KEY];
}

function getSnapshot(key: string): SitemapSnapshot {
  return getSnapshotStore().get(key) ?? {};
}

function updateSnapshot(key: string, patch: Partial<SitemapSnapshot>): void {
  const store = getSnapshotStore();
  store.set(key, { ...(store.get(key) ?? {}), ...patch });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isValidApiResponse(json: any): boolean {
  return json !== null && typeof json === "object" && json.success !== false;
}

async function fetchJson(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
  maxAttempts = 2
): Promise<any | null> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        next: { revalidate: 3600, tags: ["sitemap"] },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        if (attempt < maxAttempts && TRANSIENT_STATUS_CODES.has(res.status)) {
          await sleep(FETCH_RETRY_DELAY_MS);
          continue;
        }
        return null;
      }
      const json = await res.json();
      return isValidApiResponse(json) ? json : null;
    } catch {
      if (attempt < maxAttempts) {
        await sleep(FETCH_RETRY_DELAY_MS);
        continue;
      }
      return null;
    }
  }
  return null;
}

/**
 * Paginates a standard ApiResponse.paginated endpoint so fallback never truncates
 * the sitemap to 100 items. Returns null if any page fails so callers keep the
 * last-known-good snapshot rather than caching a partial sitemap.
 */
async function fetchAllPaginatedItems(
  baseEndpoint: string,
  maxPages: number
): Promise<any[] | null> {
  const separator = baseEndpoint.includes("?") ? "&" : "?";
  const firstPage = await fetchJson(
    `${baseEndpoint}${separator}limit=${PAGINATED_LIMIT}&page=1`
  );
  const firstItems = firstPage?.data?.items;
  if (!Array.isArray(firstItems)) return null;

  const rawTotalPages = Number(firstPage?.data?.totalPages);
  const rawTotalCount = Number(firstPage?.data?.totalCount);
  const computedPages = Number.isFinite(rawTotalPages) && rawTotalPages > 0
    ? rawTotalPages
    : Number.isFinite(rawTotalCount) && rawTotalCount > 0
    ? Math.ceil(rawTotalCount / PAGINATED_LIMIT)
    : 1;
  const totalPages = Math.min(Math.max(1, computedPages), maxPages);

  if (totalPages === 1) return firstItems;

  const allItems: any[] = [...firstItems];
  for (let start = 2; start <= totalPages; start += PAGINATED_CONCURRENCY) {
    const end = Math.min(totalPages, start + PAGINATED_CONCURRENCY - 1);
    const pageNumbers: number[] = [];
    for (let page = start; page <= end; page++) {
      pageNumbers.push(page);
    }
    const batch = await Promise.all(
      pageNumbers.map((page) =>
        fetchJson(`${baseEndpoint}${separator}limit=${PAGINATED_LIMIT}&page=${page}`)
      )
    );
    for (const pageJson of batch) {
      const items = pageJson?.data?.items;
      if (!Array.isArray(items)) return null;
      allItems.push(...items);
    }
  }

  return allItems;
}

function extractItemsArray(json: any): any[] | null {
  if (!json) return null;
  if (Array.isArray(json?.data?.items)) return json.data.items;
  if (Array.isArray(json?.data)) return json.data;
  return null;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const rawBaseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://www.store4riders.com";
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  const apiBase =
    process.env.API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:4000/api/v1";
  const normalizedApi = apiBase.includes("/v1")
    ? apiBase
    : apiBase.endsWith("/api")
    ? `${apiBase}/v1`
    : `${apiBase}/api/v1`;
  const snapshotKey = `${baseUrl}|${normalizedApi}`;
  const lastGood = getSnapshot(snapshotKey);

  // 1. Core static routes (omit lastModified so crawlers never see fake "modified now" dates)
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}`,
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      url: `${baseUrl}/products`,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/sale`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/brands`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${baseUrl}/shipping-policies-store4riders`,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/store4riders-store-policies`,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/returns-replacements-store4riders`,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/privacy-policy-cookie-restriction-mode`,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/store4riders-conditions-of-use-and-sale`,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/legal-stuff`,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/about-us-store4riders`,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${baseUrl}/contact-store4riders`,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${baseUrl}/warranty`,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/guides`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
  ];

  const [catJson, brandJson, prodSitemapJson, blogSitemapJson, blogCatsJson] = await Promise.all([
    fetchJson(`${normalizedApi}/categories/tree?mode=nav`),
    fetchJson(`${normalizedApi}/brands`),
    fetchJson(`${normalizedApi}/products/sitemap`),
    fetchJson(`${normalizedApi}/blog/sitemap`),
    fetchJson(`${normalizedApi}/blog/categories`),
  ]);

  // Paginated fallback if lightweight sitemap endpoints fail or are unavailable
  const rawProducts =
    extractItemsArray(prodSitemapJson) ??
    (await fetchAllPaginatedItems(`${normalizedApi}/products`, MAX_PRODUCT_FALLBACK_PAGES));
  const rawBlogPosts =
    extractItemsArray(blogSitemapJson) ??
    (await fetchAllPaginatedItems(
      `${normalizedApi}/blog/posts?status=published`,
      MAX_BLOG_FALLBACK_PAGES
    ));
  const rawCategories = Array.isArray(catJson?.data) ? catJson.data : null;
  const rawBrands = Array.isArray(brandJson?.data) ? brandJson.data : null;
  const rawBlogCats = Array.isArray(blogCatsJson?.data) ? blogCatsJson.data : null;

  const snapshotPatch: Partial<SitemapSnapshot> = {};

  // 2. Dynamic Categories
  let categoryRoutes: MetadataRoute.Sitemap = [];
  if (rawCategories !== null) {
    const seenPaths = new Set<string>();
    const seenSlugs: string[] = [];

    const traverse = (items: any[], parentPath = "") => {
      for (const item of items) {
        if (!item || item.isDeleted) continue;
        const slug = String(item?.slug || "").trim().toLowerCase();
        const name = String(item?.name || "").trim();
        const currentPath = parentPath ? `${parentPath}/${slug}` : `/${slug}`;
        const isRollupSeoSubcategory = Boolean(LEGACY_BREADCRUMB_ROLLUP_MAP[slug]);
        const isDiscontinued =
          Boolean(LEGACY_DISCONTINUED_SLUG_REDIRECTS[currentPath]) ||
          Boolean(LEGACY_DISCONTINUED_SLUG_REDIRECTS[`/${slug}`]);
        const isDupSlug = seenSlugs.some(
          (existing) => existing === slug || areCategorySlugsEquivalent(existing, slug)
        );

        if (
          slug &&
          name &&
          !isTestSlug(slug) &&
          (!isLegacyNonMenuCategory(slug) || isRollupSeoSubcategory) &&
          !isDiscontinued &&
          !seenPaths.has(currentPath) &&
          !isDupSlug
        ) {
          seenPaths.add(currentPath);
          seenSlugs.push(slug);
          const lastModified = safeOptionalDate(item.updatedAt);
          categoryRoutes.push({
            url: `${baseUrl}${currentPath}`,
            ...(lastModified ? { lastModified } : {}),
            changeFrequency: "weekly",
            priority: parentPath ? 0.8 : 0.85,
          });
        }
        if (item.children && Array.isArray(item.children)) {
          traverse(item.children, slug ? currentPath : parentPath);
        }
      }
    };

    traverse(rawCategories);
    snapshotPatch.categories = categoryRoutes;
  } else if (lastGood.categories) {
    categoryRoutes = lastGood.categories;
  }

  // 3. Dynamic Brands
  let brandRoutes: MetadataRoute.Sitemap = [];
  if (rawBrands !== null) {
    for (const b of rawBrands) {
      if (b.slug && b.isActive !== false && b.status !== false && b.status !== "inactive") {
        const lastModified = safeOptionalDate(b.updatedAt);
        brandRoutes.push({
          url: `${baseUrl}/brands/${b.slug}`,
          ...(lastModified ? { lastModified } : {}),
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }
    snapshotPatch.brands = brandRoutes;
  } else if (lastGood.brands) {
    brandRoutes = lastGood.brands;
  }

  // 4. Dynamic Products
  let productRoutes: MetadataRoute.Sitemap = [];
  if (rawProducts !== null) {
    for (const p of rawProducts) {
      const slug = String(p?.slug || "").trim();
      const status = typeof p?.status === "string" ? p.status.trim().toLowerCase() : "";
      if (slug && !isTestSlug(slug) && status !== "draft" && status !== "archived") {
        const lastModified = safeOptionalDate(p.updatedAt);
        productRoutes.push({
          url: `${baseUrl}/${slug}`,
          ...(lastModified ? { lastModified } : {}),
          changeFrequency: "daily",
          priority: 0.7,
        });
      }
    }
    snapshotPatch.products = productRoutes;
  } else if (lastGood.products) {
    productRoutes = lastGood.products;
  }

  // 5. Dynamic Guide Categories (independent fallback so a partial outage never drops posts/categories)
  let guideCategoryRoutes: MetadataRoute.Sitemap = [];
  if (rawBlogCats !== null) {
    for (const c of rawBlogCats) {
      if (c.slug) {
        const lastModified = safeOptionalDate(c.updatedAt);
        guideCategoryRoutes.push({
          url: `${baseUrl}/guides/category/${c.slug}`,
          ...(lastModified ? { lastModified } : {}),
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }
    snapshotPatch.guideCategories = guideCategoryRoutes;
  } else if (lastGood.guideCategories) {
    guideCategoryRoutes = lastGood.guideCategories;
  } else {
    guideCategoryRoutes = GUIDE_CATEGORIES.map((c) => ({
      url: `${baseUrl}/guides/category/${c.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    }));
  }

  // 6. Dynamic Guide / Blog Posts (independent fallback)
  let guidePostRoutes: MetadataRoute.Sitemap = [];
  if (rawBlogPosts !== null) {
    for (const p of rawBlogPosts) {
      if (p.slug) {
        const lastModified = safeOptionalDate(p.updatedAt || p.publishedAt || p.publishedDate);
        guidePostRoutes.push({
          url: `${baseUrl}/guides/post/${p.slug}`,
          ...(lastModified ? { lastModified } : {}),
          changeFrequency: "monthly",
          priority: 0.75,
        });
      }
    }
    snapshotPatch.guidePosts = guidePostRoutes;
  } else if (lastGood.guidePosts) {
    guidePostRoutes = lastGood.guidePosts;
  } else {
    guidePostRoutes = GUIDE_POSTS.map((p) => {
      const lastModified = safeOptionalDate(p.publishedDate);
      return {
        url: `${baseUrl}/guides/post/${p.slug}`,
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: "monthly" as const,
        priority: 0.75,
      };
    });
  }

  if (Object.keys(snapshotPatch).length > 0) {
    updateSnapshot(snapshotKey, snapshotPatch);
  }

  // Deduplicate URLs across all sections
  const seenUrls = new Set<string>();
  const combined = [
    ...staticRoutes,
    ...categoryRoutes,
    ...brandRoutes,
    ...productRoutes,
    ...guideCategoryRoutes,
    ...guidePostRoutes,
  ];
  return combined.filter((entry) => {
    if (seenUrls.has(entry.url)) return false;
    seenUrls.add(entry.url);
    return true;
  });
}
