import { useAuthStore } from "@/stores/useAuthStore";
import {
  CANONICAL_CATEGORY_PATHS,
  areCategorySlugsEquivalent,
  collectTreePathsForCategory,
} from "./navCategories";

const MAX_REVALIDATE_PATHS = 30;

function resolveCategoryPathsBySlugs(slugs: Array<string | undefined | null>): string[] {
  const cleanSlugs = Array.from(
    new Set(
      slugs
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .map((s) => s.trim().toLowerCase().replace(/^\/+|\/+$/g, ""))
    )
  );
  if (cleanSlugs.length === 0) return [];

  const slugSet = new Set(cleanSlugs);
  const paths: string[] = [];

  for (const slug of cleanSlugs) {
    paths.push(`/${slug}`);
  }

  for (const canonicalPath of CANONICAL_CATEGORY_PATHS) {
    const lastSeg = canonicalPath.split("/").pop() || "";
    if (
      slugSet.has(canonicalPath) ||
      slugSet.has(lastSeg) ||
      cleanSlugs.some((slug) => areCategorySlugsEquivalent(slug, lastSeg))
    ) {
      paths.push(`/${canonicalPath}`);
    }
  }

  return paths;
}

/**
 * Collects exact storefront paths impacted by creating/updating/deleting a product:
 * PDP, listing pages, and all matching parent/subcategory URLs + brand page.
 */
export function collectProductStorefrontPaths(product?: {
  slug?: string;
  categorySlug?: string;
  categorySlugs?: string[];
  hiddenCategorySlugs?: string[];
  brand?: string;
  brandSlug?: string;
} | null): string[] {
  const paths: string[] = ["/", "/products", "/sale", "/sitemap.xml"];
  if (!product) return paths;

  if (product.slug) {
    paths.push(`/${product.slug.replace(/^\/+/, "")}`);
  }

  const catSlugs = [
    ...(Array.isArray(product.categorySlugs) ? product.categorySlugs : []),
    ...(Array.isArray(product.hiddenCategorySlugs) ? product.hiddenCategorySlugs : []),
    product.categorySlug,
  ];
  paths.push(...resolveCategoryPathsBySlugs(catSlugs));

  const rawBrand = product.brandSlug || product.brand;
  if (rawBrand && typeof rawBrand === "string") {
    const brandSlug = rawBrand
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (brandSlug) {
      paths.push(`/brands/${brandSlug}`);
    }
  }

  return paths;
}

/**
 * Collects exact storefront paths impacted by creating/updating/deleting a category,
 * including nested parent/child routes, aliases, and any previous slug before rename.
 */
export function collectCategoryStorefrontPaths(
  category?: { _id?: any; id?: any; slug?: string } | null,
  options?: { tree?: any[]; previousSlug?: string | null }
): string[] {
  const paths: string[] = ["/", "/products", "/sitemap.xml"];
  if (!category && !options?.previousSlug) return paths;

  paths.push(...resolveCategoryPathsBySlugs([category?.slug, options?.previousSlug]));
  if (Array.isArray(options?.tree) && options.tree.length > 0 && category) {
    paths.push(
      ...collectTreePathsForCategory(options.tree, {
        ...category,
        previousSlug: options?.previousSlug,
      })
    );
  }
  return Array.from(new Set(paths));
}

/**
 * Triggers non-blocking Next.js on-demand ISR revalidation ONLY for the specified
 * storefront paths after an Admin save/delete. Never blocks UI and never purges
 * unrelated pages across the website.
 */
export function revalidateStorefrontPaths(paths: Array<string | undefined | null>): void {
  if (typeof window === "undefined") return;

  const cleanPaths = Array.from(
    new Set(
      paths
        .filter((p): p is string => typeof p === "string")
        .map((p) => p.trim())
        .filter((p) => p.startsWith("/") && !p.startsWith("//"))
    )
  );

  if (cleanPaths.length === 0) return;

  const rawApiBase = (
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1"
  ).replace(/\/+$/, "");
  const apiBase = rawApiBase.includes("/v1")
    ? rawApiBase
    : rawApiBase.endsWith("/api")
    ? `${rawApiBase}/v1`
    : `${rawApiBase}/api/v1`;

  const postRevalidateChunk = async (
    chunk: string[],
    accessToken?: string | null
  ): Promise<Response> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-auth-scope": "admin",
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    return fetch("/revalidate-storefront", {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({ paths: chunk }),
    });
  };

  void (async () => {
    let activeToken = useAuthStore.getState().token;
    let refreshedOnce = false;

    for (let i = 0; i < cleanPaths.length; i += MAX_REVALIDATE_PATHS) {
      const chunk = cleanPaths.slice(i, i + MAX_REVALIDATE_PATHS);
      try {
        let res = await postRevalidateChunk(chunk, activeToken);
        if (res.status === 401 && !refreshedOnce) {
          refreshedOnce = true;
          const refreshRes = await fetch(`${apiBase}/auth/refresh`, {
            method: "POST",
            credentials: "include",
            headers: { "x-auth-scope": "admin" },
          });
          if (refreshRes.ok) {
            const refreshJson = await refreshRes.json().catch(() => null);
            const newToken =
              refreshJson?.data?.accessToken || useAuthStore.getState().token;
            if (newToken) {
              activeToken = newToken;
              useAuthStore.getState().setToken(newToken);
            }
            res = await postRevalidateChunk(chunk, activeToken);
          }
        }
      } catch {
        // Non-blocking: backend server-side revalidation or short ISR TTL serves as backup
      }
    }
  })();
}
