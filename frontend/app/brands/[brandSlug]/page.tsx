import type { Metadata } from "next";
import { cache, Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { redirectIfMatchedOrNotFound } from "@/core/utils/urlRedirects";
import { ProductsPageModule } from "@/modules/catalog/components/ProductsPageModule";
import ProductsLoading from "../../products/loading";
import { slimCategoryNodeForClient, slimCatalogProductsPayload } from "@/modules/catalog/utils/catalogPayload";
import {
  buildBreadcrumbSchema,
  buildCollectionSchema,
  buildFAQSchema,
  getRobotsMetadata,
  getSiteUrl,
} from "@/core/utils/seo-schema";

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

function normalizeBrandSlug(slug: string): string {
  const raw = slug || "";
  if (!/%[0-9a-f]{2}/i.test(raw)) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

const getBrand = cache(async (slug: string) => {
  try {
    const cleanSlug = normalizeBrandSlug(slug);
    const res = await fetch(`${API_BASE}/brands/${encodeURIComponent(cleanSlug)}`, {
      next: { revalidate: 1800 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.data || null;
  } catch {
    return null;
  }
});

const getBrandInitialProducts = cache(async (slug: string) => {
  try {
    const cleanSlug = normalizeBrandSlug(slug);
    const prodUrl = `${API_BASE}/products?brand=${encodeURIComponent(cleanSlug)}&limit=12`;
    const prodRes = await fetch(prodUrl, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(5000),
    });
    if (!prodRes.ok) return undefined;
    const prodData = await prodRes.json();
    const raw = prodData?.data;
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

const getBrandInitialAggregations = cache(async (slug: string) => {
  try {
    const cleanSlug = normalizeBrandSlug(slug);
    const aggsUrl = `${API_BASE}/products/aggregations?brand=${encodeURIComponent(cleanSlug)}`;
    const aggsRes = await fetch(aggsUrl, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });
    if (!aggsRes.ok) return undefined;
    const aggsData = await aggsRes.json();
    return aggsData?.data || undefined;
  } catch {
    return undefined;
  }
});

interface BrandPageProps {
  params: Promise<{ brandSlug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({ params }: BrandPageProps): Promise<Metadata> {
  const { brandSlug } = await params;
  const decodedBrandSlug = normalizeBrandSlug(brandSlug);
  const brand = await getBrand(decodedBrandSlug);

  const formattedName = brand?.name || decodedBrandSlug.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const title = brand?.metaTitle?.trim() || `${formattedName} Riding Gear & Accessories | Store4Riders`;
  const cleanDescription =
    brand?.metaDescription?.trim() ||
    brand?.description?.replace(/<[^>]*>?/gm, "").slice(0, 160).trim() ||
    `Shop authentic ${formattedName} helmets, jackets, boots and riding gear at Store4Riders. Official warranty and guaranteed best prices.`;
  const keywords = brand?.metaKeywords
    ? brand.metaKeywords
        .split(",")
        .map((k: string) => k.trim())
        .filter(Boolean)
    : [formattedName, "riding gear", "helmets", "motorcycle accessories", "store4riders"];
  const canonicalSlug = (brand?.slug || brandSlug).toLowerCase().trim();
  const canonicalUrl = `${getSiteUrl()}/brands/${canonicalSlug}`;

  return {
    title: {
      absolute: title,
    },
    description: cleanDescription,
    keywords,
    alternates: {
      canonical: canonicalUrl,
    },
    robots: getRobotsMetadata(),
    openGraph: {
      title,
      description: cleanDescription,
      url: canonicalUrl,
      type: "website",
      siteName: "Store4Riders",
      images: brand?.logo ? [{ url: brand.logo, alt: formattedName }] : [],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: cleanDescription,
      images: brand?.logo ? [brand.logo] : [],
    },
  };
}

export default async function BrandPage({ params }: BrandPageProps) {
  const { brandSlug } = await params;
  const decodedBrandSlug = normalizeBrandSlug(brandSlug);
  const [brand, initialProductsData, initialAggregations] = await Promise.all([
    getBrand(decodedBrandSlug),
    getBrandInitialProducts(decodedBrandSlug),
    getBrandInitialAggregations(decodedBrandSlug),
  ]);

  if (!brand || brand.isActive === false || (brand as any).isDeleted === true) {
    await redirectIfMatchedOrNotFound(`/brands/${decodedBrandSlug}`);
    if (brand && brand.isActive === false && !(brand as any).isDeleted) {
      redirect("/brands");
    }
    notFound();
  }

  const siteUrl = getSiteUrl();
  const formattedName = brand.name || decodedBrandSlug.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  const collectionProducts: any[] = initialProductsData?.items || [];

  const cleanRawDesc = (brand.metaDescription || brand.description || "")
    .replace(/<[^>]*>?/gm, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const brandDescription =
    cleanRawDesc ||
    `Explore authentic ${formattedName} helmets, riding gear, and accessories at Store4Riders. High quality motorcycle gear with fast delivery across India.`;

  const activeSlug = brand.slug || brandSlug;

  const collectionSchema = buildCollectionSchema({
    title: formattedName,
    description: brandDescription,
    url: `${siteUrl}/brands/${activeSlug}`,
    siteUrl,
    products: collectionProducts,
  });

  const breadcrumbSchema = buildBreadcrumbSchema(
    [
      { name: "Home", url: "/" },
      { name: "Brands", url: "/brands" },
      { name: formattedName, url: `/brands/${activeSlug}` },
    ],
    siteUrl
  );

  const faqSchema = buildFAQSchema(brand.faqs);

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
      {faqSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
        />
      )}
      <Suspense fallback={<ProductsLoading />}>
        <ProductsPageModule
          initialCategoryNode={slimCategoryNodeForClient(brand)}
          initialProductsData={slimCatalogProductsPayload(initialProductsData)}
          initialAggregations={initialAggregations}
        />
      </Suspense>
    </>
  );
}
