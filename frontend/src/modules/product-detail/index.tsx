"use client";

import React, { Suspense, useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { useCartStore } from "@/stores/useCartStore";
import { useRecentViewsStore } from "@/stores/useRecentViewsStore";
import { useUIStore } from "@/stores/useUIStore";
import TopBanner from "@/modules/homepage/components/TopBanner";
import Navbar from "@/modules/homepage/components/Navbar";
import Footer from "@/modules/homepage/components/Footer";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { resolveProductBreadcrumbs } from "@/core/utils/navCategories";
import { ProductDetailProps } from "./types/product-detail.types";
import { ProductGallery } from "./components/ProductGallery";
import { normalizeColorKey } from "./components/ProductDetailPageModule";
import { detectImageColor, getPreferredInStockColor, getProductThumbnailUrl, isUtilityOrInfographicImage } from "@/core/utils/mediaUrlHelper";
import { ProductInfo } from "./components/ProductInfo";
import { DetailAndReviews, CustomerReviews } from "./components/DetailAndReviews";
import { StickyFooterBar } from "./components/StickyFooterBar";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import {
  extractVariantColorFromAttributes,
  extractVariantSecondaryOption,
  isMeaningfulVariantValue,
  resolveOrderQuantityBounds,
} from "@store4riders/shared-utils";
import { resolveActiveProductPricing } from "./utils/variantPricing";
import { trackViewItem } from "@/core/utils/analytics";

// Lazy-load secondary below-fold/optional components — keep DetailAndReviews & CustomerReviews SSR-rendered for SEO
const CompleteKitSlider = dynamic(() => import("./components/CompleteKitSlider").then(m => ({ default: m.CompleteKitSlider })), { ssr: false });
const StoreReviews = dynamic(() => import("./components/StoreReviews").then(m => ({ default: m.StoreReviews })), { ssr: false });
const UpSellProducts = dynamic(() => import("./components/UpSellProducts").then(m => ({ default: m.UpSellProducts })), { ssr: false });

const isStandardAttrVal = (val?: string) => !isMeaningfulVariantValue(val);

const extractSizeFromAttrs = (
  attrs: Record<string, any>,
  variationLabels?: Record<string, string> | string
): string => extractVariantSecondaryOption(attrs, variationLabels)?.value || "";

const extractColorFromAttrs = (attrs: Record<string, any>): string =>
  extractVariantColorFromAttributes(attrs);

const isVariantPurchasable = (variant: any): boolean => Boolean(variant);

const effectiveVariantStock = (variant: any): number =>
  Math.max(0, Number(variant?.stock) || 0);

export const getDisabledSizesForColor = (product: any, color: string): string[] => {
  if (!product?.rawVariants || product.rawVariants.length === 0) return [];
  if (product.allowBackorders) return [];
  const validSizesForColor = new Set<string>();

  product.rawVariants.forEach((v: any) => {
    const attrs = v.attributes || {};
    const colStr = extractColorFromAttrs(attrs);
    const isColStandard = isStandardAttrVal(colStr);

    if (!color || isColStandard || normalizeColorKey(colStr) === normalizeColorKey(color)) {
      if (isVariantPurchasable(v) && ((Number(v.stock) || 0) > 0 || product.allowBackorders)) {
        const sz = extractSizeFromAttrs(attrs, product.configurableVariationLabels);
        if (sz) validSizesForColor.add(sz.toLowerCase());
      }
    }
  });

  if (validSizesForColor.size === 0) {
    const hasAnyStock = product.rawVariants.some(
      (v: any) => isVariantPurchasable(v) && ((Number(v.stock) || 0) > 0 || product.allowBackorders)
    );
    if (!hasAnyStock) return product.sizes || [];
    return [];
  }

  return (product.sizes || []).filter((s: string) => !validSizesForColor.has(s.trim().toLowerCase()));
};

export const getDisabledColorsForSize = (
  product: any,
  selectedColor: string,
  selectedSize: string
): string[] => {
  if (!product?.rawVariants || product.rawVariants.length === 0) return [];
  if (product.allowBackorders) return [];

  const globallyValidColors = new Set<string>();
  const validColorsForSize = new Set<string>();
  const normSelectedSize = (selectedSize || "").trim().toLowerCase();

  product.rawVariants.forEach((v: any) => {
    if (!isVariantPurchasable(v) || !((Number(v.stock) || 0) > 0 || product.allowBackorders)) {
      return;
    }
    const attrs = v.attributes || {};
    const colStr = extractColorFromAttrs(attrs);
    if (!colStr) return;

    const normCol = normalizeColorKey(colStr);
    globallyValidColors.add(normCol);

    if (normSelectedSize && !selectedColor) {
      const szStr = extractSizeFromAttrs(attrs, product.configurableVariationLabels);
      if (isStandardAttrVal(szStr) || szStr.trim().toLowerCase() === normSelectedSize) {
        validColorsForSize.add(normCol);
      }
    }
  });

  if (globallyValidColors.size === 0) return [];

  // When the user picks a size before selecting a color, disable colors that have that size sold out
  // without trapping users who already selected a color and want to switch colors.
  const activePool =
    normSelectedSize && !selectedColor && validColorsForSize.size > 0
      ? validColorsForSize
      : globallyValidColors;

  return (product.colors || [])
    .map((c: any) => c.name)
    .filter((c: string) => !activePool.has(normalizeColorKey(c)));
};

const resolveProductImageForSelection = (product: any, color?: string, variant?: any): string | undefined => {
  let variantImageUrl: string | undefined = variant?.imageUrl || variant?.images?.[0]?.url;

  if (!variantImageUrl && color) {
    const colorObj = product.colors?.find(
      (c: any) => c.name.trim().toLowerCase() === color.trim().toLowerCase()
    );
    if (colorObj?.imageUrl) {
      variantImageUrl = colorObj.imageUrl;
    }

    if (!variantImageUrl && product.colorImages) {
      const cMap = product.colorImages instanceof Map
        ? Object.fromEntries(product.colorImages)
        : product.colorImages;
      const matchKey = Object.keys(cMap).find(
        (k) => k.trim().toLowerCase() === color.trim().toLowerCase()
      );
      if (matchKey && cMap[matchKey]) {
        variantImageUrl = cMap[matchKey];
      }
    }

    if (!variantImageUrl && product.images && product.images.length > 0) {
      const normColor = color.trim().toLowerCase();
      const knownColors = (product.colors || []).map((c: any) => c.name);
      // Pass 1: exact detected/alt color match (prevents "black" from stealing "black/flu green")
      const matchingImg =
        product.images.find((img: any) => {
          const detected = (img.detectedColor || detectImageColor(img, knownColors) || "").trim().toLowerCase();
          if (detected && detected === normColor) return true;
          const alt = (img.altText || "").toLowerCase().trim();
          const altColorPart = alt.includes(" - ") ? alt.split(" - ").pop()?.trim() || "" : "";
          return Boolean(altColorPart && altColorPart === normColor);
        }) ||
        product.images.find((img: any) => {
          const alt = (img.altText || "").toLowerCase();
          const url = (img.url || "").toLowerCase();
          if (!normColor.includes("/") && (alt.includes(`${normColor}/`) || alt.includes(`/${normColor}`))) {
            return false;
          }
          return alt.split(/[-_/\s]+/).includes(normColor) || url.includes(normColor);
        }) ||
        product.images.find((img: any) => {
          const alt = (img.altText || "").toLowerCase();
          const url = (img.url || "").toLowerCase();
          return alt.includes(normColor) || url.includes(normColor);
        });
      if (matchingImg?.url) {
        variantImageUrl = matchingImg.url;
      }
    }
  }

  if (!variantImageUrl && product.images && product.images.length > 0) {
    variantImageUrl = product.images[0]?.url;
  }

  // Fallback for edge cases where parent has no images / product.images is missing or empty
  if (!variantImageUrl) {
    variantImageUrl = getProductThumbnailUrl(product, color || undefined);
  }

  return variantImageUrl;
};

export const resolveProductInitialColor = (product: any, colorQuery?: string | null, sizeQuery?: string | null): string => {
  if (colorQuery && product.colors?.length > 0) {
    // Prefer colors that actually have in-stock variants when matching color query
    let candidateColors = product.colors;
    if (Array.isArray(product.rawVariants) && product.rawVariants.length > 0 && !product.allowBackorders) {
      const inStockColorKeys = new Set<string>();
      for (const v of product.rawVariants) {
        if ((Number(v?.stock) || 0) > 0) {
          const col = extractColorFromAttrs(v?.attributes || {});
          if (col) inStockColorKeys.add(normalizeColorKey(col));
        }
      }
      if (inStockColorKeys.size > 0) {
        const inStockPool = product.colors.filter((c: any) => inStockColorKeys.has(normalizeColorKey(c.name)));
        if (inStockPool.length > 0) {
          candidateColors = inStockPool;
        }
      }
    }

    const matchInPool = (pool: any[]) => {
      const normQuery = normalizeColorKey(colorQuery);
      const exactMatch = pool.find((c: any) => normalizeColorKey(c.name) === normQuery);
      if (exactMatch) return exactMatch.name;
      const partialMatch = pool.find((c: any) => {
        const normC = normalizeColorKey(c.name);
        return normC.includes(normQuery) || normQuery.includes(normC);
      });
      if (partialMatch) return partialMatch.name;

      // Fuzzy token match (e.g. "Gloss Red" vs "Red", "Black/Red" vs "Red/Black")
      const queryTokens = normQuery.split(/[\/\s-]+/).filter((t: string) => t.length > 2);
      if (queryTokens.length > 0) {
        const allTokensMatch = pool.find((c: any) => {
          const normC = normalizeColorKey(c.name);
          return queryTokens.every((qt: string) => normC.includes(qt));
        });
        if (allTokensMatch) return allTokensMatch.name;

        const anyTokenMatch = pool.find((c: any) => {
          const normC = normalizeColorKey(c.name);
          return queryTokens.some((qt: string) => normC.includes(qt));
        });
        if (anyTokenMatch) return anyTokenMatch.name;
      }
      return undefined;
    };

    const matched = matchInPool(candidateColors) || (candidateColors !== product.colors ? matchInPool(product.colors) : undefined);
    if (matched) return matched;
  }

  // If a size filter was specifically applied (?size=M), find a color that has that size in stock
  if (sizeQuery && sizeQuery.trim() && product.colors?.length > 0) {
    const inStockColorName = getPreferredInStockColor(product, sizeQuery.trim());
    if (inStockColorName) {
      const normStock = normalizeColorKey(inStockColorName);
      const match = product.colors.find((c: any) => {
        const normC = normalizeColorKey(c.name);
        return normC === normStock || normC.includes(normStock) || normStock.includes(normC);
      });
      if (match) return match.name;
    }
  }

  // Auto-select ONLY when the product strictly has 1 color option
  if (product.colors?.length === 1) {
    return product.colors[0]?.name || "";
  }

  // Multi-color products: Do NOT auto-select a color on initial load.
  // Display the parent/hero thumbnail and gallery without forced variant selection.
  return "";
};

export const resolveProductInitialSize = (product: any, color: string, sizeQuery?: string | null): string => {
  if (!product.sizes || product.sizes.length === 0) return "";
  const disabled = getDisabledSizesForColor(product, color);
  const isDisabled = (sz: string) =>
    disabled.some((d) => d.trim().toLowerCase() === sz.trim().toLowerCase());

  // 1. Honor explicit single-size filter selection from URL (?size=M) if in stock for this color
  if (sizeQuery && sizeQuery.trim()) {
    const normQuery = sizeQuery.trim().toLowerCase();
    const matched = product.sizes.find((s: string) => s.trim().toLowerCase() === normQuery);
    if (matched && !isDisabled(matched)) {
      return matched;
    }
  }

  // 2. Auto-select only when the product strictly has 1 size option
  if (product.sizes.length === 1) {
    const onlySize = product.sizes[0];
    return onlySize && !isDisabled(onlySize) ? onlySize : "";
  }

  // 3. Multi-size products never auto-select a default size (prevents accidental wrong-size orders)
  return "";
};

export const ProductDetailModule: React.FC<ProductDetailProps> = ({
  product,
  serverFullDescription,
  initialColorQuery,
  initialSizeQuery,
}) => {
  const router = useRouter();
  const { data: publicSettings } = usePublicSettings();
  const colorQuery = initialColorQuery ?? null;
  const sizeQuery = initialSizeQuery ?? null;
  const [selectedColor, setSelectedColor] = useState<string>(() => resolveProductInitialColor(product, colorQuery, sizeQuery));
  const [selectedSize, setSelectedSize] = useState<string>(() => {
    const initialColor = resolveProductInitialColor(product, colorQuery, sizeQuery);
    return resolveProductInitialSize(product, initialColor, sizeQuery);
  });
  const addItem = useCartStore((state) => state.addItem);
  const cartItems = useCartStore((state) => state.items);
  const recentViews = useRecentViewsStore((state) => state.items);
  const setCurrentProductName = useUIStore((state) => state.setCurrentProductName);
  const lastTrackedViewSlugRef = React.useRef<string | null>(null);

  // Track GA4 view_item & Meta ViewContent once per product view
  // Match /feed/facebook.csv `id` & og `product:retailer_item_id` (variant SKU for configurable products)
  useEffect(() => {
    const viewKey = String(product?.slug || product?.id || "");
    if (!viewKey || lastTrackedViewSlugRef.current === viewKey) return;
    lastTrackedViewSlugRef.current = viewKey;
    const rawVars = Array.isArray(product?.rawVariants) ? product.rawVariants : [];
    const enabledVars = rawVars.filter(
      (v) =>
        v &&
        typeof v.sku === "string" &&
        v.sku.trim().length > 0 &&
        (v.status !== "disabled" || Number(v.stock) > 0 || product.allowBackorders === true)
    );
    const matchedInitialVar =
      enabledVars.find((v) => {
        const attrs = v.attributes || {};
        const colStr = extractColorFromAttrs(attrs);
        const szStr = extractSizeFromAttrs(attrs, product.configurableVariationLabels);
        const colorMatch =
          !selectedColor ||
          isStandardAttrVal(colStr) ||
          normalizeColorKey(colStr) === normalizeColorKey(selectedColor);
        const sizeMatch =
          !selectedSize ||
          isStandardAttrVal(szStr) ||
          szStr.toLowerCase() === selectedSize.trim().toLowerCase();
        return colorMatch && sizeMatch && (product.allowBackorders || Number(v.stock) > 0);
      }) ||
      enabledVars.find((v) => Number(v.stock) > 0) ||
      enabledVars[0];
    const variantSku = matchedInitialVar?.sku?.trim();
    const productSku = typeof product.sku === "string" ? product.sku.trim() : "";
    const catalogId = variantSku || productSku || String(product.id || viewKey);
    const contentType: "product" | "product_group" =
      !variantSku && rawVars.length > 0 && productSku ? "product_group" : "product";
    trackViewItem({
      id: catalogId,
      name: product.name,
      category: product.category || undefined,
      price: Number(product.price || 0),
      quantity: 1,
      brand: product.brand || undefined,
      contentType,
    });
  }, [
    product?.slug,
    product?.id,
    product?.sku,
    product?.name,
    product?.brand,
    product?.price,
    product?.category,
    product?.rawVariants,
    product?.allowBackorders,
    product?.configurableVariationLabels,
    selectedColor,
    selectedSize,
  ]);

  // Sync current product name into global UI store for WhatsApp & sticky widgets
  useEffect(() => {
    if (product?.name) {
      setCurrentProductName(product.name);
    }
    return () => {
      setCurrentProductName(null);
    };
  }, [product?.name, setCurrentProductName]);

  // Sync defaults when product, color query, or size query changes
  useEffect(() => {
    const targetColor = resolveProductInitialColor(product, colorQuery, sizeQuery);
    setSelectedColor(targetColor);
    setSelectedSize(resolveProductInitialSize(product, targetColor, sizeQuery));
  }, [product.slug, colorQuery, sizeQuery]);

  // Calculate disabled colors: globally out-of-stock, plus colors sold out for a pre-selected size
  const disabledColors = React.useMemo(
    () => getDisabledColorsForSize(product, selectedColor, selectedSize),
    [product, selectedColor, selectedSize]
  );

  // Calculate disabled sizes for the CURRENTLY selected color based on variant existence AND stock
  const disabledSizes = React.useMemo(
    () => getDisabledSizesForColor(product, selectedColor),
    [selectedColor, product]
  );

  // Keep size valid when user switches color; for multi-size products, clear with an informative notice instead of silently switching sizes
  useEffect(() => {
    if (
      selectedSize &&
      disabledSizes.some(d => d.trim().toLowerCase() === selectedSize.trim().toLowerCase()) &&
      product.sizes.length > 0
    ) {
      if (product.sizes.length === 1) {
        const onlyValid = product.sizes.find(s => !disabledSizes.some(d => d.trim().toLowerCase() === s.trim().toLowerCase()));
        setSelectedSize(onlyValid || "");
      } else {
        const colorContext = selectedColor ? ` in ${selectedColor}` : "";
        toast.info(`Size ${selectedSize} is sold out${colorContext}. Please select an available size.`);
        setSelectedSize("");
      }
    }
  }, [selectedColor, disabledSizes, selectedSize, product.sizes]);

  // Dynamically calculate active price based on selected variants (preferring in-stock variants)
  const matchingVariants = (product.rawVariants || []).filter(v => {
    const attrs = v.attributes || {};
    const colStr = extractColorFromAttrs(attrs);
    const szStr = extractSizeFromAttrs(attrs, product.configurableVariationLabels);

    const isColStandard = isStandardAttrVal(colStr);
    const isSzStandard = isStandardAttrVal(szStr);

    const colorMatch = !selectedColor || isColStandard || normalizeColorKey(colStr) === normalizeColorKey(selectedColor);
    const sizeMatch = !selectedSize || isSzStandard || szStr.toLowerCase() === selectedSize.trim().toLowerCase();

    return colorMatch && sizeMatch;
  });
  const activeVariant =
    matchingVariants.find(v => isVariantPurchasable(v) && (product.allowBackorders || (Number(v.stock) || 0) > 0)) ||
    matchingVariants.find(v => isVariantPurchasable(v)) ||
    matchingVariants[0];

  const isSelectionComplete =
    (!product.colors?.length || Boolean(selectedColor)) &&
    (!product.sizes?.length || Boolean(selectedSize));

  const {
    activePrice,
    activePriceFormatted,
    activeOriginalPriceFormatted,
    activeDiscountBadge,
  } = resolveActiveProductPricing({
    isSelectionComplete,
    activeVariant,
    parentDates: {
      specialPriceFromDate: product.specialPriceFromDate,
      specialPriceToDate: product.specialPriceToDate,
    },
    parentPriceFormatted: product.priceFormatted,
    parentOriginalPriceFormatted: product.originalPriceFormatted,
    parentDiscountBadge: product.discountBadge,
  });

  const activeProductImage = React.useMemo(
    () => resolveProductImageForSelection(product, selectedColor, activeVariant),
    [product, selectedColor, activeVariant]
  );

  // Real-time Free Shipping evaluation strictly based on Admin Settings, shippingFee override, and active variant price
  const adminFreeThreshold = publicSettings?.freeShippingThreshold != null ? Number(publicSettings.freeShippingThreshold) : 0;
  const productShippingFee = Number(product.shippingFee) || Number(product.attributes?.ship_cost) || 0;
  const isFreeShipping = productShippingFee > 0
    ? false
    : (Boolean(product.isFreeShipping) || (adminFreeThreshold > 0 && activePrice >= adminFreeThreshold));

  const findMatchingVariant = (color: string, size: string) => {
    return (
      product.rawVariants?.find((v) => {
        const attrs = v.attributes || {};
        const colStr = extractColorFromAttrs(attrs);
        const szStr = extractSizeFromAttrs(attrs, product.configurableVariationLabels);
        const colorMatch =
          !color ||
          isStandardAttrVal(colStr) ||
          normalizeColorKey(colStr) === normalizeColorKey(color);
        const sizeMatch =
          !size ||
          isStandardAttrVal(szStr) ||
          szStr.toLowerCase() === size.trim().toLowerCase();
        return colorMatch && sizeMatch;
      }) || activeVariant
    );
  };

  const resolveVariantMaxStock = (variant: any): number | null => {
    if (product.allowBackorders) return null;
    if (variant) return effectiveVariantStock(variant);
    if (product.stockStatus === 0) return 0;
    if (typeof product.qty === "number") return Math.max(0, product.qty);
    return null;
  };

  const hasVariants = Boolean(product.rawVariants && product.rawVariants.length > 0);
  const displaySku = isSelectionComplete && activeVariant?.sku?.trim() ? activeVariant.sku.trim() : product.sku;

  const availableStock = React.useMemo<number | null>(() => {
    if (product.allowBackorders) return null;
    if (hasVariants) {
      if (isSelectionComplete && activeVariant) {
        return effectiveVariantStock(activeVariant);
      }
      const matchingPool = (product.rawVariants || []).filter((v) => {
        const attrs = v.attributes || {};
        const colStr = extractColorFromAttrs(attrs);
        const szStr = extractSizeFromAttrs(attrs, product.configurableVariationLabels);
        const colOk = !selectedColor || isStandardAttrVal(colStr) || normalizeColorKey(colStr) === normalizeColorKey(selectedColor);
        const szOk = !selectedSize || isStandardAttrVal(szStr) || szStr.toLowerCase() === selectedSize.trim().toLowerCase();
        return colOk && szOk;
      });
      if (matchingPool.length === 0) return 0;
      return Math.max(...matchingPool.map(effectiveVariantStock));
    }
    if (product.stockStatus === 0) return 0;
    if (typeof product.qty === "number") return Math.max(0, product.qty);
    return null;
  }, [product.allowBackorders, product.rawVariants, product.stockStatus, product.qty, product.configurableVariationLabels, hasVariants, isSelectionComplete, activeVariant, selectedColor, selectedSize]);

  const getCartQuantityForSelection = (color: string, size: string, variantSku?: string): number => {
    const normColor = color.trim().toLowerCase();
    const normSize = size.trim().toLowerCase();
    const normVar = (variantSku || (color || size ? `${color.trim()}-${size.trim()}` : "")).trim().toLowerCase();
    const prodIdLower = String(product.id || "").trim().toLowerCase();
    return cartItems.reduce((sum, item) => {
      const iProdId = String(item.productId || item.product?.id || item.product?._id || "").trim();
      if (iProdId !== String(product.id)) return sum;
      if (normColor || normSize) {
        const iColor = (item.product?.selectedColor || "").trim().toLowerCase();
        const iSize = (item.product?.selectedSize || "").trim().toLowerCase();
        if (iColor || iSize) {
          return iColor === normColor && iSize === normSize ? sum + (item.quantity || 1) : sum;
        }
      }
      const iVar = String(item.variantId || "").trim().toLowerCase();
      if (!normVar) {
        return !iVar || iVar === prodIdLower ? sum + (item.quantity || 1) : sum;
      }
      return iVar === normVar ? sum + (item.quantity || 1) : sum;
    }, 0);
  };

  const existingInCartQty = isSelectionComplete
    ? getCartQuantityForSelection(selectedColor, selectedSize, activeVariant?.sku || (activeVariant as any)?.id)
    : 0;
  const quantityBounds = resolveOrderQuantityBounds({
    stock: availableStock,
    minCartQty: product.minCartQty,
    maxCartQty: product.maxCartQty,
    allowBackorders: product.allowBackorders,
  });
  const effectiveMinAddQty = Math.max(1, quantityBounds.minQty - existingInCartQty);
  const maxAddableQty =
    quantityBounds.maxQty === null ? null : Math.max(0, quantityBounds.maxQty - existingInCartQty);

  const handleAddToCart = (color: string, size: string, requestedQty = 1): boolean => {
    if (product.colors && product.colors.length > 0 && !color) {
      toast.error("Please select a color to continue");
      return false;
    }
    if (product.sizes && product.sizes.length > 0 && !size) {
      toast.error(`Please select a ${product.sizeLabel?.toLowerCase() || "size"} to continue`);
      return false;
    }

    const safeQty = Math.max(1, Math.floor(Number(requestedQty) || 1));
    const hasColor = Boolean(product.colors && product.colors.length > 0 && color);
    const hasSize = Boolean(product.sizes && product.sizes.length > 0 && size);

    const matchingVariant = findMatchingVariant(color, size);
    const variantMaxStock = resolveVariantMaxStock(matchingVariant);
    const variantBounds = resolveOrderQuantityBounds({
      stock: variantMaxStock,
      minCartQty: product.minCartQty,
      maxCartQty: product.maxCartQty,
      allowBackorders: product.allowBackorders,
    });
    const resolvedVariantId =
      matchingVariant?.sku?.trim() ||
      (matchingVariant as any)?.id?.trim() ||
      (hasColor || hasSize ? `${color.trim()}-${size.trim()}` : undefined);
    const alreadyInCart = getCartQuantityForSelection(color, size, resolvedVariantId);

    if (variantBounds.maxQty !== null) {
      if (variantBounds.maxQty <= 0) {
        toast.error("Selected option is currently out of stock");
        return false;
      }
      if (alreadyInCart + safeQty > variantBounds.maxQty) {
        const remaining = Math.max(0, variantBounds.maxQty - alreadyInCart);
        const isOrderLimitCap =
          variantBounds.configuredMaxQty !== null &&
          (variantMaxStock === null || variantBounds.configuredMaxQty <= variantMaxStock);
        toast.error(
          isOrderLimitCap
            ? remaining === 0
              ? `Maximum per-order limit (${variantBounds.maxQty}) already in your cart`
              : `You can add at most ${remaining} more unit${remaining === 1 ? "" : "s"} (limit ${variantBounds.maxQty} per order)`
            : remaining === 0
              ? `Maximum available stock (${variantBounds.maxQty}) already in your cart`
              : `Only ${remaining} more unit${remaining === 1 ? "" : "s"} available in stock`
        );
        return false;
      }
    }

    if (alreadyInCart + safeQty < variantBounds.minQty) {
      toast.error(`Minimum order quantity is ${variantBounds.minQty} units`);
      return false;
    }

    const variantImageUrl = resolveProductImageForSelection(product, color, matchingVariant);

    const reorderedImages = variantImageUrl
      ? [
          { url: variantImageUrl, altText: `${product.name} - ${color || ""}` },
          ...(product.images || []).filter((img) => img.url !== variantImageUrl),
        ]
      : product.images;

    addItem({
      id: crypto.randomUUID(),
      productId: product.id,
      sku: matchingVariant?.sku?.trim() || product.sku?.trim() || undefined,
      quantity: safeQty,
      price: activePrice,
      variantId: resolvedVariantId,
      image: variantImageUrl,
      product: {
        _id: product.id,
        id: product.id,
        sku: product.sku,
        name: product.name,
        basePrice: activePrice,
        price: activePrice,
        image: variantImageUrl,
        images: reorderedImages,
        slug: product.slug,
        brand: product.brand,
        categorySlug: product.categorySlug,
        subCategorySlug: product.subCategorySlug,
        categorySlugs: [product.categorySlug, product.subCategorySlug].filter(Boolean),
        selectedColor: hasColor ? color.trim() : undefined,
        selectedSize: hasSize ? size.trim() : undefined,
        maxStock: variantMaxStock ?? undefined,
        minCartQty: product.minCartQty,
        maxCartQty: product.maxCartQty,
        isFreeShipping: isFreeShipping,
        shippingFee: productShippingFee > 0 ? productShippingFee : undefined,
        taxClassName: product.taxClassName,
        weight: product.weight,
      } as any,
    });
    toast.success(`Added ${safeQty > 1 ? `${safeQty} × ` : ""}${product.name} to cart!`);
    return true;
  };

  return (
    <div className="w-full min-h-screen flex flex-col font-sans bg-[#f5f1ea] text-neutral-900 relative">
      
      {/* 1. Header Global Area */}
      <TopBanner
        message="Helmets, jackets, gloves: 100% genuine, EMI and COD available."
      />
      <div className="bg-[#161616] relative z-[60]">
        <Navbar
          logoText="Store4Riders"
          theme="dark-solid"
        />
      </div>

      {/* Authoritative breadcrumbs matching storefront category taxonomy strictly */}
      <Breadcrumb 
        className="bg-[#f5f1ea] border-b border-[#e6e1da]"
        items={resolveProductBreadcrumbs(product)} 
      />

      {/* 2. Main Product Hero Area */}
      <main className="max-w-[1440px] w-full mx-auto px-4 md:px-8 pt-4 md:pt-6">
        <div className="flex flex-col lg:flex-row gap-8 lg:gap-12 items-start">
          
          {/* Left: Gallery (50% width on large screens) */}
          <div className="w-full lg:w-1/2 max-w-2xl mx-auto lg:mx-0">
            <ProductGallery 
              images={product.images} 
              selectedColor={selectedColor}
              selectedSize={selectedSize}
              activeVariantImageUrl={selectedColor ? (activeVariant?.imageUrl || activeProductImage) : undefined}
              colorImages={product.colorImages}
              colors={product.colors}
              productTitle={product.name}
              videoUrl={product.videoUrl}
              onColorChange={setSelectedColor}
            />
          </div>

          {/* Right: Info, Kit & Reviews (50% width on large screens) */}
          <div className="w-full lg:w-1/2 flex flex-col pt-2 md:pt-4 lg:pt-0 pb-2 md:pb-6">
            <ProductInfo 
              id={product.id}
              category={product.category}
              brand={product.brand}
              brandSlug={product.brandSlug}
              brandLogo={product.brandLogo}
              rating={product.rating}
              name={product.name}
              originalPriceFormatted={activeOriginalPriceFormatted}
              discountBadge={activeDiscountBadge}
              priceFormatted={activePriceFormatted}
              shortDescription={product.shortDescription}
              colors={product.colors}
              sizes={product.sizes}
              selectedColor={selectedColor}
              selectedSize={selectedSize}
              disabledColors={disabledColors}
              disabledSizes={disabledSizes}
              sizeChart={product.sizeChart}
              isFreeShipping={isFreeShipping}
              shippingFee={productShippingFee > 0 ? productShippingFee : undefined}
              sku={displaySku}
              availableStock={availableStock}
              stockStatus={product.stockStatus}
              allowBackorders={product.allowBackorders}
              minCartQty={quantityBounds.minQty > 1 ? quantityBounds.minQty : undefined}
              maxCartQty={quantityBounds.configuredMaxQty ?? undefined}
              onColorChange={setSelectedColor}
              onSizeChange={setSelectedSize}
              compareItem={{
                id: product.id,
                slug: product.slug,
                name: product.name,
                brand: product.brand,
                category: product.category,
                priceFormatted: activePriceFormatted,
                originalPriceFormatted: activeOriginalPriceFormatted,
                discountBadge: activeDiscountBadge,
                imageUrl: activeProductImage || product.images?.[0]?.url || "/no-image.svg",
                rating: product.rating,
                reviewCount: product.reviewCount,
                stockStatus: product.stockStatus,
                isFreeShipping,
                shippingFee: productShippingFee > 0 ? productShippingFee : undefined,
                sku: displaySku,
                specifications: product.specifications?.map((s) => ({
                  key: s.key,
                  label: s.label,
                  value: s.value,
                })),
              }}
            />
            
            {/* Complete Kit - Displays right under short description in its own box when available */}
            {product.kitProducts && product.kitProducts.length > 0 && (
              <div className="mt-3 md:mt-4">
                <Suspense fallback={null}>
                  <CompleteKitSlider products={product.kitProducts} />
                </Suspense>
              </div>
            )}
            
            {/* Store Reviews (Desktop only, hidden on mobile as requested) */}
            <div className="mt-3 hidden md:block">
              <Suspense fallback={null}>
                <StoreReviews reviews={product.storeReviews} />
              </Suspense>
            </div>
          </div>
        </div>

        {/* 3. Bottom Detail Areas */}
        <div className="mt-3 md:mt-6 w-full">
          <DetailAndReviews 
            fullDescription={product.fullDescription}
            serverFullDescription={serverFullDescription}
            brand={product.brand}
            brandSlug={product.brandSlug}
            brandLogo={product.brandLogo} 
            reviews={product.productReviews} 
            productId={product.id}
            productName={product.name}
            attributes={product.attributes}
            specTemplate={product.categorySpecTemplate}
            specifications={product.specifications}
            customSpecs={product.customSpecs}
          />
        </div>
        
        {/* Up-Sell: You May Also Like */}
        {product.upSellProducts && product.upSellProducts.length > 0 && (
          <Suspense fallback={null}>
            <UpSellProducts products={product.upSellProducts} title="You May Also Like" />
          </Suspense>
        )}

        

        {recentViews.length > 0 && (
          <div className="mt-4 md:mt-8">
            <Suspense fallback={null}>
              <UpSellProducts 
                products={recentViews.filter(p => p.id !== product.id).slice(0, 8).map(p => ({
                  id: p.id,
                  name: p.name,
                  category: p.category,
                  priceFormatted: p.priceFormatted,
                  imageUrl: p.imageUrl,
                  productUrl: p.productUrl
                }))} 
                title="Recently Viewed" 
              />
            </Suspense>
          </div>
        )}

        {/* 4. Customer Reviews on Mobile: Placed at bottom below Recently Viewed */}
        <div className="block lg:hidden mt-2 mb-10 w-full">
          <div className="w-full bg-gradient-to-r from-neutral-950 via-neutral-900 to-neutral-950 py-2.5 px-4 rounded-xl mb-4 shadow-xs">
            <h2 className="font-sans text-[11px] font-bold uppercase tracking-wider text-white flex items-center justify-center gap-2 whitespace-nowrap overflow-hidden">
              <span className="w-4 h-[2px] bg-[#ab1509] shrink-0" />
              <span>Customer Reviews</span>
              <span className="w-4 h-[2px] bg-[#ab1509] shrink-0" />
            </h2>
          </div>
          <CustomerReviews 
            reviews={product.productReviews} 
            productId={product.id}
            productName={product.name}
          />
        </div>

      </main>

      {/* 4. Global Footer with extra bottom padding for sticky bar */}
      <div className="bg-neutral-950 pb-56 md:pb-32">
        <Footer />
      </div>

      {/* 5. Sticky Add to Cart Bar */}
      <StickyFooterBar 
        productName={product.name}
        productImage={activeProductImage}
        fallbackImage={product.images?.[0]?.url}
        priceFormatted={activePriceFormatted}
        unitPrice={activePrice}
        originalPriceFormatted={activeOriginalPriceFormatted}
        discountBadge={activeDiscountBadge}
        colors={product.colors}
        sizes={product.sizes}
        sizeLabel={product.sizeLabel}
        selectedColor={selectedColor}
        selectedSize={selectedSize}
        disabledColors={disabledColors}
        disabledSizes={disabledSizes}
        sizeChart={product.sizeChart}
        onColorChange={setSelectedColor}
        onSizeChange={setSelectedSize}
        onAddToCart={handleAddToCart}
        minQty={effectiveMinAddQty}
        maxStock={maxAddableQty}
        availableStock={availableStock}
        stockStatus={product.stockStatus}
        allowBackorders={product.allowBackorders}
        googleRating={publicSettings?.googleRating}
        googleReviewCount={publicSettings?.googleReviewCount}
      />

    </div>
  );
};
