import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { redirectIfMatchedOrNotFound } from "@/core/utils/urlRedirects";
import { ProductsPageModule } from "@/modules/catalog/components/ProductsPageModule";
import { ProductDetailPageModule } from "@/modules/product-detail/components/ProductDetailPageModule";
import { resolveActiveSpecialPrice, resolveProductSpecificationsFromTree, normalizeLegacyMediaUrl } from "@store4riders/shared-utils";
import { PolicyPageLayout } from "@/components/layout/PolicyPageLayout";
import ProductsLoading from "../products/loading";
import ProductDetailLoading from "../products/[slug]/loading";
import {
  buildProductSchema,
  buildProductOpenGraphTags,
  buildBreadcrumbSchema,
  buildCollectionSchema,
  buildFAQSchema,
  buildSocialMetadata,
  cleanText,
  DEFAULT_OG_IMAGE,
  getRobotsMetadata,
} from "@/core/utils/seo-schema";
import {
  CATEGORY_SLUG_ALIASES,
  resolveProductBreadcrumbs,
  isCanonicalCategoryPath,
  isKnownCategorySlug,
  findCategoryNodeInTree,
  validateCategoryUrlPath,
} from "@/core/utils/navCategories";
import { cleanRichContent, extractDescriptionAndFaqs } from "@/core/utils/cleanRichContent";
import { getCachedServerCategoryTree } from "@/core/utils/serverCategoryTreeCache";
import {
  getProductThumbnailUrl,
  isUtilityOrInfographicImage,
  normalizeExternalImageUrl,
  normalizeForCompare,
  toCatalogCdnWebpUrl,
} from "@/core/utils/mediaUrlHelper";
import {
  slimCategoryNodeForClient,
  slimCatalogProductsPayload,
} from "@/modules/catalog/utils/catalogPayload";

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

async function fetchJsonWithFreshFallback(url: string, revalidateSeconds: number, timeoutMs: number): Promise<any | null> {
  try {
    let res = await fetch(url, {
      next: { revalidate: revalidateSeconds },
      signal: AbortSignal.timeout(timeoutMs),
    });
    // Never let a cached 404 or transient error hide newly imported or restored records for an hour.
    if (!res.ok) {
      res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    }
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const getProduct = cache(async (slug: string) => {
  try {
    const res = await fetch(`${API_BASE}/products/${encodeURIComponent(slug)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const product = json?.data || null;
    if (!product) return null;
    const status = typeof product.status === "string" ? product.status.trim().toLowerCase() : "";
    if (status === "draft" || status === "archived") {
      return null;
    }
    return product;
  } catch {
    return null;
  }
});

function slimRecommendationProduct(p: any) {
  if (!p || typeof p !== "object") return p;
  let effectiveBase = Number(p.basePrice) || 0;
  if (effectiveBase === 0 && Array.isArray(p.variants) && p.variants.length > 0) {
    const vp = p.variants.map((v: any) => Number(v?.price) || 0).filter((pr: number) => pr > 0);
    if (vp.length > 0) effectiveBase = Math.min(...vp);
  }
  const resolvedThumb = getProductThumbnailUrl(p);
  const validThumb = resolvedThumb && resolvedThumb !== "/no-image.svg" ? resolvedThumb : "";
  return {
    _id: p._id,
    name: p.name,
    slug: p.slug,
    basePrice: effectiveBase,
    specialPrice: resolveActiveSpecialPrice({
      basePrice: effectiveBase > 0 ? effectiveBase : undefined,
      specialPrice: p.specialPrice,
      specialPriceFromDate: p.specialPriceFromDate,
      specialPriceToDate: p.specialPriceToDate,
    }),
    magentoCategories: p.magentoCategories,
    thumbnail: validThumb || p.thumbnail,
    images: validThumb ? [{ url: validThumb }] : [],
  };
}

const getCategoryInitialAggregations = cache(async (slug: string) => {
  try {
    const cleanSlug = (slug || "").split("/").filter(Boolean).pop() || slug;
    const res = await fetch(`${API_BASE}/products/aggregations?category=${encodeURIComponent(cleanSlug)}`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return undefined;
    const json = await res.json();
    return json?.data || undefined;
  } catch {
    return undefined;
  }
});

const getProductKit = cache(async (slug: string) => {
  try {
    const res = await fetch(`${API_BASE}/products/${encodeURIComponent(slug)}/kit`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return undefined;
    const json = await res.json();
    return Array.isArray(json?.data) ? json.data.map(slimRecommendationProduct) : undefined;
  } catch {
    return undefined;
  }
});

const getProductUpsell = cache(async (slug: string) => {
  try {
    const res = await fetch(`${API_BASE}/products/${encodeURIComponent(slug)}/upsell`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return undefined;
    const json = await res.json();
    return Array.isArray(json?.data) ? json.data.map(slimRecommendationProduct) : undefined;
  } catch {
    return undefined;
  }
});

const getCategoryTree = cache(async (): Promise<any[]> => {
  return getCachedServerCategoryTree(API_BASE);
});

const getCategoryNode = cache(async (categorySlug: string) => {
  try {
    const cleanTarget = categorySlug.replace(/\.html$/i, "").toLowerCase().trim();
    if (!cleanTarget) return null;

    const tree = await getCategoryTree();
    if (tree.length > 0) {
      const node = findCategoryNodeInTree(tree, cleanTarget, {
        includeNavbarFallback: true,
      });
      if (node) return node;
    }

    const singleJson = await fetchJsonWithFreshFallback(
      `${API_BASE}/categories/${encodeURIComponent(categorySlug)}`,
      300,
      5000
    );
    if (singleJson?.data) return singleJson.data;

    return null;
  } catch {
    return null;
  }
});

const getCategoryInitialProducts = cache(async (category: string) => {
  const prodData = await fetchJsonWithFreshFallback(
    `${API_BASE}/products?category=${encodeURIComponent(category)}&limit=12`,
    60,
    6000
  );
  const raw = prodData?.data;
  if (!raw) return undefined;

  const items = Array.isArray(raw.items) ? raw.items : Array.isArray(raw) ? raw : [];
  return {
    items,
    totalCount: raw.totalCount ?? items.length,
    page: raw.page ?? 1,
    limit: raw.limit ?? 12,
    totalPages: raw.totalPages ?? Math.max(1, Math.ceil((raw.totalCount ?? items.length) / 12)),
  };
});

const getStoreSettings = cache(async (): Promise<any | null> => {
  try {
    const res = await fetch(`${API_BASE}/settings`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.data || null;
  } catch {
    return null;
  }
});

const getPolicyPage = cache(async (candidateSlug: string) => {
  try {
    const settings = await getStoreSettings();
    const cleanTarget = candidateSlug.toLowerCase().trim();
    const policyPages: any[] = settings?.policyPages || [];
    return (
      policyPages.find(
        (p: any) =>
          ((p.slug || "").toLowerCase().trim() === cleanTarget ||
            (p.slug || "").toLowerCase().trim().replace(/-/g, "") === cleanTarget.replace(/-/g, "")) &&
          p.isActive !== false
      ) || null
    );
  } catch {
    return null;
  }
});

function hasCategoryFilterParams(resolvedSearchParams: Record<string, string | string[] | undefined>): boolean {
  return Boolean(
    resolvedSearchParams.brand ||
      resolvedSearchParams.search ||
      resolvedSearchParams.q ||
      resolvedSearchParams.colour ||
      resolvedSearchParams.color ||
      resolvedSearchParams.size ||
      resolvedSearchParams.minPrice ||
      resolvedSearchParams.maxPrice ||
      resolvedSearchParams.sort ||
      resolvedSearchParams.helmet_type ||
      resolvedSearchParams.material ||
      resolvedSearchParams.riding_style ||
      resolvedSearchParams.certification ||
      resolvedSearchParams.gender ||
      resolvedSearchParams.motorcycle_model ||
      resolvedSearchParams.inStock ||
      resolvedSearchParams.onSale ||
      (resolvedSearchParams.page && resolvedSearchParams.page !== "1")
  );
}

function buildProductMetadata(product: any, candidateSlug: string): Metadata {
  const title = product.metaTitle?.trim() || `${product.name} | Store4Riders`;
  const cleanDescription =
    product.metaDescription?.trim() ||
    cleanText(product.shortDescription) ||
    `Buy ${product.name} at Store4Riders. Certified motorcycle riding gear with best prices & express delivery.`;
  const keywords = product.metaKeywords
    ? product.metaKeywords
        .split(",")
        .map((k: string) => k.trim())
        .filter(Boolean)
    : ["riding gear", "motorcycle", "store4riders", product.name];
  const resolvedThumb = getProductThumbnailUrl(product);
  const imageUrl =
    (resolvedThumb && resolvedThumb !== "/no-image.svg" ? resolvedThumb : "") ||
    normalizeLegacyMediaUrl(product.images?.[0]?.url);
  const canonicalPath = `/${candidateSlug.toLowerCase().trim()}`;

  return {
    title: {
      absolute: title,
    },
    description: cleanDescription,
    keywords,
    alternates: {
      canonical: canonicalPath,
    },
    robots: getRobotsMetadata(),
    ...buildSocialMetadata({
      title,
      description: cleanDescription,
      url: canonicalPath,
      imageUrl: imageUrl || DEFAULT_OG_IMAGE,
      imageAlt: product.name,
      type: "product",
    }),
  };
}

function buildCategoryMetadata(
  categoryNode: any,
  slugArray: string[],
  canonicalPathOverride?: string
): Metadata {
  const title = categoryNode.metaTitle || `${categoryNode.name} - Motorcycle Gear | Store4Riders`;
  const description =
    categoryNode.metaDescription ||
    `Explore the best collection of ${categoryNode.name} at Store4Riders. Certified gear, best prices & express delivery across India.`;
  const canonicalPath =
    canonicalPathOverride || `/${slugArray.map((s) => s.toLowerCase().trim()).join("/")}`;
  const categoryImage = categoryNode.image || categoryNode.imageUrl || DEFAULT_OG_IMAGE;

  return {
    title: {
      absolute: title,
    },
    description,
    keywords: categoryNode.metaKeywords
      ? categoryNode.metaKeywords.split(",").map((k: string) => k.trim())
      : [],
    alternates: {
      canonical: canonicalPath,
    },
    ...buildSocialMetadata({
      title,
      description,
      url: canonicalPath,
      imageUrl: categoryImage,
      imageAlt: categoryNode.name || title,
    }),
    robots: getRobotsMetadata(),
  };
}

function buildPolicyMetadata(policyPage: any, candidateSlug: string): Metadata {
  const title = policyPage.title ? `${policyPage.title} | Store4Riders` : "Store Policy | Store4Riders";
  const description = policyPage.subtitle || "Official Store4Riders policy information.";
  const canonicalPath = `/${candidateSlug.toLowerCase().trim()}`;

  return {
    title: {
      absolute: title,
    },
    description,
    alternates: {
      canonical: canonicalPath,
    },
    robots: getRobotsMetadata(),
    ...buildSocialMetadata({
      title,
      description,
      url: canonicalPath,
      imageUrl: DEFAULT_OG_IMAGE,
      imageAlt: title,
    }),
  };
}

async function ProductPageBody({
  rawProduct,
  candidateSlug,
  initialColorQuery,
  initialSizeQuery,
}: {
  rawProduct: any;
  candidateSlug: string;
  initialColorQuery?: string;
  initialSizeQuery?: string;
}) {
  let product = rawProduct;
  const hasBackendTemplate = Array.isArray(product?.categorySpecTemplate) && product.categorySpecTemplate.length > 0;
  const hasBackendSpecs = Array.isArray(product?.specifications);
  const needsTreeResolution = Boolean(product && !hasBackendTemplate && !hasBackendSpecs);
  const needsSpecEnrichment = Boolean(
    product &&
      (needsTreeResolution ||
        (hasBackendTemplate && (!hasBackendSpecs || product.specifications.length <= 1)))
  );
  const hasRelatedSkus = Boolean(
    Array.isArray(product?.relatedSkus) && product.relatedSkus.some((s: string) => Boolean(s?.trim()))
  );
  const hasUpsellSkus = Boolean(
    Array.isArray(product?.upsellSkus) && product.upsellSkus.some((s: string) => Boolean(s?.trim()))
  );

  const [tree, initialKitProducts, initialUpsellProducts, storeSettings] = await Promise.all([
    needsTreeResolution ? getCategoryTree() : Promise.resolve([] as any[]),
    hasRelatedSkus ? getProductKit(candidateSlug) : Promise.resolve(undefined),
    hasUpsellSkus ? getProductUpsell(candidateSlug) : Promise.resolve(undefined),
    getStoreSettings(),
  ]);

  if (needsSpecEnrichment) {
    if (!needsTreeResolution || tree.length > 0) {
      const resolved = resolveProductSpecificationsFromTree(tree, product, CATEGORY_SLUG_ALIASES);
      product = {
        ...product,
        categorySpecTemplate: resolved.categorySpecTemplate,
        specifications: resolved.specifications,
      };
    }
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://www.store4riders.com";
  const productSchema = buildProductSchema(product, siteUrl, undefined, {
    freeShippingThreshold:
      typeof storeSettings?.freeShippingThreshold === "number" ? storeSettings.freeShippingThreshold : undefined,
    returnWindowDays:
      typeof storeSettings?.returnWindowDays === "number" ? storeSettings.returnWindowDays : undefined,
  });

  const breadcrumbLinks = resolveProductBreadcrumbs(product);
  const schemaBreadcrumbItems = breadcrumbLinks.map((b) => ({
    name: b.label,
    url: b.href ? (b.href.startsWith("/") ? b.href : `/${b.href}`) : `/${candidateSlug}`,
  }));

  const { faqs: resolvedFaqs } = extractDescriptionAndFaqs(
    product?.description || "",
    product?.faqs
  );
  if (resolvedFaqs.length > 0 && (!Array.isArray(product?.faqs) || product.faqs.length === 0)) {
    product = { ...product, faqs: resolvedFaqs };
  }

  const breadcrumbSchema = buildBreadcrumbSchema(schemaBreadcrumbItems, siteUrl);
  const faqSchema = buildFAQSchema(product.faqs);
  const serverParsedDescription = cleanRichContent(product?.description || "", {
    preserveFaqs: true,
    demoteH1ToH2: true,
  });
  const serverFullDescription = (
    <div
      dangerouslySetInnerHTML={{
        __html:
          serverParsedDescription ||
          "<p class='text-neutral-400 italic'>Detailed specifications will be updated shortly.</p>",
      }}
    />
  );

  return (
    <>
      {productSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(productSchema) }}
        />
      )}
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
      <ProductDetailPageModule
        initialProduct={product}
        initialKitProducts={initialKitProducts}
        initialUpsellProducts={initialUpsellProducts}
        serverFullDescription={serverFullDescription}
        slug={candidateSlug}
        initialColorQuery={initialColorQuery}
        initialSizeQuery={initialSizeQuery}
      />
    </>
  );
}

function resolveInitialHeroPreloadUrl(product: any, initialColorQuery?: string): string | null {
  if (!product || typeof product !== "object") return null;

  let candidateRaw = "";

  if (initialColorQuery && initialColorQuery.trim()) {
    const normQuery = normalizeForCompare(initialColorQuery);
    const colorImages =
      product.colorImages && typeof product.colorImages === "object"
        ? product.colorImages
        : null;

    if (colorImages) {
      const exactEntry = Object.entries(colorImages).find(
        ([k, v]) => typeof v === "string" && v.trim() && normalizeForCompare(k) === normQuery
      );
      if (exactEntry && typeof exactEntry[1] === "string") {
        candidateRaw = exactEntry[1];
      }
    }

    if (!candidateRaw && Array.isArray(product.variants)) {
      const matchedVariant = product.variants.find((v: any) => {
        if (!v?.imageUrl || typeof v.imageUrl !== "string") return false;
        const attrs = v.attributes || {};
        const colorKey = Object.keys(attrs).find(
          (k) => k.toLowerCase().includes("color") || k.toLowerCase().includes("colour")
        );
        return colorKey ? normalizeForCompare(String(attrs[colorKey])) === normQuery : false;
      });
      if (matchedVariant?.imageUrl) {
        candidateRaw = matchedVariant.imageUrl;
      }
    }

    // If a color query doesn't cleanly match a known color image, skip preloading
    // to avoid wasting bandwidth on the wrong image.
    if (!candidateRaw) {
      return null;
    }
  } else {
    const firstGalleryUrl = product.images?.[0]?.url;
    if (typeof firstGalleryUrl === "string" && firstGalleryUrl.trim() && firstGalleryUrl !== "/no-image.svg") {
      candidateRaw = firstGalleryUrl;
    } else if (
      typeof product.thumbnail === "string" &&
      product.thumbnail.trim() &&
      product.thumbnail !== "/no-image.svg" &&
      !isUtilityOrInfographicImage(product.thumbnail)
    ) {
      candidateRaw = product.thumbnail;
    }
  }

  if (!candidateRaw) return null;

  const normalized = normalizeExternalImageUrl(candidateRaw);
  const finalUrl = toCatalogCdnWebpUrl(normalized) || normalized;

  if (!finalUrl || finalUrl === "/no-image.svg" || finalUrl.startsWith("data:") || finalUrl.startsWith("blob:")) {
    return null;
  }

  if (!finalUrl.startsWith("https://") && !finalUrl.startsWith("http://") && !finalUrl.startsWith("/")) {
    return null;
  }

  return finalUrl;
}

async function renderProductPage(
  rawProduct: any,
  candidateSlug: string,
  slugArray: string[],
  resolvedSearchParams: Record<string, string | string[] | undefined>
) {
  // If accessed via a multi-segment path (e.g. /riding-gear/gloves/furygan-jet-d3o-riding-gloves),
  // permanently redirect (HTTP 301) to the canonical root-level product URL: /furygan-jet-d3o-riding-gloves
  if (slugArray.length > 1) {
    const qsParams = new URLSearchParams();
    for (const [key, val] of Object.entries(resolvedSearchParams)) {
      if (Array.isArray(val)) {
        val.forEach((v) => qsParams.append(key, v));
      } else if (typeof val === "string") {
        qsParams.append(key, val);
      }
    }
    const qs = qsParams.toString() ? `?${qsParams.toString()}` : "";
    permanentRedirect(`/${candidateSlug}${qs}`);
  }

  const rawColor = resolvedSearchParams?.color;
  const initialColorQuery = Array.isArray(rawColor) ? rawColor[0] : rawColor;
  const rawSize = resolvedSearchParams?.size;
  const initialSizeQuery = Array.isArray(rawSize) ? rawSize[0] : rawSize;

  const productOgTags = buildProductOpenGraphTags(rawProduct);
  const heroPreloadUrl = resolveInitialHeroPreloadUrl(rawProduct, initialColorQuery);

  return (
    <>
      {heroPreloadUrl && (
        <link
          rel="preload"
          as="image"
          href={heroPreloadUrl}
          fetchPriority="high"
          referrerPolicy="no-referrer"
        />
      )}
      {productOgTags.map((tag) => (
        <meta key={tag.property} property={tag.property} content={tag.content} />
      ))}
      <Suspense fallback={<ProductDetailLoading />}>
        <ProductPageBody
          rawProduct={rawProduct}
          candidateSlug={candidateSlug}
          initialColorQuery={initialColorQuery}
          initialSizeQuery={initialSizeQuery}
        />
      </Suspense>
    </>
  );
}

function renderPolicyPage(policyPage: any, candidateSlug: string) {
  return (
    <PolicyPageLayout
      title={policyPage.title}
      subtitle={policyPage.subtitle}
      badge={policyPage.badge || "Official Store Policy"}
      lastUpdated={policyPage.lastUpdated || "October 2026"}
      currentSlug={`/${candidateSlug}`}
      summaryAlert={
        policyPage.summaryAlertText
          ? {
              type: (policyPage.summaryAlertType || "info") as any,
              title: policyPage.summaryAlertTitle,
              text: policyPage.summaryAlertText,
            }
          : undefined
      }
    >
      <div
        className="policy-content s4r-rich-content prose prose-slate text-left max-w-none text-slate-700 leading-relaxed space-y-4"
        dangerouslySetInnerHTML={{ __html: cleanRichContent(policyPage.contentHtml || "") }}
      />
    </PolicyPageLayout>
  );
}

interface CategoryPageProps {
  params: Promise<{ categorySlug: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const resolvedParams = await params;
  const slugArray = resolvedParams.categorySlug || [];
  const candidateSlug = (slugArray[slugArray.length - 1] || "").replace(/\.html$/i, "");

  if (!candidateSlug) {
    return {
      title: "Page Not Found | Store4Riders",
      robots: getRobotsMetadata(false),
    };
  }

  const isCanonicalCategory = isCanonicalCategoryPath(slugArray);

  const buildValidatedCategoryMetadata = async (categoryNode: any): Promise<Metadata> => {
    const tree = await getCategoryTree();
    const validation = validateCategoryUrlPath(tree, slugArray, categoryNode);
    if (validation.status === "invalid") {
      return {
        title: "Page Not Found | Store4Riders",
        robots: getRobotsMetadata(false),
      };
    }
    return buildCategoryMetadata(categoryNode, slugArray, validation.canonicalPath);
  };

  if (isCanonicalCategory) {
    // Fast-path for unambiguous official storefront category URLs
    const categoryNode = await getCategoryNode(candidateSlug);
    if (categoryNode) {
      return buildValidatedCategoryMetadata(categoryNode);
    }
    // Symmetrical fallback in case category node isn't in DB
    const product = await getProduct(candidateSlug);
    if (product) {
      return buildProductMetadata(product, candidateSlug);
    }
  } else if (isKnownCategorySlug(candidateSlug)) {
    // Legacy/known category slug: check product & category in parallel preserving Product > Category
    const [product, categoryNode] = await Promise.all([
      getProduct(candidateSlug),
      getCategoryNode(candidateSlug),
    ]);
    if (product) {
      return buildProductMetadata(product, candidateSlug);
    }
    if (categoryNode) {
      return buildValidatedCategoryMetadata(categoryNode);
    }
  } else {
    // Product slug fast-path: resolve product directly without triggering a 404 category fallback fetch
    const product = await getProduct(candidateSlug);
    if (product) {
      return buildProductMetadata(product, candidateSlug);
    }
    const categoryNode = await getCategoryNode(candidateSlug);
    if (categoryNode) {
      return buildValidatedCategoryMetadata(categoryNode);
    }
  }

  const policyPage = await getPolicyPage(candidateSlug);
  if (policyPage) {
    return buildPolicyMetadata(policyPage, candidateSlug);
  }

  return {
    title: "Page Not Found | Store4Riders",
    robots: getRobotsMetadata(false),
  };
}

export default async function CategoryPage({ params, searchParams }: CategoryPageProps) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const slugArray = resolvedParams.categorySlug || [];
  const candidateSlug = (slugArray[slugArray.length - 1] || "").replace(/\.html$/i, "");

  if (!candidateSlug) {
    notFound();
  }

  const isCanonicalCategory = isCanonicalCategoryPath(slugArray);
  const hasFilterParams = hasCategoryFilterParams(resolvedSearchParams);

  let categoryNode: any = null;
  let initialProductsData: any = undefined;

  const resolveNotFoundOrRedirect = async (): Promise<never> => {
    const fullPath = `/${slugArray.join("/")}`;
    await redirectIfMatchedOrNotFound(fullPath, fullPath);
    if (slugArray.length > 1) {
      await redirectIfMatchedOrNotFound(`/${candidateSlug}`, fullPath);
    }
    if (candidateSlug.endsWith("-2")) {
      const baseSlug = candidateSlug.slice(0, -2);
      if (baseSlug) {
        const cleanProduct = await getProduct(baseSlug);
        if (cleanProduct) {
          permanentRedirect(`/${cleanProduct.slug || baseSlug}`);
        }
      }
    } else {
      const v2Product = await getProduct(`${candidateSlug}-2`);
      if (v2Product) {
        permanentRedirect(`/${v2Product.slug || `${candidateSlug}-2`}`);
      }
    }
    notFound();
  };

  if (isCanonicalCategory) {
    // Fast-path for official storefront category URLs: fetch category node + initial products in parallel
    const [resolvedCat, resolvedProds] = await Promise.all([
      getCategoryNode(candidateSlug),
      !hasFilterParams ? getCategoryInitialProducts(candidateSlug) : Promise.resolve(undefined),
    ]);
    categoryNode = resolvedCat;
    initialProductsData = resolvedProds;

    if (!categoryNode) {
      // Fallback: check product then policy page
      const [product, policyPage] = await Promise.all([
        getProduct(candidateSlug),
        getPolicyPage(candidateSlug),
      ]);
      if (product) {
        return renderProductPage(product, candidateSlug, slugArray, resolvedSearchParams);
      }
      if (policyPage) {
        return renderPolicyPage(policyPage, candidateSlug);
      }
      return resolveNotFoundOrRedirect();
    }
  } else if (isKnownCategorySlug(candidateSlug)) {
    // Legacy/known category URLs: fetch in parallel while preserving Product -> Category precedence
    const [product, resolvedCat, prefetchedProducts] = await Promise.all([
      getProduct(candidateSlug),
      getCategoryNode(candidateSlug),
      !hasFilterParams ? getCategoryInitialProducts(candidateSlug) : Promise.resolve(undefined),
    ]);

    if (product) {
      return await renderProductPage(product, candidateSlug, slugArray, resolvedSearchParams);
    }

    categoryNode = resolvedCat;
    if (!categoryNode) {
      const policyPage = await getPolicyPage(candidateSlug);
      if (policyPage) {
        return renderPolicyPage(policyPage, candidateSlug);
      }
      return resolveNotFoundOrRedirect();
    }

    if (!hasFilterParams) {
      initialProductsData = prefetchedProducts;
    }
  } else {
    // Product slug fast-path: resolve product directly without awaiting category 404 or settings fetches
    const product = await getProduct(candidateSlug);
    if (product) {
      return await renderProductPage(product, candidateSlug, slugArray, resolvedSearchParams);
    }

    const [resolvedCat, policyPage] = await Promise.all([
      getCategoryNode(candidateSlug),
      getPolicyPage(candidateSlug),
    ]);

    categoryNode = resolvedCat;
    if (categoryNode) {
      if (!hasFilterParams) {
        initialProductsData = await getCategoryInitialProducts(candidateSlug);
      }
    } else if (policyPage) {
      return renderPolicyPage(policyPage, candidateSlug);
    } else {
      return resolveNotFoundOrRedirect();
    }
  }

  const [categoryTree, initialAggregations] = await Promise.all([
    getCategoryTree(),
    !hasFilterParams ? getCategoryInitialAggregations(candidateSlug) : Promise.resolve(undefined),
  ]);

  // Enforce strict canonical category hierarchy across the entire storefront
  const urlValidation = validateCategoryUrlPath(categoryTree, slugArray, categoryNode);
  if (urlValidation.status === "invalid") {
    return resolveNotFoundOrRedirect();
  }
  if (urlValidation.status === "redirect") {
    const qsParams = new URLSearchParams();
    for (const [key, val] of Object.entries(resolvedSearchParams)) {
      if (Array.isArray(val)) {
        val.forEach((v) => qsParams.append(key, v));
      } else if (typeof val === "string") {
        qsParams.append(key, val);
      }
    }
    const qs = qsParams.toString() ? `?${qsParams.toString()}` : "";
    permanentRedirect(`${urlValidation.canonicalPath}${qs}`);
  }

  const collectionProducts: any[] = initialProductsData?.items || [];
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://www.store4riders.com";

  // Schema: CollectionPage with ItemList
  const categoryName =
    categoryNode.name || candidateSlug.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const cleanRawDesc = (categoryNode.metaDescription || categoryNode.description || "")
    .replace(/<[^>]*>?/gm, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const categoryDescription =
    cleanRawDesc ||
    `Explore our certified range of ${categoryName} at Store4Riders. High quality motorcycle gear with fast delivery across India.`;
  const currentUrl = `${siteUrl}${urlValidation.canonicalPath}`;

  const collectionSchema = buildCollectionSchema({
    title: categoryName,
    description: categoryDescription,
    url: currentUrl,
    siteUrl,
    products: collectionProducts,
  });

  // Schema: BreadcrumbList (prefer live tree names/URLs when available)
  const breadcrumbElements: Array<{ name: string; url: string }> = [
    {
      name: "Home",
      url: "/",
    },
  ];

  if (urlValidation.breadcrumbs.length > 0) {
    breadcrumbElements.push(...urlValidation.breadcrumbs);
  } else {
    let accumulatedPath = "";
    slugArray.forEach((seg, idx) => {
      accumulatedPath += `/${seg}`;
      const isLast = idx === slugArray.length - 1;
      const segName =
        isLast && categoryNode?.name
          ? categoryNode.name
          : seg.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

      breadcrumbElements.push({
        name: segName,
        url: accumulatedPath,
      });
    });
  }

  const breadcrumbSchema = buildBreadcrumbSchema(breadcrumbElements, siteUrl);
  const faqSchema = buildFAQSchema(categoryNode?.faqs);

  const clientCategoryNode = slimCategoryNodeForClient(categoryNode, categoryTree);
  const clientProductsData = slimCatalogProductsPayload(initialProductsData);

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
          initialCategoryNode={clientCategoryNode}
          initialProductsData={clientProductsData}
          initialAggregations={initialAggregations}
        />
      </Suspense>
    </>
  );
}
