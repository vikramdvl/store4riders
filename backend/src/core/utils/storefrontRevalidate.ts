/**
 * @file storefrontRevalidate.ts
 * @description Non-blocking server-to-server helper to trigger Next.js on-demand ISR
 * revalidation on the storefront whenever catalog, category, or homepage data changes.
 */
import { ENV } from "@/core/config/env";
import { logger } from "@/core/utils/logger";

const MAX_PATHS_PER_CALL = 30;

function resolveStorefrontOrigins(): string[] {
  const raw = [
    process.env.STOREFRONT_URL,
    ENV.FRONTEND_URL,
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(",");

  const origins = raw
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => /^https?:\/\//i.test(origin))
    .filter((origin) => !/^https?:\/\/admin\./i.test(origin));

  return Array.from(new Set(origins));
}

function sanitizeRevalidatePaths(paths: Array<string | undefined | null>): string[] {
  return Array.from(
    new Set(
      paths
        .filter((p): p is string => typeof p === "string")
        .map((p) => p.trim())
        .filter((p) => p.startsWith("/") && !p.startsWith("//") && !p.includes("..") && p.length <= 300)
    )
  );
}

/**
 * Collects storefront paths impacted by a product mutation.
 */
export function collectProductRevalidatePaths(product?: {
  slug?: string;
  categorySlugs?: string[];
  hiddenCategorySlugs?: string[];
  brand?: string;
} | null): string[] {
  const paths: string[] = ["/", "/products", "/sale", "/sitemap.xml"];
  if (!product) return paths;

  if (product.slug) {
    paths.push(`/${String(product.slug).replace(/^\/+/, "")}`);
  }

  const catSlugs = [
    ...(Array.isArray(product.categorySlugs) ? product.categorySlugs : []),
    ...(Array.isArray(product.hiddenCategorySlugs) ? product.hiddenCategorySlugs : []),
  ];
  for (const slug of catSlugs) {
    if (typeof slug === "string" && slug.trim()) {
      paths.push(`/${slug.trim().replace(/^\/+|\/+$/g, "")}`);
    }
  }

  if (typeof product.brand === "string" && product.brand.trim()) {
    const brandSlug = product.brand
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (brandSlug) {
      paths.push(`/brands/${brandSlug}`);
    }
  }

  return sanitizeRevalidatePaths(paths);
}

/**
 * Collects storefront paths impacted by a blog post or blog category mutation.
 */
export function collectBlogRevalidatePaths(input?: {
  slug?: string;
  categorySlug?: string;
} | null): string[] {
  const paths: string[] = ["/guides", "/sitemap.xml"];
  if (!input) return paths;

  if (input.slug) {
    const cleanSlug = String(input.slug).trim().replace(/^\/+|\/+$/g, "");
    if (cleanSlug) {
      paths.push(`/guides/post/${cleanSlug}`);
      paths.push(`/guides/${cleanSlug}`);
    }
  }

  if (input.categorySlug) {
    const cleanCat = String(input.categorySlug).trim().replace(/^\/+|\/+$/g, "");
    if (cleanCat) {
      paths.push(`/guides/category/${cleanCat}`);
      paths.push(`/guides/${cleanCat}`);
    }
  }

  return sanitizeRevalidatePaths(paths);
}

/**
 * Triggers Next.js on-demand ISR revalidation on configured storefront origins.
 * Fails silently with debug/warn logging so admin mutations are never blocked.
 */
export function triggerStorefrontRevalidation(paths: Array<string | undefined | null>): void {
  const secret = (ENV.REVALIDATION_SECRET || "").trim();
  if (!secret) {
    return;
  }

  const cleanPaths = sanitizeRevalidatePaths(paths);
  if (cleanPaths.length === 0) return;

  const origins = resolveStorefrontOrigins();
  if (origins.length === 0) return;

  for (const origin of origins) {
    for (let i = 0; i < cleanPaths.length; i += MAX_PATHS_PER_CALL) {
      const chunk = cleanPaths.slice(i, i + MAX_PATHS_PER_CALL);
      void fetch(`${origin}/revalidate-storefront`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-revalidate-secret": secret,
        },
        body: JSON.stringify({ paths: chunk }),
        signal: AbortSignal.timeout(4000),
      })
        .then(async (res) => {
          if (!res.ok) {
            logger.warn(
              { origin, status: res.status, pathCount: chunk.length },
              `Storefront revalidation returned HTTP ${res.status}`
            );
          }
        })
        .catch((err) => {
          logger.warn(
            { origin, error: err?.message || "unknown" },
            "Storefront revalidation request failed"
          );
        });
    }
  }
}
