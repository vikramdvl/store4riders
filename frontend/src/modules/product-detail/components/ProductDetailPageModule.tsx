"use client";

import { useParams } from "next/navigation";
import { Suspense, useEffect, useMemo, type ReactNode } from "react";
import { useProductBySlug, useProductKit, useProductUpsell, useProductCrossSell, useProductReviews, IBackendProduct } from "@/core/hooks/useProducts";
import { useCategoryTree } from "@/core/hooks/useCategories";
import { CATEGORY_SLUG_ALIASES } from "@/core/utils/navCategories";
import {
  extractVariantSecondaryOption,
  isMeaningfulVariantValue,
  isVariantColorKey,
  parseConfigurableVariationLabels,
  resolveProductSpecificationsFromTree,
  sortSizes,
} from "@store4riders/shared-utils";
import { ProductDetailModule } from "@/modules/product-detail";
import { extractDescriptionAndFaqs } from "@/core/utils/cleanRichContent";
import { normalizeExternalImageUrl, deduplicateProductImages, getProductThumbnailUrl, getPreferredInStockColor, isUtilityOrInfographicImage } from "@/core/utils/mediaUrlHelper";
import { PDPData, KitProduct } from "@/modules/product-detail/types/product-detail.types";
import { useRecentViewsStore } from "@/stores/useRecentViewsStore";
import { useStoreReviews } from "@/core/hooks/useStoreReviews";
import { useUIStore } from "@/stores/useUIStore";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import ProductDetailLoading from "../../../../app/products/[slug]/loading";
import {
  parseVariations,
  singleColorMap,
  isValidCssSwatch,
  parseColorToBackground,
  inferRichColorFromUrl,
} from "@/core/utils/colorSwatchHelper";

export {
  parseVariations,
  isValidCssSwatch,
  parseColorToBackground,
  inferRichColorFromUrl,
};

/**
 * Helper: Strip HTML tags for clean plain text.
 * Reused for shortDescription display.
 */
const stripHtml = (html: string): string => {
  if (!html) return "";
  return html.replace(/<[^>]*>?/gm, "").replace(/&nbsp;/g, " ").trim();
};

/**
 * Helper: Format price in INR (Indian Rupees).
 */
const formatINR = (amount: number): string => {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

/**
 * Helper: Extract meaningful category name, subcategory name, and slugs.
 * Priority:
 * 1. Explicit backend-resolved category & subCategory fields
 * 2. DB categorySlugs array
 * 3. Legacy Magento magentoCategories string
 */
const extractCategoryInfo = (
  product: IBackendProduct
): { categoryName: string; categorySlug: string; subCategoryName?: string; subCategorySlug?: string } => {
  if (product.category) {
    const { faqs: resolvedFaqs } = extractDescriptionAndFaqs(
    product.description || "",
    product.faqs
  );

  return {
      categoryName: product.category,
      categorySlug: product.categorySlug || product.category.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""),
      subCategoryName: product.subCategory,
      subCategorySlug: product.subCategorySlug,
    };
  }

  let categoryName = "GEAR";
  let categorySlug = "";
  let subCategoryName: string | undefined = undefined;
  let subCategorySlug: string | undefined = undefined;

  if (product.magentoCategories) {
    const firstCat = product.magentoCategories.split(",")[0];
    const token = "__ESC_SLASH__";
    const parts = firstCat
      .replace(/\\\/|\\\//g, token)
      .split("/")
      .map(p => p.replace(new RegExp(token, "g"), "/").trim())
      .filter(p => p && !p.toLowerCase().includes("root"));

    if (parts.length > 0) {
      const lastPart = parts[parts.length - 1]?.trim();
      if (lastPart) {
        categoryName = lastPart.toUpperCase();
      }
    }
  }

  const categorySlugs = (product as any).categorySlugs;
  if (categorySlugs && Array.isArray(categorySlugs) && categorySlugs.length > 0) {
    if (categorySlugs.length >= 2) {
      const leafSlug = categorySlugs[0];
      const parentSlug = categorySlugs[1];
      if (!subCategoryName) {
        subCategorySlug = `${parentSlug}/${leafSlug}`;
        subCategoryName = leafSlug.replace(/-/g, " ").toUpperCase();
      }
      if (categoryName === "GEAR" || !categorySlug) {
        categorySlug = parentSlug;
        categoryName = parentSlug.replace(/-/g, " ").toUpperCase();
      }
    } else {
      const norm = categoryName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
      const matched = categorySlugs.find((s: string) => s === norm || s.includes(norm) || norm.includes(s));
      categorySlug = matched || categorySlugs[categorySlugs.length - 1];
      if (categoryName === "GEAR") {
        categoryName = categorySlug.replace(/-/g, " ").toUpperCase();
      }
    }
  }

  if (!categorySlug && categoryName) {
    categorySlug = categoryName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  }

  const { faqs: resolvedFaqs } = extractDescriptionAndFaqs(
    product.description || "",
    product.faqs
  );

  return { categoryName, categorySlug, subCategoryName, subCategorySlug };
};

const extractCategoryName = (product: IBackendProduct): string => {
  return extractCategoryInfo(product).categoryName;
};

export const normalizeColorKey = (c: string): string => {
  if (!c) return "";
  return c
    .toLowerCase()
    .replace(/\./g, " ")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .trim();
};

const mapToKitProduct = (p: IBackendProduct): KitProduct => {
  const catParts = (p.magentoCategories || "").split(",")[0].split("/");
  const catName = catParts.filter(c => !c.toLowerCase().includes("root")).pop()?.trim() || "GEAR";
  // Resolve price with fallbacks: basePrice â†’ variant prices â†’ specialPrice
  let effectivePrice = p.basePrice || 0;
  if (effectivePrice === 0 && Array.isArray(p.variants) && p.variants.length > 0) {
    const vp = p.variants.map((v: any) => v.price).filter((pr: number) => pr > 0);
    if (vp.length > 0) effectivePrice = Math.min(...vp);
  }
  if (effectivePrice === 0 && p.specialPrice && p.specialPrice > 0) effectivePrice = p.specialPrice;
  const price = (p.specialPrice && p.specialPrice > 0 && effectivePrice > 0 && p.specialPrice < effectivePrice)
    ? p.specialPrice : effectivePrice;
  const imageUrl = getProductThumbnailUrl(p);
  const productUrl = `/${p.slug}`;

  return {
    id: p._id,
    name: p.name,
    category: catName.toUpperCase(),
    priceFormatted: price > 0 ? formatINR(price) : "Contact for Price",
    imageUrl,
    productUrl,
  };
};

const parseVariationsToRawVariants = (variationsStr?: string, parentStockStatus: number = 1) => {
  if (!variationsStr) return [];
  const result: any[] = [];
  const variants = variationsStr.split("|");
  for (const variant of variants) {
    const attrs = variant.split(",");
    let sku = "";
    let price = 0;
    let specialPrice = undefined;
    let stock = parentStockStatus === 0 ? 0 : 1;
    const attributes: Record<string, string> = {};
    
    for (const attr of attrs) {
      const [key, value] = attr.split("=");
      if (!key || !value) continue;
      const k = key.trim().toLowerCase();
      const v = value.trim();
      
      if (k === "sku") {
        sku = v;
      } else if (k === "price" || k === "baseprice") {
        price = parseFloat(v) || 0;
      } else if (k === "special_price" || k === "specialprice") {
        specialPrice = parseFloat(v) || undefined;
      } else if (k === "qty" || k === "quantity" || k === "stock") {
        stock = parseInt(v, 10) || 0;
      } else if (k.includes("color") || k.includes("colour")) {
        attributes["color"] = v;
      } else {
        attributes[k] = v;
      }
    }
    
    if (sku || Object.keys(attributes).length > 0) {
      result.push({
        sku,
        attributes,
        price,
        specialPrice,
        stock,
      });
    }
  }
  return result;
};

/**
 * Maps raw backend product to PDP display data.
 * Separated out so the main component stays clean.
 */
export const mapProductToPDP = (
  product: IBackendProduct,
  kitProducts: KitProduct[],
  upSellProducts: KitProduct[],
  crossSellProducts: KitProduct[],
  reviews: any[],
  storeReviews: any[],
  settings?: any
): PDPData => {
  // Only show real related products from database that actually have a price
  const finalKitProducts = (kitProducts || []).filter(
    (p) => p.priceFormatted && p.priceFormatted !== "Contact for Price"
  );
  
  const finalUpSellProducts = (upSellProducts || []).filter(
    (p) => p.priceFormatted && p.priceFormatted !== "Contact for Price"
  );

  const finalCrossSellProducts = (crossSellProducts || []).filter(
    (p) => p.priceFormatted && p.priceFormatted !== "Contact for Price"
  );

  let rawVariants = product.variants?.map((v: any) => ({
    sku: v.sku,
    price: v.price,
    specialPrice: v.specialPrice,
    stock: v.stock,
    ...(v.status ? { status: v.status } : {}),
    attributes: v.attributes instanceof Map ? Object.fromEntries(v.attributes) : (v.attributes || {}),
    imageUrl: v.imageUrl
  }));

  if ((!rawVariants || rawVariants.length === 0) && product.configurableVariations) {
    rawVariants = parseVariationsToRawVariants(product.configurableVariations, product.stockStatus ?? 1);
  }

  // Pre-process variants to enhance simple color names if image URL has rich color names
  if (rawVariants && rawVariants.length > 0) {
    rawVariants.forEach((v: any) => {
      const colorKey = Object.keys(v.attributes).find(k => k.toLowerCase().includes('color') || k.toLowerCase().includes('colour'));
      const vColor = colorKey ? String(v.attributes[colorKey]).trim() : "";

      // 1. Resolve image from product.colorImages if available
      if (!v.imageUrl && vColor && product.colorImages) {
        const cMap = product.colorImages instanceof Map ? Object.fromEntries(product.colorImages) : product.colorImages;
        const matchedKey = Object.keys(cMap).find(k => k.trim().toLowerCase() === vColor.toLowerCase());
        if (matchedKey && cMap[matchedKey]) {
          v.imageUrl = cMap[matchedKey];
        }
      }

      // SMART MATCHING: If variant is missing an image, guess it from product.images using SKU tokens!
      if (!v.imageUrl && v.sku && product.images && product.images.length > 0) {
        const skuTokens = v.sku.toLowerCase().split(/[-_/\s+]/).filter((t: string) => t.length > 2);
        let bestImg = null;
        let bestScore = 0;
        
        for (const img of product.images) {
          const urlLower = img.url.toLowerCase();
          let score = 0;
          for (const token of skuTokens) {
            if (urlLower.includes(token)) {
              score += token.length;
            }
          }
          if (score > bestScore) {
            bestScore = score;
            bestImg = img;
          }
        }
        
        if (bestImg && bestScore > 3) {
          v.imageUrl = bestImg.url;
        }
      }

      if (colorKey && v.imageUrl) {
        const originalColor = String(v.attributes[colorKey]).trim();
        // Accurate database attribute is the Single Source of Truth.
        // Only infer from image URL if original name is a generic placeholder or internal code.
        const isJunkOrCode =
          !originalColor ||
          ["standard", "default", "none", "n/a", "na", "-", "--"].includes(originalColor.toLowerCase()) ||
          /^[A-Z0-9_-]{2,8}$/i.test(originalColor);
        if (isJunkOrCode) {
          const richColor = inferRichColorFromUrl(v.imageUrl, originalColor);
          if (richColor && richColor !== originalColor) {
            v.attributes[colorKey] = richColor;
          }
        }
      }
    });
  }

  let base = product.basePrice;
  let special = product.specialPrice;

  // Fallback 1: If base is 0, get lowest price from rawVariants
  if (!base && rawVariants && rawVariants.length > 0) {
    const variantPrices = rawVariants
      .map((v: any) => v.price)
      .filter((p: number) => p > 0);
    if (variantPrices.length > 0) {
      base = Math.min(...variantPrices);
    }
  }

  // Fallback 1b: If parent has no specialPrice, check variant specialPrices
  if (!special && rawVariants && rawVariants.length > 0) {
    const variantSpecials = rawVariants
      .map((v: any) => v.specialPrice)
      .filter((p: number | undefined) => p && p > 0);
    if (variantSpecials.length > 0) {
      special = Math.min(...(variantSpecials as number[]));
    }
  }

  // Fallback 2: If base is still 0 but specialPrice exists, use specialPrice as the display price
  if (!base && special && special > 0) {
    base = special;
    special = undefined;
  }

  // Fallback 3: If STILL 0, try to extract price from metaTitle (Legacy Magento fallback)
  if (!base && product.metaTitle) {
    const match = product.metaTitle.match(/(?:rs\.?|inr|â‚¹)\s*([0-9,]+)/i);
    if (match && match[1]) {
      const parsed = parseFloat(match[1].replace(/,/g, ""));
      if (parsed > 0) {
        base = parsed;
      }
    }
  }

  const hasDiscount = special && special > 0 && base > 0 && special < base;
  const displayPrice = hasDiscount ? special! : base;
  const priceFormatted = displayPrice > 0 ? formatINR(displayPrice) : "Contact for Price";
  const originalPriceFormatted = hasDiscount ? formatINR(base) : undefined;
  const discountBadge = hasDiscount
    ? `${Math.round(((base - special!) / base) * 100)}%`
    : undefined;

  let colorNames: string[] = [];
  let sizes: string[] = [];
  let sizeLabel = "SIZE";

  const variationLabelsStr = (product as any).configurableVariationLabels as string | undefined;
  const parsedLabelMap = parseConfigurableVariationLabels(variationLabelsStr);
  for (const [k, lbl] of Object.entries(parsedLabelMap)) {
    if (!isVariantColorKey(k) && lbl) {
      sizeLabel = lbl.toUpperCase();
      break;
    }
  }

  // Prefer extracting from rawVariants
  const colorSet = new Set<string>();
  const sizeSet = new Set<string>();
  const isJunkVariantVal = (val?: string) => !isMeaningfulVariantValue(val);

  const hasColor = (set: Set<string>, candidate: string) => {
    const normCand = normalizeColorKey(candidate);
    return Array.from(set).some((c) => normalizeColorKey(c) === normCand);
  };

  if (rawVariants && rawVariants.length > 0) {
    rawVariants.forEach((variant: any) => {
      if (variant.attributes) {
        Object.entries(variant.attributes).forEach(([key, value]) => {
          const v = String(value).trim();
          if (!v || isJunkVariantVal(v)) return;
          if (isVariantColorKey(key) && !hasColor(colorSet, v)) {
            colorSet.add(v);
          }
        });

        const secondaryOpt = extractVariantSecondaryOption(variant.attributes, variationLabelsStr);
        if (secondaryOpt && isMeaningfulVariantValue(secondaryOpt.value)) {
          sizeSet.add(secondaryOpt.value);
          if (sizeLabel === "SIZE" && secondaryOpt.label !== "SIZE") {
            sizeLabel = secondaryOpt.label;
          }
        }
      }
    });
  } else {
    // Fallback to parsing the legacy Magento string
    const parsed = parseVariations(product.configurableVariations, variationLabelsStr);
    parsed.colors.forEach(c => { if (c && !isJunkVariantVal(c) && !hasColor(colorSet, c)) colorSet.add(c); });
    parsed.sizes.forEach(s => { if (s && !isJunkVariantVal(s)) sizeSet.add(s); });
    sizeLabel = parsed.sizeLabel || sizeLabel;
  }

  // Add colors from colorImages map if any exist that weren't in variants
  if (product.colorImages) {
    const cMap = product.colorImages instanceof Map ? Object.fromEntries(product.colorImages) : product.colorImages;
    Object.keys(cMap).forEach(color => {
      if (!hasColor(colorSet, color)) colorSet.add(color);
    });
  }
  
  // Add colors inferred from product images ONLY if no colors were found in variants or colorImages
  if (colorSet.size === 0 && product.images && Array.isArray(product.images)) {
    product.images.forEach(img => {
      const alt = img.altText || "";
      const match = alt.match(/-(?:\s*)(.+)$/);
      if (match) {
        const inferredColor = match[1].trim();
        if (!hasColor(colorSet, inferredColor) && (inferredColor.includes("/") || Object.keys(singleColorMap).includes(inferredColor.toLowerCase()))) {
          colorSet.add(inferredColor);
        }
      }
    });
  }

  colorNames = Array.from(colorSet).filter(c => !isJunkVariantVal(c));
  sizes = sortSizes(Array.from(sizeSet).filter(s => !isJunkVariantVal(s)));

  // 1. Collect all images for the product
  const rawGalleryImages: any[] = [];

  // Ensure genuine product thumbnail is included as the primary candidate
  const prodThumb = (product as any).thumbnail;
  if (
    prodThumb &&
    typeof prodThumb === "string" &&
    prodThumb !== "/no-image.svg" &&
    !isUtilityOrInfographicImage(prodThumb)
  ) {
    const cleanThumb = normalizeExternalImageUrl(prodThumb);
    rawGalleryImages.push({
      url: cleanThumb,
      altText: product.name,
    });
  }

  if (product.images?.length > 0) {
    product.images.forEach((img) => {
      if (img?.url && img.url !== "/no-image.svg") {
        const cleanUrl = normalizeExternalImageUrl(img.url);
        if (!rawGalleryImages.some((existing) => existing.url === cleanUrl)) {
          rawGalleryImages.push({
            url: cleanUrl,
            altText: img.altText || product.name,
          });
        }
      }
    });
  }

  // 2. Add colorImages if any exist that weren't already represented
  if (product.colorImages) {
    const cMap = product.colorImages instanceof Map ? Object.fromEntries(product.colorImages) : product.colorImages;
    Object.entries(cMap).forEach(([color, url]) => {
      if (typeof url === "string" && url && url !== "/no-image.svg") {
        rawGalleryImages.push({
          url: normalizeExternalImageUrl(url),
          altText: `${product.name} - ${color}`,
        });
      }
    });
  }

  // 2b. Add variant images if any exist that weren't already represented
  if (rawVariants && rawVariants.length > 0) {
    rawVariants.forEach((v: any) => {
      const vUrl = v.imageUrl || v.images?.[0]?.url;
      const vColor = v.attributes?.color || v.attributes?.colour;
      if (vUrl && vUrl !== "/no-image.svg") {
        const cleanUrl = normalizeExternalImageUrl(vUrl);
        const alreadyIn = rawGalleryImages.some((img) => img.url === cleanUrl);
        if (!alreadyIn) {
          rawGalleryImages.push({
            url: cleanUrl,
            altText: vColor ? `${product.name} - ${vColor}` : (v.altText || product.name),
          });
        }
      }
    });
  }

  // 3. Deduplicate images by (color, angle) and sequence angles 1, 2, 3...
  let gallery = rawGalleryImages.length > 0 
    ? deduplicateProductImages(rawGalleryImages, colorNames, product.name)
    : [{ url: "/no-image.svg", altText: "Placeholder", angle: 1 }];

  // Keep Primary Image (Photo #1 / product.images[0]) as the initial gallery hero
  const primaryUrl = product.images?.[0]?.url ? normalizeExternalImageUrl(product.images[0].url) : null;
  if (primaryUrl && gallery.length > 1) {
    const primaryIdx = gallery.findIndex((img) => img.url === primaryUrl);
    if (primaryIdx > 0) {
      const [primaryImg] = gallery.splice(primaryIdx, 1);
      if (primaryImg) {
        gallery.unshift(primaryImg);
      }
    }
  }

  const rawMappedColors = colorNames.length > 0
    ? colorNames.map(name => {
        let imgUrl: string | undefined = undefined;
        if (product.colorImages) {
          const cMap = product.colorImages instanceof Map ? Object.fromEntries(product.colorImages) : product.colorImages;
          const matchKey = Object.keys(cMap).find(k => normalizeColorKey(k) === normalizeColorKey(name));
          if (matchKey && cMap[matchKey]) imgUrl = cMap[matchKey];
        }
        if (!imgUrl && rawVariants) {
          const v = rawVariants.find((rv: any) => {
            const vc = rv.attributes?.color || rv.attributes?.colour;
            return vc && normalizeColorKey(String(vc)) === normalizeColorKey(name) && rv.imageUrl;
          });
          if (v) imgUrl = v.imageUrl;
        }
        if (!imgUrl) {
          const matched = getProductThumbnailUrl(product, name);
          if (matched && matched !== "/no-image.svg") {
            imgUrl = matched;
          }
        }
        if (imgUrl) imgUrl = normalizeExternalImageUrl(imgUrl);
        const swatchMap = (product as any).colorSwatches
          ? ((product as any).colorSwatches instanceof Map
              ? Object.fromEntries((product as any).colorSwatches)
              : (product as any).colorSwatches)
          : {};
        let swatchBg = swatchMap[name] || swatchMap[normalizeColorKey(name)];
        if (swatchBg && swatchBg.includes(",") && !swatchBg.includes("gradient")) {
          const parts = swatchBg.split(",").map((s: string) => s.trim());
          if (parts.length === 2) {
            swatchBg = `linear-gradient(135deg, ${parts[0]} 0%, ${parts[0]} 49.5%, ${parts[1]} 50.5%, ${parts[1]} 100%)`;
          } else if (parts.length === 3) {
            swatchBg = `linear-gradient(135deg, ${parts[0]} 0%, ${parts[0]} 32.8%, ${parts[1]} 33.3%, ${parts[1]} 66.1%, ${parts[2]} 66.6%, ${parts[2]} 100%)`;
          } else if (parts.length >= 4) {
            const step = 100 / parts.length;
            const stops = parts.map((h: string, i: number) => {
              const start = (i * step).toFixed(1);
              const end = ((i + 1) * step).toFixed(1);
              return `${h} ${start}%, ${h} ${end}%`;
            }).join(", ");
            swatchBg = `linear-gradient(135deg, ${stops})`;
          }
        }
        const finalBg = (swatchBg && isValidCssSwatch(swatchBg)) ? swatchBg : parseColorToBackground(name);
        const { faqs: resolvedFaqs } = extractDescriptionAndFaqs(
    product.description || "",
    product.faqs
  );

  return {
          name,
          background: finalBg,
          imageUrl: imgUrl,
        };
      })
    : []; // Hide color selector entirely if no colors are found instead of guessing 'Standard'

  // Deduplicate colors so no two identical names or exact visuals render twice
  const mappedColors = (() => {
    if (rawMappedColors.length === 0) return [];
    const seenNames = new Set<string>();
    const seenVisuals = new Set<string>();
    const result: typeof rawMappedColors = [];

    for (const c of rawMappedColors) {
      const norm = normalizeColorKey(c.name);
      const visualKey = `${c.background}::${c.imageUrl || ""}`;
      if (seenNames.has(norm) || (c.imageUrl && seenVisuals.has(visualKey))) {
        continue;
      }
      seenNames.add(norm);
      if (c.imageUrl) seenVisuals.add(visualKey);
      result.push(c);
    }
    return result;
  })();

  const avgRating = reviews && reviews.length > 0 
    ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length 
    : (Number(product.avgRating) || 0);



  // Determine free shipping eligibility strictly based on Admin Settings and Product attributes
  const rawShipCost = product.attributes instanceof Map
    ? product.attributes.get("ship_cost")
    : (product.attributes as any)?.ship_cost;
  const numShipCost = Number(rawShipCost) || 0;
  const resolvedShippingFee =
    Number((product as any).shippingFee) ||
    Number((product as any).shipping_charge) ||
    Number((product as any).shippingCost) ||
    numShipCost ||
    0;
  const hasShippingCharge = resolvedShippingFee > 0;
  
  const adminFreeThreshold = settings?.freeShippingThreshold ? Number(settings.freeShippingThreshold) : 0;

  // Free shipping applies if:
  // 1) Product has explicit isFreeShipping: true (and no heavy item surcharge)
  // OR
  // 2) Admin configured freeShippingThreshold (> 0) AND displayPrice >= adminFreeThreshold
  // If admin has not configured a threshold (or set to 0), it is not automatically free.
  const isFreeShipping = hasShippingCharge 
    ? false 
    : (Boolean(product.isFreeShipping) || (adminFreeThreshold > 0 && displayPrice >= adminFreeThreshold));

  const rawBrand = product.brand || (product.attributes && ((product.attributes as any).brand || (product.attributes as any).Brand)) || "";
  const brand = typeof rawBrand === "string" ? rawBrand.trim() : "";
  const brandSlug = product.brandSlug || (brand ? brand.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") : undefined);
  const brandLogo = product.brandLogo;

  const catInfo = extractCategoryInfo(product);
  const category = (product as any).category || catInfo.categoryName || "";
  const categorySlug = (product as any).categorySlug || catInfo.categorySlug || "";
  const subCategory = (product as any).subCategory || catInfo.subCategoryName || undefined;
  const subCategorySlug = (product as any).subCategorySlug || catInfo.subCategorySlug || undefined;
  const categoryHierarchy = (product as any).categoryHierarchy || [];

  const { faqs: resolvedFaqs } = extractDescriptionAndFaqs(
    product.description || "",
    product.faqs
  );

  return {
    id: product._id,
    slug: product.slug,
    brand: brand || undefined,
    brandSlug,
    brandLogo,
    category,
    categorySlug,
    subCategory,
    subCategorySlug,
    categoryHierarchy,
    name: product.name,
    sku: product.sku,
    productType: product.productType,
    price: displayPrice,
    originalPrice: hasDiscount ? base : undefined,
    variantsByColor: (product as any).variantsByColor || {},
    rating: avgRating,
    reviewCount: reviews && reviews.length > 0 ? reviews.length : (Number(product.reviewCount) || 0),
    originalPriceFormatted,
    discountBadge,
    priceFormatted,
    shortDescription: product.shortDescription || (product as any).short_description || "",
    fullDescription: product.description || "",
    sizeChart: (() => {
      if (product.sizeChart) return product.sizeChart;
      if (product.size_chart) return product.size_chart;
      if (product.attributes && typeof product.attributes === "object") {
        for (const [k, v] of Object.entries(product.attributes)) {
          const lowerK = k.toLowerCase();
          if (lowerK.startsWith("size_chart") || lowerK.startsWith("sizechart")) {
            if (typeof v === "string" && v.trim()) return v.trim();
          }
        }
      }
      return undefined;
    })(),
    images: gallery,
    colorImages: product.colorImages instanceof Map ? Object.fromEntries(product.colorImages) : (product.colorImages || {}),
    colorSwatches: (product as any).colorSwatches || {},
    colors: mappedColors,
    sizes: sizes.length > 0 ? sizes : [],
    sizeLabel,
    ...(variationLabelsStr ? { configurableVariationLabels: variationLabelsStr } : {}),
    kitProducts: finalKitProducts,
    storeReviews: storeReviews || [],
    productReviews: reviews || [],
    upSellProducts: finalUpSellProducts,
    crossSellProducts: finalCrossSellProducts,
    rawVariants,
    isFreeShipping,
    shippingFee: resolvedShippingFee > 0 ? resolvedShippingFee : undefined,
    taxClassName: (product as any).taxClassName,
    stockStatus: product.stockStatus ?? 1,
    qty: typeof (product as any).qty === "number" ? (product as any).qty : undefined,
    minCartQty: typeof product.minCartQty === "number" && product.minCartQty >= 1 ? product.minCartQty : undefined,
    maxCartQty: typeof product.maxCartQty === "number" && product.maxCartQty >= 1 ? product.maxCartQty : undefined,
    allowBackorders: product.allowBackorders ?? false,
    weight: product.weight,
    videoUrl: product.videoUrl,
    attributes: product.attributes instanceof Map ? Object.fromEntries(product.attributes) : (product.attributes || {}),
    categorySpecTemplate: product.categorySpecTemplate,
    specifications: product.specifications,
    faqs: resolvedFaqs,
    customSpecs: Array.isArray((product as any).customSpecs) ? (product as any).customSpecs : [],
  };
};

interface ProductDetailPageModuleProps {
  slug?: string;
  initialProduct?: IBackendProduct | null;
  initialKitProducts?: IBackendProduct[] | null;
  initialUpsellProducts?: IBackendProduct[] | null;
  serverFullDescription?: ReactNode;
  initialColorQuery?: string;
  initialSizeQuery?: string;
}

export const ProductDetailPageModule = ({
  slug: propSlug,
  initialProduct,
  initialKitProducts,
  initialUpsellProducts,
  serverFullDescription,
  initialColorQuery,
  initialSizeQuery,
}: ProductDetailPageModuleProps = {}) => {
  const params = useParams();
  const rawCatSlug = params?.categorySlug;
  const lastCatSlug = Array.isArray(rawCatSlug)
    ? rawCatSlug[rawCatSlug.length - 1]
    : typeof rawCatSlug === "string"
    ? rawCatSlug
    : "";
  const slug = propSlug || (params?.slug as string) || lastCatSlug || "";

  const { data: product, isLoading, error } = useProductBySlug(slug, initialProduct || undefined);

  const hasBackendSpecTemplate = Boolean(
    Array.isArray(product?.categorySpecTemplate) && product.categorySpecTemplate.length > 0
  );
  const hasBackendSpecifications = Array.isArray(product?.specifications);
  const needsClientTreeResolution = Boolean(
    product && !hasBackendSpecTemplate && !hasBackendSpecifications
  );
  const needsClientSpecEnrichment = Boolean(
    product &&
      (needsClientTreeResolution ||
        (hasBackendSpecTemplate && (!hasBackendSpecifications || product!.specifications!.length <= 1)))
  );
  const { data: categoryTree = [] } = useCategoryTree({ enabled: needsClientTreeResolution });

  // These queries fire in PARALLEL once product is available (not waterfall).
  // They won't block the page from rendering â€” the page shows immediately
  // with the main product data, and these sections fill in when ready.
  const upsellSkus = product?.upsellSkus || [];
  const productId = product?._id || "";
  const { data: settings } = usePublicSettings();

  // Smart recommendations (Kit, Upsell & Cross-sell) — skip API calls if product has no SKUs configured
  const hasRelatedSkus = Boolean(
    Array.isArray(product?.relatedSkus) && product.relatedSkus.some((s) => Boolean(s?.trim()))
  );
  const hasUpsellSkus = Boolean(
    Array.isArray(product?.upsellSkus) && product.upsellSkus.some((s) => Boolean(s?.trim()))
  );
  const hasCrossSellSkus = Boolean(
    Array.isArray((product as any)?.crosssellSkus) &&
      (product as any).crosssellSkus.some((s: string) => Boolean(s?.trim()))
  );

  const { data: kitProducts } = useProductKit(slug, hasRelatedSkus, initialKitProducts || undefined);
  const { data: upsellProducts } = useProductUpsell(slug, hasUpsellSkus, initialUpsellProducts || undefined);
  const { data: crossSellProducts } = useProductCrossSell(slug, hasCrossSellSkus);
  const { data: reviewsData } = useProductReviews(productId);
  const homepageReviewIds = useUIStore((state) => state.homepageReviewIds);
  const { data: storeReviewsData, fetchNextPage, hasNextPage, isFetchingNextPage } = useStoreReviews({
    random: true,
    limit: 10,
    excludeIds: homepageReviewIds,
  });

  const addRecentView = useRecentViewsStore((state) => state.addRecentView);

  useEffect(() => {
    if (product) {
      // Do not add out-of-stock products to recently viewed
      const hasStock = Boolean(
        product.allowBackorders === true ||
        (Array.isArray(product.variants) && product.variants.some((v: any) => (Number(v.stock) || 0) > 0)) ||
        (!product.variants?.length && product.stockStatus !== 0 && (Number((product as any).qty) || 0) > 0)
      );
      if (!hasStock) return;

      let base = product.basePrice || 0;
      let special = product.specialPrice;

      if (!base && product.variants && product.variants.length > 0) {
        const vp = product.variants.map((v: any) => v.price).filter((pr: number) => pr > 0);
        if (vp.length > 0) base = Math.min(...vp);
        if (!special) {
          const vs = product.variants.map((v: any) => v.specialPrice).filter((p: any) => p && p > 0);
          if (vs.length > 0) special = Math.min(...vs);
        }
      }
      if (!base && special && special > 0) {
        base = special;
        special = undefined;
      }
      if (!base && product.metaTitle) {
        const match = product.metaTitle.match(/(?:rs\.?|inr|₹)\s*([0-9,]+)/i);
        if (match && match[1]) {
          base = parseFloat(match[1].replace(/,/g, ""));
        }
      }

      const hasDiscount = special && special > 0 && base > 0 && special < base;
      const finalPrice = (hasDiscount ? special : base) || 0;

      const imageUrl = getProductThumbnailUrl(product);
      const productUrl = `/${product.slug}`;

      const recentRating =
        product.avgRating &&
        Number(product.avgRating) > 0 &&
        (product.reviewCount === undefined || Number(product.reviewCount) > 0)
          ? Number(Number(product.avgRating).toFixed(1))
          : 0;

      addRecentView({
        id: product._id,
        name: product.name,
        category: extractCategoryName(product),
        priceFormatted: finalPrice > 0 ? formatINR(finalPrice) : "Contact for Price",
        imageUrl,
        rating: recentRating,
        productUrl,
      });
    }
  }, [product, addRecentView]);

  const mappedReviews = useMemo(() => {
    return (reviewsData || []).map((r: any) => ({
      id: r._id,
      author: r.userName || (r.userId?.startsWith("guest:") ? "Rider" : "Verified Rider"),
      city: r.city,
      rating: r.rating,
      title: r.title,
      date: r.createdAt ? new Date(r.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "Recently",
      text: r.comment,
      motorcycleModel: r.motorcycleModel,
      helpfulVotes: typeof r.helpfulVotes === "number" ? r.helpfulVotes : 0,
      isVerified: Boolean(r.isVerified === true),
      adminReply: r.adminReply,
      repliedAt: r.repliedAt,
    }));
  }, [reviewsData]);

  const mappedProduct = useMemo(() => {
    if (!product) return null;
    const mapped = mapProductToPDP(
      product,
      (kitProducts || []).map(mapToKitProduct),
      (upsellProducts || []).map(mapToKitProduct),
      (crossSellProducts || []).map(mapToKitProduct),
      mappedReviews,
      storeReviewsData?.pages.flatMap((p) => p.data) || [],
      settings
    );

    if (needsClientSpecEnrichment) {
      const resolved = resolveProductSpecificationsFromTree(
        needsClientTreeResolution ? categoryTree : [],
        {
          ...product,
          category: mapped.category,
          categorySlug: mapped.categorySlug,
          subCategory: mapped.subCategory,
          subCategorySlug: mapped.subCategorySlug,
        },
        CATEGORY_SLUG_ALIASES
      );
      mapped.categorySpecTemplate = resolved.categorySpecTemplate;
      mapped.specifications = resolved.specifications;
    }

    return mapped;
  }, [
    product,
    kitProducts,
    upsellProducts,
    crossSellProducts,
    mappedReviews,
    storeReviewsData,
    settings,
    needsClientSpecEnrichment,
    needsClientTreeResolution,
    categoryTree,
  ]);

  const isUnpublishedProduct =
    typeof (product as any)?.status === "string" &&
    ["draft", "archived"].includes((product as any).status.trim().toLowerCase());

  if (isLoading) {
    return <ProductDetailLoading />;
  }

  if (error || !product || isUnpublishedProduct || !mappedProduct) {
    return <div className="text-center py-32 text-red-500 font-bold">Product not found</div>;
  }

    return (
      <ProductDetailModule
        product={mappedProduct}
        serverFullDescription={serverFullDescription}
        initialColorQuery={initialColorQuery}
        initialSizeQuery={initialSizeQuery}
      />
    );
};
