"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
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
import { detectImageColor, getPreferredInStockColor, isUtilityOrInfographicImage } from "@/core/utils/mediaUrlHelper";
import { ProductInfo } from "./components/ProductInfo";
import { StickyFooterBar } from "./components/StickyFooterBar";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";

// Lazy-load below-fold components — don't block initial page render
const CompleteKitSlider = dynamic(() => import("./components/CompleteKitSlider").then(m => ({ default: m.CompleteKitSlider })), { ssr: false });
const StoreReviews = dynamic(() => import("./components/StoreReviews").then(m => ({ default: m.StoreReviews })), { ssr: false });
const DetailAndReviews = dynamic(() => import("./components/DetailAndReviews").then(m => ({ default: m.DetailAndReviews })), { ssr: false });
const CustomerReviews = dynamic(() => import("./components/DetailAndReviews").then(m => ({ default: m.CustomerReviews })), { ssr: false });
const UpSellProducts = dynamic(() => import("./components/UpSellProducts").then(m => ({ default: m.UpSellProducts })), { ssr: false });

const isStandardAttrVal = (val?: string) =>
  !val || ["standard", "default", "none", "n/a", "na", "-", "--"].includes(val.trim().toLowerCase());

// Robust helpers to extract size and color from variant attributes
const extractSizeFromAttrs = (attrs: Record<string, any>): string => {
  if (!attrs) return "";
  if (attrs.size) return String(attrs.size).trim();
  if (attrs.eu_size_for_boots) return String(attrs.eu_size_for_boots).trim();
  if (attrs.Size) return String(attrs.Size).trim();
  for (const [k, v] of Object.entries(attrs)) {
    const kl = k.toLowerCase();
    if (kl === "size" || kl.includes("size") || kl.startsWith("eu_")) {
      return String(v).trim();
    }
  }
  for (const [k, v] of Object.entries(attrs)) {
    const kl = k.toLowerCase();
    if (kl !== "sku" && kl !== "price" && kl !== "stock" && kl !== "qty" && !kl.includes("color") && !kl.includes("colour")) {
      return String(v).trim();
    }
  }
  return "";
};

const extractColorFromAttrs = (attrs: Record<string, any>): string => {
  if (!attrs) return "";
  if (attrs.color) return String(attrs.color).trim();
  if (attrs.colour) return String(attrs.colour).trim();
  if (attrs.Color) return String(attrs.Color).trim();
  for (const [k, v] of Object.entries(attrs)) {
    const kl = k.toLowerCase();
    if (kl.includes("color") || kl.includes("colour")) {
      return String(v).trim();
    }
  }
  return "";
};

const getDisabledSizesForColor = (product: any, color: string): string[] => {
  if (!product?.rawVariants || product.rawVariants.length === 0) return [];
  if (product.allowBackorders) return [];
  const validSizesForColor = new Set<string>();

  product.rawVariants.forEach((v: any) => {
    const attrs = v.attributes || {};
    const colStr = extractColorFromAttrs(attrs);
    const isColStandard = isStandardAttrVal(colStr);

    if (!color || isColStandard || normalizeColorKey(colStr) === normalizeColorKey(color)) {
      if (v.stock > 0 || product.allowBackorders) {
        const sz = extractSizeFromAttrs(attrs);
        if (sz) validSizesForColor.add(sz.toLowerCase());
      }
    }
  });

  if (validSizesForColor.size === 0) {
    const hasAnyStock = product.rawVariants.some((v: any) => v.stock > 0 || product.allowBackorders);
    if (!hasAnyStock) return product.sizes || [];
    return [];
  }

  return (product.sizes || []).filter((s: string) => !validSizesForColor.has(s.trim().toLowerCase()));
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
      const matchingImg = product.images.find((img: any) => {
        const detected = img.detectedColor || detectImageColor(img, knownColors);
        if (detected && detected.trim().toLowerCase() === normColor) return true;
        const alt = (img.altText || "").toLowerCase();
        const url = (img.url || "").toLowerCase();
        return (
          alt.split(/[-_/\s]+/).includes(normColor) ||
          alt.includes(normColor) ||
          url.includes(normColor)
        );
      });
      if (matchingImg?.url) {
        variantImageUrl = matchingImg.url;
      }
    }
  }

  if (!variantImageUrl && product.images && product.images.length > 0) {
    variantImageUrl = product.images[0]?.url;
  }

  return variantImageUrl;
};

export const resolveProductInitialColor = (product: any, colorQuery?: string | null, sizeQuery?: string | null): string => {
  if (colorQuery && product.colors?.length > 0) {
    const normQuery = normalizeColorKey(colorQuery);
    const exactMatch = product.colors.find((c: any) => normalizeColorKey(c.name) === normQuery);
    if (exactMatch) return exactMatch.name;
    const partialMatch = product.colors.find((c: any) => {
      const normC = normalizeColorKey(c.name);
      return normC.includes(normQuery) || normQuery.includes(normC);
    });
    if (partialMatch) return partialMatch.name;

    // Fuzzy token match (e.g. "Gloss Red" vs "Red", "Black/Red" vs "Red/Black")
    const queryTokens = normQuery.split(/[\/\s-]+/).filter((t: string) => t.length > 2);
    if (queryTokens.length > 0) {
      const allTokensMatch = product.colors.find((c: any) => {
        const normC = normalizeColorKey(c.name);
        return queryTokens.every((qt: string) => normC.includes(qt));
      });
      if (allTokensMatch) return allTokensMatch.name;

      const anyTokenMatch = product.colors.find((c: any) => {
        const normC = normalizeColorKey(c.name);
        return queryTokens.some((qt: string) => normC.includes(qt));
      });
      if (anyTokenMatch) return anyTokenMatch.name;
    }
  }

  if (product.colors?.length > 0) {
    // 1. First priority: Use in-stock color resolved by getPreferredInStockColor
    const inStockColorName = getPreferredInStockColor(product, sizeQuery || undefined);
    if (inStockColorName) {
      const normStock = normalizeColorKey(inStockColorName);
      const match = product.colors.find((c: any) => {
        const normC = normalizeColorKey(c.name);
        return normC === normStock || normC.includes(normStock) || normStock.includes(normC);
      });
      if (match) return match.name;
    }

    // 2. Next: If product has variants, find first color that is actually in stock
    if (Array.isArray(product.rawVariants) && product.rawVariants.length > 0) {
      for (const c of product.colors) {
        const normC = normalizeColorKey(c.name);
        const inStockVariant = product.rawVariants.find((v: any) => {
          const attrs = v.attributes instanceof Map ? Object.fromEntries(v.attributes) : (v.attributes || {});
          const col = extractColorFromAttrs(attrs) || v.color || v.colour;
          return (
            (normalizeColorKey(col) === normC || isStandardAttrVal(col)) &&
            (Number(v.stock) > 0 || product.allowBackorders)
          );
        });
        if (inStockVariant) return c.name;
      }
    }

    // 3. Fallback: Genuine photo detection
    if (product.images?.length > 0) {
      const knownNames = product.colors.map((c: any) => c.name);
      const genuineImg = product.images.find((img: any) => !isUtilityOrInfographicImage(img)) || product.images[0];
      const detected = genuineImg?.detectedColor || detectImageColor(genuineImg, knownNames);
      if (detected) {
        const normDet = normalizeColorKey(detected);
        const match = product.colors.find((c: any) => {
          const normC = normalizeColorKey(c.name);
          return normC === normDet || normC.includes(normDet) || normDet.includes(normC);
        });
        if (match) return match.name;
      }
    }

    // 4. Default to first color
    if (product.colors[0]) return product.colors[0].name;
  }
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

export const ProductDetailModule: React.FC<ProductDetailProps> = ({ product }) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: publicSettings } = usePublicSettings();
  const colorQuery = searchParams.get("color");
  const sizeQuery = searchParams.get("size");
  const [selectedColor, setSelectedColor] = useState<string>(() => resolveProductInitialColor(product, colorQuery, sizeQuery));
  const [selectedSize, setSelectedSize] = useState<string>(() => {
    const initialColor = resolveProductInitialColor(product, colorQuery, sizeQuery);
    return resolveProductInitialSize(product, initialColor, sizeQuery);
  });
  const addItem = useCartStore((state) => state.addItem);
  const recentViews = useRecentViewsStore((state) => state.items);
  const setCurrentProductName = useUIStore((state) => state.setCurrentProductName);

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

  // Calculate disabled colors based on variant stock
  const disabledColors = React.useMemo(() => {
    if (!product.rawVariants || product.rawVariants.length === 0) return [];
    if (product.allowBackorders) return [];
    const validColors = new Set<string>();
    
    product.rawVariants.forEach(v => {
      if (v.stock > 0 || product.allowBackorders) {
        const attrs = v.attributes || {};
        const col = extractColorFromAttrs(attrs);
        if (col) validColors.add(normalizeColorKey(col));
      }
    });

    if (validColors.size === 0) return [];
    
    return (product.colors || []).map(c => c.name).filter(c => !validColors.has(normalizeColorKey(c)));
  }, [product.colors, product.rawVariants, product.allowBackorders]);

  // Calculate disabled sizes for the CURRENTLY selected color based on variant existence AND stock
  const disabledSizes = React.useMemo(
    () => getDisabledSizesForColor(product, selectedColor),
    [selectedColor, product]
  );

  // Keep size valid when user switches color; for multi-size products, clear instead of silently switching sizes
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
        setSelectedSize("");
      }
    }
  }, [selectedColor, disabledSizes, selectedSize, product.sizes]);

  // Dynamically calculate active price based on selected variants
  const activeVariant = product.rawVariants?.find(v => {
    const attrs = v.attributes || {};
    const colStr = extractColorFromAttrs(attrs);
    const szStr = extractSizeFromAttrs(attrs);

    const isColStandard = !colStr || ["standard", "default", "none", "n/a", "na", "-", "--"].includes(colStr.toLowerCase());
    const isSzStandard = !szStr || ["standard", "default", "none", "n/a", "na", "-", "--"].includes(szStr.toLowerCase());

    const colorMatch = !selectedColor || isColStandard || normalizeColorKey(colStr) === normalizeColorKey(selectedColor);
    const sizeMatch = !selectedSize || isSzStandard || szStr.toLowerCase() === selectedSize.trim().toLowerCase();

    return colorMatch && sizeMatch;
  });

  const baseNumericPrice = parseFloat(product.priceFormatted.replace(/[^0-9.]/g, "")) || 0;
  
  let activePrice = baseNumericPrice;
  let activeOriginalPriceFormatted = product.originalPriceFormatted;
  let activeDiscountBadge = product.discountBadge;

  if (activeVariant && activeVariant.price > 0) {
    const vBase = activeVariant.price;
    const vSpecial = activeVariant.specialPrice;
    if (vSpecial && vSpecial > 0 && vSpecial < vBase) {
      activePrice = vSpecial;
      activeOriginalPriceFormatted = new Intl.NumberFormat("en-IN", {
        style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 0,
      }).format(vBase);
      activeDiscountBadge = `${Math.round(((vBase - vSpecial) / vBase) * 100)}%`;
    } else {
      activePrice = vBase;
      activeOriginalPriceFormatted = undefined;
      activeDiscountBadge = undefined;
    }
  }

  const activePriceFormatted = activePrice > 0 
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(activePrice)
    : product.priceFormatted;

  const activeProductImage = React.useMemo(
    () => resolveProductImageForSelection(product, selectedColor, activeVariant),
    [product, selectedColor, activeVariant]
  );

  // Real-time Free Shipping evaluation strictly based on Admin Settings and active variant price
  const adminFreeThreshold = publicSettings?.freeShippingThreshold != null ? Number(publicSettings.freeShippingThreshold) : 0;
  const isFreeShipping = Boolean(product.isFreeShipping) || (adminFreeThreshold > 0 && activePrice >= adminFreeThreshold);

  const handleAddToCart = (color: string, size: string): boolean => {
    if (product.colors && product.colors.length > 0 && !color) {
      toast.error("Please select a color to continue");
      return false;
    }
    if (product.sizes && product.sizes.length > 0 && !size) {
      toast.error(`Please select a ${product.sizeLabel?.toLowerCase() || "size"} to continue`);
      return false;
    }

    const hasColor = Boolean(product.colors && product.colors.length > 0 && color);
    const hasSize = Boolean(product.sizes && product.sizes.length > 0 && size);

    const matchingVariant = product.rawVariants?.find(v => {
      const attrs = v.attributes || {};
      const colorMatch = !color || Object.entries(attrs).some(([k, val]) => {
        const kl = k.toLowerCase();
        const valStr = String(val).trim().toLowerCase();
        return (kl === 'color' || kl === 'colour' || kl.includes('color') || kl.includes('colour')) &&
          (normalizeColorKey(valStr) === normalizeColorKey(color) || isStandardAttrVal(valStr));
      });
      const sizeMatch = !size || Object.entries(attrs).some(([k, val]) => {
        const kl = k.toLowerCase();
        const isColor = kl === 'color' || kl === 'colour' || kl.includes('color') || kl.includes('colour');
        const valStr = String(val).trim().toLowerCase();
        return !isColor && (valStr === size.trim().toLowerCase() || isStandardAttrVal(valStr));
      });
      return colorMatch && sizeMatch;
    }) || activeVariant;

    const variantImageUrl = resolveProductImageForSelection(product, color, matchingVariant);

    const reorderedImages = variantImageUrl
      ? [
          { url: variantImageUrl, altText: `${product.name} - ${color || ""}` },
          ...(product.images || []).filter((img) => img.url !== variantImageUrl),
        ]
      : product.images;

    const resolvedVariantId = matchingVariant?.sku?.trim() || (hasColor || hasSize ? `${color.trim()}-${size.trim()}` : product.id);

    addItem({
      id: crypto.randomUUID(),
      productId: product.id,
      quantity: 1,
      variantId: resolvedVariantId,
      image: variantImageUrl,
      product: {
        _id: product.id,
        id: product.id,
        name: product.name,
        basePrice: activePrice,
        price: activePrice,
        image: variantImageUrl,
        images: reorderedImages,
        slug: product.slug,
        selectedColor: hasColor ? color.trim() : undefined,
        selectedSize: hasSize ? size.trim() : undefined,
        isFreeShipping: isFreeShipping,
        shippingFee: (product as any).shippingFee || Number(product.attributes?.ship_cost || (product.attributes instanceof Map ? product.attributes.get("ship_cost") : 0)) || undefined,
        weight: product.weight,
      } as any,
    });
    toast.success(`Added ${product.name} to cart!`);
    return true;
  };

  return (
    <div className="w-full min-h-screen flex flex-col font-sans bg-white text-neutral-900 relative">
      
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
        className="bg-white border-b border-neutral-100"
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
              activeVariantImageUrl={activeVariant?.imageUrl}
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
              onColorChange={setSelectedColor}
              onSizeChange={setSelectedSize}
            />
            
            {/* Complete Kit - Displays right under short description in its own box when available */}
            {product.kitProducts && product.kitProducts.length > 0 && (
              <div className="mt-3 md:mt-4">
                <CompleteKitSlider products={product.kitProducts} />
              </div>
            )}
            
            {/* Store Reviews (Desktop only, hidden on mobile as requested) */}
            <div className="mt-3 hidden md:block">
              <StoreReviews reviews={product.storeReviews} />
            </div>
          </div>
        </div>

        {/* 3. Bottom Detail Areas */}
        <div className="mt-3 md:mt-6 w-full">
          <DetailAndReviews 
            fullDescription={product.fullDescription}
            brand={product.brand}
            brandSlug={product.brandSlug}
            brandLogo={product.brandLogo} 
            reviews={product.productReviews} 
            productId={product.id}
            productName={product.name}
            attributes={product.attributes}
            specTemplate={product.categorySpecTemplate}
            specifications={product.specifications}
          />
        </div>
        
        {/* Up-Sell: You May Also Like */}
        {product.upSellProducts && product.upSellProducts.length > 0 && (
          <UpSellProducts products={product.upSellProducts} title="You May Also Like" />
        )}

        

        {recentViews.length > 0 && (
          <div className="mt-4 md:mt-8">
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
      <div className="bg-neutral-950 pb-44 md:pb-32">
        <Footer />
      </div>

      {/* 5. Sticky Add to Cart Bar */}
      <StickyFooterBar 
        productName={product.name}
        productImage={activeProductImage}
        priceFormatted={activePriceFormatted}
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
        stockStatus={product.stockStatus}
        allowBackorders={product.allowBackorders}
        googleRating={publicSettings?.googleRating}
        googleReviewCount={publicSettings?.googleReviewCount}
      />

    </div>
  );
};
