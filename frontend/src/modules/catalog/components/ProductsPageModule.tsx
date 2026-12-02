"use client";

import { useMemo, useEffect, useCallback } from "react";
import { useSearchParams, useParams } from "next/navigation";
import { useProducts, usePrefetchProducts } from "@/core/hooks/useProducts";
import { useCategoryTree } from "@/core/hooks/useCategories";
import { useBrand } from "@/core/hooks/useBrands";
import { CatalogModule } from "@/modules/catalog";
import { CatalogProduct } from "@/modules/catalog/types/catalog.types";
import { inferRichColorFromUrl, isValidCssSwatch, parseColorToBackground } from "@/core/utils/colorSwatchHelper";
import { getProductThumbnailUrl, getPreferredInStockColor, normalizeExternalImageUrl } from "@/core/utils/mediaUrlHelper";
import { CATEGORY_SLUG_ALIASES } from "@/core/utils/navCategories";

interface ProductsPageModuleProps {
  initialCategoryNode?: any;
  initialProductsData?: any;
}

export const ProductsPageModule = ({ 
  initialCategoryNode, 
  initialProductsData 
}: ProductsPageModuleProps) => {
  const searchParams = useSearchParams();
  const params = useParams();
  
  let category = (searchParams.get("category") || "").replace(/\.html$/i, "") || undefined;
  if (!category && params) {
    const rawParam = params.categorySlug || params.slug || params.category;
    if (rawParam && !params.brandSlug) {
      const slugArr = Array.isArray(rawParam) ? rawParam : [rawParam];
      category = (slugArr[slugArr.length - 1] || "").replace(/\.html$/i, "");
    }
  }
  
  let brand = (searchParams.get("brand") || "").replace(/\.html$/i, "") || undefined;
  if (!brand && params?.brandSlug) {
    const slugArr = Array.isArray(params.brandSlug) ? params.brandSlug : [params.brandSlug];
    const rawBrandSlug = (slugArr[slugArr.length - 1] || "").replace(/\.html$/i, "");
    try {
      brand = /%[0-9a-f]{2}/i.test(rawBrandSlug) ? decodeURIComponent(rawBrandSlug) : rawBrandSlug;
    } catch {
      brand = rawBrandSlug;
    }
  }
  
  const search = searchParams.get("search") || searchParams.get("q") || undefined;
  const parsedPage = searchParams.get("page") ? parseInt(searchParams.get("page")!, 10) : 1;
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  const minPrice = searchParams.has("minPrice") ? parseFloat(searchParams.get("minPrice")!) : undefined;
  const maxPrice = searchParams.has("maxPrice") ? parseFloat(searchParams.get("maxPrice")!) : undefined;
  const sort = searchParams.get("sort") || undefined;
  const activeColorParam = searchParams.get("colour") || searchParams.get("color");
  const activeSizeParam = searchParams.get("size");
  const filterSizes = activeSizeParam
    ? activeSizeParam.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  // Only carry size into PDP / Quick Add when the user narrowed down to one exact size
  const singleFilterSize = filterSizes.length === 1 ? filterSizes[0] : undefined;

  // Dynamic attribute filters
  const dynamicParams: Record<string, string> = {};
  const DYNAMIC_FILTER_KEYS = ['helmet_type', 'material', 'riding_style', 'certification', 'gender', 'size', 'colour', 'color', 'motorcycle_model', 'inStock', 'onSale'];
  for (const key of DYNAMIC_FILTER_KEYS) {
    const val = searchParams.get(key);
    if (val) dynamicParams[key] = val;
  }
  if (!dynamicParams.colour && dynamicParams.color) {
    dynamicParams.colour = dynamicParams.color;
  }

  const { data: catTreeData } = useCategoryTree({
    enabled: !initialCategoryNode && Boolean(category),
  });
  const { data: brandData } = useBrand(brand && !category ? brand : "");
  let categoryNode = initialCategoryNode;
  if (!categoryNode && category && catTreeData) {
    const cleanCat = category.toLowerCase().trim();
    const catAliases = CATEGORY_SLUG_ALIASES[cleanCat] || [];
    const findNode = (nodes: any[]): any => {
      for (const n of nodes) {
        if (n?.isDeleted) continue;
        const nSlug = (n.slug || "").toLowerCase().trim();
        if (
          nSlug === cleanCat ||
          nSlug.replace(/s$/, '') === cleanCat.replace(/s$/, '') ||
          catAliases.includes(nSlug)
        ) {
          return n;
        }
        if (n.children) {
          const f = findNode(n.children);
          if (f) return f;
        }
      }
      return null;
    };
    categoryNode = findNode(catTreeData);
  } else if (!categoryNode && brand && brandData) {
    categoryNode = brandData;
  }

  // Size Chart inheritance: If current category has no sizeChart, inherit from closest ancestor in category tree
  const finalCategoryNode = useMemo(() => {
    if (!categoryNode) return categoryNode;
    if (categoryNode.sizeChart || categoryNode.size_chart) return categoryNode;
    
    if (catTreeData && (categoryNode.parentId || category)) {
      const target = categoryNode.slug || category || String(categoryNode._id || categoryNode.id || "");
      const findAncestors = (nodes: any[], targetSlugOrId: string, ancestors: any[] = []): any[] | null => {
        for (const n of nodes) {
          const id = String(n._id || n.id || "");
          const slug = n.slug || "";
          if (id === targetSlugOrId || slug === targetSlugOrId || slug.replace(/s$/, "") === targetSlugOrId.replace(/s$/, "")) {
            return ancestors;
          }
          if (n.children && n.children.length > 0) {
            const found = findAncestors(n.children, targetSlugOrId, [...ancestors, n]);
            if (found) return found;
          }
        }
        return null;
      };

      const ancestors = findAncestors(catTreeData, target);
      if (ancestors && ancestors.length > 0) {
        // Find closest ancestor that has a sizeChart
        const ancestorWithChart = [...ancestors].reverse().find(
          (a) => a.sizeChart || a.size_chart
        );
        const inheritedChart = ancestorWithChart?.sizeChart || ancestorWithChart?.size_chart;
        if (inheritedChart) {
          return {
            ...categoryNode,
            sizeChart: inheritedChart,
          };
        }
      }
    }
    return categoryNode;
  }, [categoryNode, catTreeData, category]);

  const dynamicParamsKey = DYNAMIC_FILTER_KEYS.map((key) => `${key}:${searchParams.get(key) || ""}`).join("|");

  const productQueryParams = useMemo(
    () => ({
      category,
      brand,
      search,
      page,
      limit: 12,
      minPrice,
      maxPrice,
      sort,
      ...dynamicParams,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [category, brand, search, page, minPrice, maxPrice, sort, dynamicParamsKey]
  );

  // Check if current query is the default page 1 without active filter parameters matching initialProductsData
  const hasQueryBrand = Boolean(searchParams.get("brand"));
  const hasFilterParams = Boolean(
    (params?.brandSlug ? Boolean(category) : hasQueryBrand) ||
    search ||
    activeColorParam ||
    minPrice !== undefined ||
    maxPrice !== undefined ||
    sort ||
    page !== 1 ||
    Object.keys(dynamicParams).length > 0
  );

  const { data, isLoading, isFetching, error } = useProducts(
    productQueryParams,
    !hasFilterParams && initialProductsData ? { initialData: initialProductsData } : undefined
  );
  const prefetchProducts = usePrefetchProducts();

  const handlePrefetchPage = useCallback(
    (targetPage: number) => {
      if (targetPage >= 1 && targetPage !== page) {
        prefetchProducts({ ...productQueryParams, page: targetPage });
      }
    },
    [page, prefetchProducts, productQueryParams]
  );

  // Warm Page N+1 only after initial load/paint settles (idle-deferred so LCP & PageSpeed are never impacted)
  useEffect(() => {
    if (isLoading || isFetching || !data?.totalCount) return;
    const totalPages = Math.ceil(data.totalCount / 12);
    if (page >= totalPages) return;

    const timer = window.setTimeout(() => {
      prefetchProducts({ ...productQueryParams, page: page + 1 });
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [isLoading, isFetching, data?.totalCount, page, prefetchProducts, productQueryParams]);

  const mappedProducts: CatalogProduct[] = useMemo(() => {
    const productsList = data?.items || [];

    // Secondary client-side deduplication shield by product _id
    const seen = new Set<string>();
    const uniqueProducts = productsList.filter(p => {
      if (!p?._id || seen.has(p._id)) return false;
      seen.add(p._id);
      return true;
    });

    return uniqueProducts.map((p) => {
    let cleanCat = "ACCESSORIES";
    const pAny = p as any;
    const BROAD_ROOT_SLUGS = new Set([
      "motorcycle-helmets", "riding-gear", "motorcycle-bags-bike-luggage",
      "motorcycle-accessories-online", "bike-spares", "gadgets"
    ]);

    if (pAny.category && pAny.category.name) {
      cleanCat = pAny.category.name;
    } else if (pAny.categorySlugs && pAny.categorySlugs.length > 0) {
      const leafSlugs = pAny.categorySlugs.filter((s: string) => !BROAD_ROOT_SLUGS.has(s));
      const chosenSlug = leafSlugs.length > 0 ? leafSlugs[leafSlugs.length - 1] : pAny.categorySlugs[0];
      cleanCat = chosenSlug.replace(/-/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase());
    } else if (p.magentoCategories) {
      const parts = p.magentoCategories.split(/[\/,|]/).map((s: string) => s.trim()).filter((s: string) => s && !s.toLowerCase().includes("root test") && !s.toLowerCase().includes("default"));
      cleanCat = parts.length > 0 ? parts[parts.length - 1] : "ACCESSORIES";
    }

    let effectivePrice = p.basePrice || 0;

    // 1. Resolve price from child variants (standard Magento configurable product structure)
    if (effectivePrice === 0 && Array.isArray(p.variants) && p.variants.length > 0) {
      const variantPrices = p.variants
        .map((v: any) => (typeof v === "object" ? v.price : 0))
        .filter((pr: number) => pr > 0);
      if (variantPrices.length > 0) {
        effectivePrice = Math.min(...variantPrices);
      }
    }

    // 2. Fallback to legacy Magento metaTitle price extraction if parent basePrice is 0
    if (effectivePrice === 0 && p.metaTitle) {
      const match = p.metaTitle.match(/(?:rs\.?|inr|₹)\s*([0-9,]+)/i);
      if (match && match[1]) {
        const parsed = parseFloat(match[1].replace(/,/g, ""));
        if (parsed > 0) {
          effectivePrice = parsed;
        }
      }
    }

    // 3. Fallback: if still 0 but specialPrice exists, use it as the price
    if (effectivePrice === 0 && p.specialPrice && p.specialPrice > 0) {
      effectivePrice = p.specialPrice;
    }

    let effectiveSpecialPrice = (p.specialPrice && p.specialPrice > 0) ? p.specialPrice : undefined;
    if (!effectiveSpecialPrice && Array.isArray(p.variants) && p.variants.length > 0) {
      const variantSpecials = p.variants
        .map((v: any) => (typeof v === "object" ? Number(v.specialPrice) || 0 : 0))
        .filter((pr: number) => pr > 0);
      if (variantSpecials.length > 0) {
        effectiveSpecialPrice = Math.min(...variantSpecials);
      }
    }

    const hasSaleDiscount = Boolean(
      effectiveSpecialPrice && effectivePrice > 0 && effectiveSpecialPrice < effectivePrice
    );
    const displayPrice = hasSaleDiscount ? effectiveSpecialPrice! : effectivePrice;

    const formatInrWhole = (amt: number) =>
      new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(amt);

    const priceFormatted = displayPrice > 0 ? formatInrWhole(displayPrice) : "Select Options";
    const originalPriceFormatted = hasSaleDiscount ? formatInrWhole(effectivePrice) : undefined;
    const discountPct = hasSaleDiscount
      ? Math.round(((effectivePrice - displayPrice) / effectivePrice) * 100)
      : 0;
    const discountBadge = discountPct > 0 ? `${discountPct}%` : undefined;

    const hasVariants = Array.isArray(p.variants) && p.variants.length > 0;
    const isSoldOut = !p.allowBackorders && (
      hasVariants
        ? !p.variants!.some((v: any) => (Number(v.stock) || 0) > 0)
        : p.stockStatus === 0 || (typeof (p as any).qty === "number" && (p as any).qty <= 0)
    );

    return {
      id: p._id,
      name: p.name,
      category: cleanCat,
      priceFormatted,
      originalPriceFormatted,
      discountBadge,
      isSoldOut,
      imageUrl: (() => {
        const explicitColor = activeColorParam 
          ? activeColorParam.split(",")[0]?.trim() 
          : undefined;
        return getProductThumbnailUrl(p, explicitColor);
      })(),
      rating:
        p.avgRating &&
        Number(p.avgRating) > 0 &&
        (p.reviewCount === undefined || Number(p.reviewCount) > 0)
          ? Number(Number(p.avgRating).toFixed(1))
          : 0,
      isFeatured: Boolean(p.isFeatured),
      isBestSeller: Boolean(p.isBestSeller),
      showFeaturedBadge: Boolean(p.isFeatured && ((p as any).showFeaturedBadge || p.attributes?.show_featured_badge === "true" || p.attributes?.showFeaturedBadge === "true")),
      productUrl: `/${p.slug}`,
      rawSlug: p.slug,
      selectedFilterSize: singleFilterSize,
      rawProduct: p,
      colors: (() => {
        const colorNames = new Set<string>();
        if (p.variants && Array.isArray(p.variants)) {
          p.variants.forEach((v: any) => {
            if (v.attributes) {
              const attrs = v.attributes instanceof Map ? Object.fromEntries(v.attributes) : v.attributes;
              const colorKey = Object.keys(attrs).find(k => k.toLowerCase().includes('color') || k.toLowerCase().includes('colour'));
              if (colorKey && attrs[colorKey]) colorNames.add(attrs[colorKey]);
            }
          });
        }
        if (colorNames.size === 0 && p.configurableVariations) {
          const variants = p.configurableVariations.split("|");
          variants.forEach((variant: string) => {
            const attrs = variant.split(",");
            attrs.forEach((attr: string) => {
              const [key, value] = attr.split("=");
              if (key && value && (key.trim().toLowerCase().includes('color') || key.trim().toLowerCase().includes('colour'))) {
                colorNames.add(value.trim());
              }
            });
          });
        }
        if (colorNames.size === 0 && p.colorImages) {
          Object.keys(p.colorImages).forEach(color => colorNames.add(color));
        }
        if (colorNames.size === 0 && p.attributes) {
          const attrs = p.attributes instanceof Map ? Object.fromEntries(p.attributes) : p.attributes;
          const colorKey = Object.keys(attrs).find(k => k.toLowerCase().includes('color') || k.toLowerCase().includes('colour'));
          if (colorKey && attrs[colorKey]) colorNames.add(attrs[colorKey]);
        }
        const rawList = Array.from(colorNames).map(name => {
          const colorLower = name.trim().toLowerCase();
          let imageUrl = undefined;
          
          if (p.colorImages) {
            const imageKeys = Object.keys(p.colorImages);
            const matchedKey = imageKeys.find(k => k.toLowerCase() === colorLower);
            if (matchedKey && p.colorImages[matchedKey]) imageUrl = p.colorImages[matchedKey];
          }
          
          if (!imageUrl && p.variants && Array.isArray(p.variants)) {
            const matchedVariant = p.variants.find((v: any) => {
              const vColor = v.attributes?.color || v.attributes?.colour;
              return vColor && vColor.toLowerCase() === colorLower;
            });
            
            if (matchedVariant?.imageUrl) {
              imageUrl = matchedVariant.imageUrl;
            } else if (matchedVariant?.sku && p.images && Array.isArray(p.images)) {
              // Smart SKU to Image Matching!
              // The user's crucial clue: Variant SKU (e.g. SMK-TYPH-RD1-GL186-M) matches image URLs (..._gl186_...).
              const skuTokens = matchedVariant.sku.toLowerCase().split(/[-_/\s+]/).filter((t: string) => t.length > 2);
              
              let bestImg = null;
              let bestScore = 0;
              
              for (const img of p.images) {
                const urlLower = img.url.toLowerCase();
                let score = 0;
                for (const token of skuTokens) {
                  if (urlLower.includes(token)) {
                    score += token.length; // Longer matches (like gl186) give higher score
                  }
                }
                if (score > bestScore) {
                  bestScore = score;
                  bestImg = img;
                }
              }
              
              if (bestImg && bestScore > 3) {
                imageUrl = bestImg.url;
              }
            }
          }
          
          if (!imageUrl && p.images && Array.isArray(p.images)) {
            const ALL_COLORS = ["black", "white", "red", "blue", "green", "yellow", "orange", "grey", "gray", "pink", "purple", "brown", "silver", "gold", "neon", "flu", "matte", "gloss"];
            const colorWords = colorLower.split(/[\/\s-]/).filter((w: string) => w.length > 2 && w.toLowerCase() !== 'flu.');
            
            let bestImg = null;
            let bestScore = -1;
            for (const img of p.images) {
              const textToSearch = (img.url + " " + (img.altText || "")).toLowerCase();
              if (colorWords.length > 0 && colorWords.every((w: string) => textToSearch.includes(w))) {
                let penalty = 0;
                for (const c of ALL_COLORS) {
                  if (!colorWords.map((w: string) => w.toLowerCase()).includes(c) && textToSearch.includes(c)) {
                    penalty += 10;
                  }
                }
                const score = 100 - penalty;
                if (score > bestScore) {
                  bestScore = score;
                  bestImg = img;
                }
              }
            }
            if (bestImg) imageUrl = bestImg.url;
          }
          
          let enhancedName = name.trim();
          // Only infer color from image URL if original name is generic placeholder or numeric code
          const isJunkOrCode = !enhancedName ||
            ["standard", "default", "none", "n/a", "na", "-", "--"].includes(enhancedName.toLowerCase()) ||
            /^[A-Z0-9_-]{2,8}$/i.test(enhancedName);
          if (isJunkOrCode && imageUrl) {
            enhancedName = inferRichColorFromUrl(imageUrl, enhancedName);
          }
          
          const swatchMap = (p as any).colorSwatches
            ? ((p as any).colorSwatches instanceof Map
                ? Object.fromEntries((p as any).colorSwatches)
                : (p as any).colorSwatches)
            : {};
          const rawBg = swatchMap[name] || swatchMap[enhancedName] || swatchMap[colorLower];
          const bg = (rawBg && isValidCssSwatch(rawBg)) ? rawBg : parseColorToBackground(enhancedName || name);
          return { name: enhancedName, imageUrl, background: bg };
        });

        // Deduplicate swatches so duplicate color buttons never appear on the card
        const uniqueSwatches: { name: string; imageUrl?: string; background?: string }[] = [];
        const seenNames = new Set<string>();
        const seenVisuals = new Set<string>();

        for (const item of rawList) {
          const norm = item.name.toLowerCase().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim();
          const visualKey = `${item.background}::${item.imageUrl || ''}`;

          if (seenNames.has(norm) || (item.imageUrl && seenVisuals.has(visualKey))) {
            continue;
          }

          seenNames.add(norm);
          if (item.imageUrl) seenVisuals.add(visualKey);
          uniqueSwatches.push(item);
        }

        return uniqueSwatches;
      })(),
    };
  });
  }, [data?.items, activeColorParam, singleFilterSize]);

  if (error) return <div className="text-center py-32 text-red-500 font-bold">Failed to load products</div>;

  return (
    <CatalogModule 
      products={mappedProducts} 
      totalCount={data?.totalCount || 0} 
      isLoading={isLoading && !data}
      isFetching={isFetching}
      categoryNode={finalCategoryNode}
      onPrefetchPage={handlePrefetchPage}
    />
  );
};
