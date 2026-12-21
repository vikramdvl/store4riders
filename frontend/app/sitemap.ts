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

const safeDate = (value: unknown, fallback: Date): Date => {
  if (!value) return fallback;
  const parsed = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
};

async function fetchJson(url: string, timeoutMs = 8000): Promise<any | null> {
  try {
    const res = await fetch(url, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const rawBaseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://www.store4riders.com";
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
  const normalizedApi = apiBase.includes("/v1")
    ? apiBase
    : apiBase.endsWith("/api")
    ? `${apiBase}/v1`
    : `${apiBase}/api/v1`;

  const now = new Date();

  // 1. Core static routes
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      url: `${baseUrl}/products`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/sale`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/brands`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${baseUrl}/shipping-policies-store4riders`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/store4riders-store-policies`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/returns-replacements-store4riders`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/privacy-policy-cookie-restriction-mode`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/store4riders-conditions-of-use-and-sale`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/legal-stuff`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/about-us-store4riders`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${baseUrl}/contact-store4riders`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${baseUrl}/warranty`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/guides`,
      lastModified: now,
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

  // Graceful fallback if frontend is deployed before backend sitemap endpoints are live
  const prodJson = prodSitemapJson ?? (await fetchJson(`${normalizedApi}/products?limit=100`));
  const blogPostsJson = blogSitemapJson ?? (await fetchJson(`${normalizedApi}/blog/posts?limit=100`));

  // 2. Dynamic Categories
  const categoryRoutes: MetadataRoute.Sitemap = [];
  const nodes = catJson?.data || [];
  if (Array.isArray(nodes) && nodes.length > 0) {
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
          categoryRoutes.push({
            url: `${baseUrl}${currentPath}`,
            lastModified: safeDate(item.updatedAt, now),
            changeFrequency: "weekly",
            priority: parentPath ? 0.8 : 0.85,
          });
        }
        if (item.children && Array.isArray(item.children)) {
          traverse(item.children, slug ? currentPath : parentPath);
        }
      }
    };

    traverse(nodes);
  }

  // 3. Dynamic Brands
  const brandRoutes: MetadataRoute.Sitemap = [];
  const brands = brandJson?.data || [];
  if (Array.isArray(brands)) {
    for (const b of brands) {
      if (b.slug && b.isActive !== false && b.status !== false && b.status !== "inactive") {
        brandRoutes.push({
          url: `${baseUrl}/brands/${b.slug}`,
          lastModified: safeDate(b.updatedAt, now),
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }
  }

  // 4. Dynamic Products
  const productRoutes: MetadataRoute.Sitemap = [];
  const products = prodJson?.data?.items || prodJson?.data || [];
  if (Array.isArray(products)) {
    for (const p of products) {
      const slug = String(p?.slug || "").trim();
      const status = typeof p?.status === "string" ? p.status.trim().toLowerCase() : "";
      if (slug && !isTestSlug(slug) && status !== "draft" && status !== "archived") {
        productRoutes.push({
          url: `${baseUrl}/${slug}`,
          lastModified: safeDate(p.updatedAt, now),
          changeFrequency: "daily",
          priority: 0.7,
        });
      }
    }
  }

  // 5. Dynamic Guides & Blog Posts
  const guideRoutes: MetadataRoute.Sitemap = [];
  const cats = blogCatsJson?.data || [];
  if (Array.isArray(cats) && cats.length > 0) {
    for (const c of cats) {
      if (c.slug) {
        guideRoutes.push({
          url: `${baseUrl}/guides/category/${c.slug}`,
          lastModified: safeDate(c.updatedAt, now),
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }
  }

  const posts = blogPostsJson?.data?.items || blogPostsJson?.data || [];
  if (Array.isArray(posts) && posts.length > 0) {
    for (const p of posts) {
      if (p.slug) {
        guideRoutes.push({
          url: `${baseUrl}/guides/post/${p.slug}`,
          lastModified: safeDate(p.updatedAt || p.publishedAt || p.publishedDate, now),
          changeFrequency: "monthly",
          priority: 0.75,
        });
      }
    }
  }

  // Fallback to static guide lists if dynamic guide routes are empty
  if (guideRoutes.length === 0) {
    guideRoutes.push(
      ...GUIDE_CATEGORIES.map((c) => ({
        url: `${baseUrl}/guides/category/${c.slug}`,
        lastModified: now,
        changeFrequency: "weekly" as const,
        priority: 0.8,
      })),
      ...GUIDE_POSTS.map((p) => ({
        url: `${baseUrl}/guides/post/${p.slug}`,
        lastModified: safeDate(p.publishedDate, now),
        changeFrequency: "monthly" as const,
        priority: 0.75,
      }))
    );
  }

  // Deduplicate URLs across all sections
  const seenUrls = new Set<string>();
  const combined = [
    ...staticRoutes,
    ...categoryRoutes,
    ...brandRoutes,
    ...productRoutes,
    ...guideRoutes,
  ];
  return combined.filter((entry) => {
    if (seenUrls.has(entry.url)) return false;
    seenUrls.add(entry.url);
    return true;
  });
}
