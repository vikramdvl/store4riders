import type { Metadata } from "next";
import { cache, Suspense } from "react";
import { ProductsPageModule } from "@/modules/catalog/components/ProductsPageModule";
import ProductsLoading from "./loading";
import { buildCollectionSchema, buildBreadcrumbSchema, buildSocialMetadata, getRobotsMetadata } from "@/core/utils/seo-schema";
import { getCachedServerCategoryTree } from "@/core/utils/serverCategoryTreeCache";
import { findCategoryNodeInTree } from "@/core/utils/navCategories";
import { slimCatalogProductsPayload } from "@/modules/catalog/utils/catalogPayload";

export const revalidate = 300;

const rawApiBase = (
  process.env.API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:4000/api/v1"
).replace(/\/+$/, "");
const API_BASE = rawApiBase.includes("/v1")
  ? rawApiBase
  : rawApiBase.endsWith("/api")
  ? `${rawApiBase}/v1`
  : `${rawApiBase}/api/v1`;

const getProductsPageInitialData = cache(async (category?: string) => {
  try {
    const q = new URLSearchParams();
    if (category) q.append("category", category);
    q.append("page", "1");
    q.append("limit", "12");

    const res = await fetch(`${API_BASE}/products?${q.toString()}`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return undefined;
    const json = await res.json();
    const raw = json?.data;
    if (!raw) return undefined;

    const items = Array.isArray(raw.items) ? raw.items : Array.isArray(raw) ? raw : [];
    const totalCount = raw.totalCount ?? items.length;
    return {
      items,
      totalCount,
      page: raw.page ?? 1,
      limit: raw.limit ?? 12,
      totalPages: raw.totalPages ?? Math.max(1, Math.ceil(totalCount / 12)),
    };
  } catch {
    return undefined;
  }
});

interface ProductsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getSingleParam(val: string | string[] | undefined): string | undefined {
  return typeof val === "string" && val.trim() ? val.trim() : undefined;
}

function hasExtraProductsFilters(params: Record<string, string | string[] | undefined>): boolean {
  const page = getSingleParam(params.page);
  return Boolean(
    getSingleParam(params.brand) ||
      getSingleParam(params.search) ||
      getSingleParam(params.q) ||
      getSingleParam(params.sort) ||
      getSingleParam(params.minPrice) ||
      getSingleParam(params.maxPrice) ||
      getSingleParam(params.colour) ||
      getSingleParam(params.color) ||
      getSingleParam(params.size) ||
      getSingleParam(params.helmet_type) ||
      getSingleParam(params.material) ||
      getSingleParam(params.riding_style) ||
      getSingleParam(params.certification) ||
      getSingleParam(params.gender) ||
      getSingleParam(params.motorcycle_model) ||
      getSingleParam(params.inStock) ||
      getSingleParam(params.onSale) ||
      (page && page !== "1")
  );
}

export async function generateMetadata({ searchParams }: ProductsPageProps): Promise<Metadata> {
  const resolved = await searchParams;
  const category = getSingleParam(resolved.category);
  const brand = getSingleParam(resolved.brand);
  const search = getSingleParam(resolved.search) || getSingleParam(resolved.q);

  if (category) {
    try {
      const tree = await getCachedServerCategoryTree(API_BASE);
      if (tree.length > 0) {
        const catNode = findCategoryNodeInTree(tree, category, {
          includeNavbarFallback: true,
        });
        if (catNode) {
          const title = catNode.metaTitle || `${catNode.name} - Motorcycle Gear | Store4Riders`;
          const description = catNode.metaDescription || `Explore the best collection of ${catNode.name} at Store4Riders.`;
          const canonicalPath = `/${category.toLowerCase()}`;
          return {
            title,
            description,
            keywords: catNode.metaKeywords ? catNode.metaKeywords.split(',') : [],
            alternates: {
              canonical: canonicalPath,
            },
            ...buildSocialMetadata({
              title,
              description,
              url: canonicalPath,
              imageUrl: catNode.image || catNode.imageUrl,
              imageAlt: catNode.name || title,
            }),
            robots: getRobotsMetadata(),
          };
        }
      }
    } catch (e) {
      // Fallback
    }
    const formatted = category.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    const title = `${formatted} - Motorcycle Gear | Store4Riders`;
    const description = `Explore the best collection of ${formatted} at Store4Riders. High quality, certified motorcycle safety gear with fast shipping across India.`;
    const canonicalPath = `/${category.toLowerCase()}`;
    return {
      title,
      description,
      alternates: {
        canonical: canonicalPath,
      },
      ...buildSocialMetadata({ title, description, url: canonicalPath }),
      robots: getRobotsMetadata(),
    };
  }

  if (brand) {
    const formatted = brand.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    const title = `${formatted} Riding Gear & Accessories | Store4Riders`;
    const description = `Shop authentic ${formatted} helmets, jackets, boots and riding gear at Store4Riders. Official warranty and guaranteed best prices.`;
    const canonicalPath = `/brands/${brand.toLowerCase()}`;
    return {
      title,
      description,
      alternates: {
        canonical: canonicalPath,
      },
      ...buildSocialMetadata({ title, description, url: canonicalPath }),
      robots: getRobotsMetadata(),
    };
  }

  if (search) {
    const title = `Search results for "${search}" | Store4Riders`;
    const description = `Explore search results for "${search}" across our motorcycle helmets, jackets, pants, boots and riding gear catalog.`;
    return {
      title,
      description,
      ...buildSocialMetadata({ title, description, url: `/search?q=${encodeURIComponent(search)}` }),
      robots: getRobotsMetadata(false),
    };
  }

  const title = "All Products - Motorcycle Riding Gear | Store4Riders";
  const description = "Browse our extensive catalog of certified motorcycle riding helmets, jackets, boots, gloves and luggage.";
  return {
    title,
    description,
    alternates: {
      canonical: "/products",
    },
    ...buildSocialMetadata({ title, description, url: "/products" }),
    robots: getRobotsMetadata(),
  };
}

export default async function ProductsPage({ searchParams }: ProductsPageProps) {
  const resolved = await searchParams;
  const category = getSingleParam(resolved.category)?.replace(/\.html$/i, "");
  const brand = getSingleParam(resolved.brand);
  const search = getSingleParam(resolved.search) || getSingleParam(resolved.q);
  const initialProductsData = !hasExtraProductsFilters(resolved)
    ? await getProductsPageInitialData(category)
    : undefined;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://www.store4riders.com";

  let title = "Motorcycle Riding Gear & Accessories";
  let description = "Browse our extensive catalog of certified motorcycle riding helmets, jackets, boots, gloves and luggage at Store4Riders.";
  let pageUrl = `${siteUrl}/products`;

  if (category) {
    const formatted = category.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    title = `${formatted} Collection`;
    description = `Explore the best collection of ${formatted} at Store4Riders. High quality, certified motorcycle safety gear with fast shipping across India.`;
    pageUrl = `${siteUrl}/products?category=${encodeURIComponent(category)}`;
  } else if (brand) {
    const formatted = brand.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    title = `${formatted} Riding Gear & Accessories`;
    description = `Shop authentic ${formatted} helmets, jackets, boots and riding gear at Store4Riders.`;
    pageUrl = `${siteUrl}/products?brand=${encodeURIComponent(brand)}`;
  } else if (search) {
    title = `Search Results for "${search}"`;
    description = `Explore search results for "${search}" across our motorcycle gear catalog.`;
    pageUrl = `${siteUrl}/products?search=${encodeURIComponent(search)}`;
  }

  const collectionSchema = buildCollectionSchema({
    title,
    description,
    url: pageUrl,
    siteUrl,
  });

  const breadcrumbSchema = buildBreadcrumbSchema(
    [
      { name: "Home", url: "/" },
      { name: category ? title : "Products", url: pageUrl },
    ],
    siteUrl
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <Suspense fallback={<ProductsLoading />}>
        <ProductsPageModule initialProductsData={slimCatalogProductsPayload(initialProductsData)} />
      </Suspense>
    </>
  );
}
