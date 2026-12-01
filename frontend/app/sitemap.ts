import type { MetadataRoute } from "next";
import { GUIDE_CATEGORIES, GUIDE_POSTS } from "@/modules/guides";
import { areCategorySlugsEquivalent, isLegacyNonMenuCategory } from "@/core/utils/navCategories";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://www.store4riders.com";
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

  // 2. Dynamic Categories
  const categoryRoutes: MetadataRoute.Sitemap = [];
  try {
    const catRes = await fetch(`${normalizedApi}/categories/tree?mode=nav`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    });
    if (catRes.ok) {
      const catJson = await catRes.json();
      const nodes = catJson?.data || [];

      const seenPaths = new Set<string>();
      const seenSlugs: string[] = [];
      const isTestSlug = (slug: string) =>
        /^(?:test(?:[-_]|$)|root[-_]test)|[-_]test(?:[-_]|$)/i.test(slug);

      const traverse = (items: any[], parentPath = "") => {
        for (const item of items) {
          const slug = String(item?.slug || "").trim().toLowerCase();
          const name = String(item?.name || "").trim();
          if (!slug || !name || isTestSlug(slug) || isLegacyNonMenuCategory(slug)) {
            continue;
          }

          const currentPath = parentPath ? `${parentPath}/${slug}` : `/${slug}`;
          const isDupSlug = seenSlugs.some(
            (existing) => existing === slug || areCategorySlugsEquivalent(existing, slug)
          );

          if (!seenPaths.has(currentPath) && !isDupSlug) {
            seenPaths.add(currentPath);
            seenSlugs.push(slug);
            categoryRoutes.push({
              url: `${baseUrl}${currentPath}`,
              lastModified: item.updatedAt ? new Date(item.updatedAt) : now,
              changeFrequency: "weekly",
              priority: parentPath ? 0.8 : 0.85,
            });
          }
          if (item.children && Array.isArray(item.children)) {
            traverse(item.children, currentPath);
          }
        }
      };

      traverse(nodes);
    }
  } catch (err) {
    // Fail gracefully with static routes
  }

  // 3. Dynamic Brands
  const brandRoutes: MetadataRoute.Sitemap = [];
  try {
    const brandRes = await fetch(`${normalizedApi}/brands`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    });
    if (brandRes.ok) {
      const brandJson = await brandRes.json();
      const brands = brandJson?.data || [];
      for (const b of brands) {
        if (b.slug && b.isActive !== false && b.status !== false && b.status !== "inactive") {
          brandRoutes.push({
            url: `${baseUrl}/brands/${b.slug}`,
            lastModified: b.updatedAt ? new Date(b.updatedAt) : now,
            changeFrequency: "weekly",
            priority: 0.8,
          });
        }
      }
    }
  } catch (err) {
    // Fail gracefully
  }

  // 4. Dynamic Products
  const productRoutes: MetadataRoute.Sitemap = [];
  try {
    const prodRes = await fetch(`${normalizedApi}/products?limit=2000`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    });
    if (prodRes.ok) {
      const prodJson = await prodRes.json();
      const products = prodJson?.data?.items || prodJson?.data || [];

      for (const p of products) {
        if (p.slug) {
          productRoutes.push({
            url: `${baseUrl}/${p.slug}`,
            lastModified: p.updatedAt ? new Date(p.updatedAt) : now,
            changeFrequency: "daily",
            priority: 0.7,
          });
        }
      }
    }
  } catch (err) {
    // Fail gracefully
  }

  // 5. Dynamic Guides & Blog Posts
  const guideRoutes: MetadataRoute.Sitemap = [];
  try {
    const blogPostsRes = await fetch(`${normalizedApi}/blog/posts?limit=100`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    });
    const blogCatsRes = await fetch(`${normalizedApi}/blog/categories`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    });

    if (blogCatsRes.ok) {
      const catJson = await blogCatsRes.json();
      const cats = catJson?.data || [];
      if (cats.length > 0) {
        for (const c of cats) {
          if (c.slug) {
            guideRoutes.push({
              url: `${baseUrl}/guides/category/${c.slug}`,
              lastModified: c.updatedAt ? new Date(c.updatedAt) : now,
              changeFrequency: "weekly",
              priority: 0.8,
            });
          }
        }
      }
    }

    if (blogPostsRes.ok) {
      const postJson = await blogPostsRes.json();
      const posts = postJson?.data?.items || postJson?.data || [];
      if (posts.length > 0) {
        for (const p of posts) {
          if (p.slug) {
            guideRoutes.push({
              url: `${baseUrl}/guides/post/${p.slug}`,
              lastModified: p.updatedAt ? new Date(p.updatedAt) : (p.publishedDate ? new Date(p.publishedDate) : now),
              changeFrequency: "monthly",
              priority: 0.75,
            });
          }
        }
      }
    }
  } catch (err) {
    // Fail gracefully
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
        lastModified: p.publishedDate ? new Date(p.publishedDate) : now,
        changeFrequency: "monthly" as const,
        priority: 0.75,
      }))
    );
  }

  return [...staticRoutes, ...categoryRoutes, ...brandRoutes, ...productRoutes, ...guideRoutes];
}
