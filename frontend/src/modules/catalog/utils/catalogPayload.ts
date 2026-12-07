import {
  areCategorySlugsEquivalent,
  getStoreNavbarCategoryTree,
} from "@/core/utils/navCategories";

/**
 * Server-side payload slimming helpers for Catalog / Category pages.
 * Strips deep recursive category `children`, unused heavy product HTML descriptions,
 * and resolves ancestor `sizeChart` inheritance on the server so the client never
 * needs to download the multi-megabyte `/categories/tree` payload.
 */

function findAncestorsByPredicate(
  nodes: any[],
  matches: (node: any) => boolean,
  ancestors: any[] = []
): any[] | null {
  for (const n of nodes) {
    if (!n || n.isDeleted) continue;
    if (matches(n)) {
      return ancestors;
    }
    if (Array.isArray(n.children) && n.children.length > 0) {
      const found = findAncestorsByPredicate(n.children, matches, [...ancestors, n]);
      if (found) return found;
    }
  }
  return null;
}

function findAncestorSizeChartInTree(tree: any[], categoryNode: any): string | undefined {
  if (!Array.isArray(tree) || tree.length === 0) return undefined;

  const targetId = String(categoryNode._id || categoryNode.id || "").toLowerCase().trim();
  const targetSlug = String(categoryNode.slug || "")
    .replace(/\.html$/i, "")
    .toLowerCase()
    .trim();
  if (!targetId && !targetSlug) return undefined;

  const ancestors =
    findAncestorsByPredicate(tree, (n) => {
      const id = String(n._id || n.id || "").toLowerCase().trim();
      const slug = String(n.slug || "").replace(/\.html$/i, "").toLowerCase().trim();
      return Boolean((targetId && id === targetId) || (targetSlug && slug === targetSlug));
    }) ||
    (targetSlug
      ? findAncestorsByPredicate(tree, (n) => {
          const slug = String(n.slug || "").replace(/\.html$/i, "").toLowerCase().trim();
          return Boolean(
            slug &&
              (slug.replace(/s$/, "") === targetSlug.replace(/s$/, "") ||
                areCategorySlugsEquivalent(slug, targetSlug))
          );
        })
      : null);

  if (!ancestors || ancestors.length === 0) return undefined;

  const ancestorWithChart = [...ancestors]
    .reverse()
    .find((a) => a?.sizeChart || a?.size_chart);
  return ancestorWithChart?.sizeChart || ancestorWithChart?.size_chart;
}

function resolveInheritedSizeChart(categoryNode: any, tree: any[]): string | undefined {
  if (!categoryNode) return undefined;
  const direct = categoryNode.sizeChart || categoryNode.size_chart;
  if (direct) return direct;
  if (!Array.isArray(tree) || tree.length === 0) return undefined;

  return (
    findAncestorSizeChartInTree(tree, categoryNode) ||
    findAncestorSizeChartInTree(getStoreNavbarCategoryTree(tree), categoryNode)
  );
}

export function slimCategoryNodeForClient(categoryNode: any, tree: any[] = []): any {
  if (!categoryNode || typeof categoryNode !== "object") return categoryNode;

  const resolvedSizeChart = resolveInheritedSizeChart(categoryNode, tree);
  const rawHeroCats = Array.isArray(categoryNode.heroCategories)
    ? categoryNode.heroCategories
    : [];

  return {
    _id: categoryNode._id,
    id: categoryNode.id,
    name: categoryNode.name,
    slug: categoryNode.slug,
    parentId: categoryNode.parentId,
    image: categoryNode.image,
    bannerImage: categoryNode.bannerImage,
    description: categoryNode.description,
    topAccordions: categoryNode.topAccordions,
    faqs: categoryNode.faqs,
    sizeChart: resolvedSizeChart || categoryNode.sizeChart || "",
    heroCategoryIds: categoryNode.heroCategoryIds,
    heroCategories: rawHeroCats.map((hc: any) => ({
      _id: hc?._id,
      id: hc?.id,
      name: hc?.name,
      slug: hc?.slug,
      image: hc?.image,
      imageUrl: hc?.imageUrl,
      thumbnailUrl: hc?.thumbnailUrl,
      bannerImage: hc?.bannerImage,
      badge: hc?.badge,
      badgeColor: hc?.badgeColor,
      href: hc?.href,
      parentSlug: hc?.parentSlug,
    })),
  };
}

export function slimCatalogProductForClient(p: any): any {
  if (!p || typeof p !== "object") return p;

  const seenColorImageUrls = new Set<string>();
  const slimVariants = Array.isArray(p.variants)
    ? p.variants.map((v: any) => {
        const attrs =
          v?.attributes instanceof Map
            ? Object.fromEntries(v.attributes)
            : v?.attributes || {};
        const colorKey = String(attrs.color || attrs.colour || "")
          .trim()
          .toLowerCase();
        let variantImageUrl = v?.imageUrl;
        if (colorKey && variantImageUrl) {
          const dedupeKey = `${colorKey}::${variantImageUrl}`;
          if (seenColorImageUrls.has(dedupeKey)) {
            variantImageUrl = undefined;
          } else {
            seenColorImageUrls.add(dedupeKey);
          }
        }
        return {
          id: v?.id,
          sku: v?.sku,
          price: v?.price,
          specialPrice: v?.specialPrice,
          stock: v?.stock,
          ...(variantImageUrl ? { imageUrl: variantImageUrl } : {}),
          attributes: v?.attributes,
        };
      })
    : undefined;

  return {
    _id: p._id,
    id: p.id,
    name: p.name,
    slug: p.slug,
    sku: p.sku,
    brand: p.brand,
    category: p.category,
    categorySlug: p.categorySlug,
    subCategory: p.subCategory,
    subCategorySlug: p.subCategorySlug,
    categorySlugs: p.categorySlugs,
    magentoCategories: p.magentoCategories,
    basePrice: p.basePrice,
    specialPrice: p.specialPrice,
    stockStatus: p.stockStatus,
    qty: p.qty,
    minCartQty: p.minCartQty,
    maxCartQty: p.maxCartQty,
    allowBackorders: p.allowBackorders,
    isFreeShipping: p.isFreeShipping,
    shippingFee: p.shippingFee,
    taxClassName: p.taxClassName,
    weight: p.weight,
    productType: p.productType,
    isFeatured: p.isFeatured,
    isBestSeller: p.isBestSeller,
    showFeaturedBadge: p.showFeaturedBadge,
    avgRating: p.avgRating,
    reviewCount: p.reviewCount,
    thumbnail: p.thumbnail,
    image: p.image,
    configurableVariations: p.configurableVariations,
    configurableVariationLabels: p.configurableVariationLabels,
    colorImages: p.colorImages,
    colorSwatches: p.colorSwatches,
    attributes: p.attributes,
    metaTitle: !p.basePrice ? p.metaTitle : undefined,
    images: Array.isArray(p.images)
      ? p.images.slice(0, 12).map((i: any) =>
          typeof i === "string"
            ? i
            : {
                url: i?.url,
                altText: i?.altText,
                detectedColor: i?.detectedColor,
              }
        )
      : [],
    variants: slimVariants,
  };
}

export function slimCatalogProductsPayload(payload: any): any {
  if (!payload || !Array.isArray(payload.items)) return payload;
  return {
    ...payload,
    items: payload.items.map(slimCatalogProductForClient),
  };
}
