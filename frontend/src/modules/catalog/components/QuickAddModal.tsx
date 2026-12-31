"use client";

import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import CdnImage from "@/components/ui/CdnImage";
import { 
  XMarkIcon, 
  ShoppingBagIcon, 
  CheckIcon, 
  MinusIcon, 
  PlusIcon,
  ArrowRightIcon,
  CheckBadgeIcon
} from "@heroicons/react/24/solid";
import { toast } from "sonner";
import {
  extractVariantColorFromAttributes,
  extractVariantSecondaryOption,
  formatPrice,
  isMeaningfulVariantValue,
  isVariantColorKey,
  parseConfigurableVariationLabels,
  resolveActiveSpecialPrice,
  resolveOrderQuantityBounds,
  sortSizes,
} from "@store4riders/shared-utils";
import { useCartStore } from "@/stores/useCartStore";
import { useProductBySlug, IBackendProduct } from "@/core/hooks/useProducts";
import { CatalogProduct } from "../types/catalog.types";
import { 
  parseColorToBackground, 
  parseVariations,
  isValidCssSwatch
} from "@/core/utils/colorSwatchHelper";

export interface QuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: CatalogProduct;
  initialSelectedColor?: string | null;
  initialSelectedSize?: string | null;
}

const isJunkVariantVal = (val?: string) => !isMeaningfulVariantValue(val);

const getVariantAttrs = (variant: any): Record<string, any> =>
  variant?.attributes instanceof Map
    ? Object.fromEntries(variant.attributes)
    : (variant?.attributes || {});

const normalizeColorKey = (color: string): string => {
  if (!color) return "";
  return color
    .toLowerCase()
    .replace(/\./g, " ")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .trim();
};

const parseVariantStock = (variant: any): number | null => {
  if (variant?.stock === undefined || variant?.stock === null || variant?.stock === "") {
    return null;
  }
  const parsed = Number(variant.stock);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : null;
};

const toTitleCaseLabel = (upperLabel: string): string =>
  upperLabel
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

export const QuickAddModal: React.FC<QuickAddModalProps> = ({
  isOpen,
  onClose,
  product,
  initialSelectedColor = null,
  initialSelectedSize = null,
}) => {
  const [mounted, setMounted] = useState(false);
  const addItem = useCartStore((state) => state.addItem);
  const openDrawer = useCartStore((state) => state.openDrawer);

  const [selectedColor, setSelectedColor] = useState<string>("");
  const [selectedSize, setSelectedSize] = useState<string>("");
  const [quantity, setQuantity] = useState<number>(1);
  const [sizeError, setSizeError] = useState<boolean>(false);
  const [isAddedSuccess, setIsAddedSuccess] = useState<boolean>(false);
  const initializedSessionRef = React.useRef<string | null>(null);
  const userTouchedSelectionRef = React.useRef<boolean>(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Fetch full backend product with variants & configurable options if available;
  // keep slim/list rawProduct as placeholderOnly so it never poisons the PDP query cache.
  const { data: fullProduct } = useProductBySlug(
    isOpen ? (product.rawSlug || "") : "",
    product.rawProduct as IBackendProduct | undefined,
    { placeholderOnly: true }
  );

  const activeProduct = fullProduct || product.rawProduct || (product as any);
  const variationLabels = activeProduct?.configurableVariationLabels;
  const rawVariants = useMemo(() => {
    return Array.isArray(activeProduct?.variants) ? activeProduct.variants : [];
  }, [activeProduct]);

  // 1. Resolve colors
  const colors = useMemo(() => {
    const map = new Map<string, { name: string; imageUrl?: string; background?: string }>();

    // From product.colors (pre-parsed in catalog)
    if (product.colors && Array.isArray(product.colors)) {
      product.colors.forEach((c) => {
        if (c.name && !isJunkVariantVal(c.name)) {
          map.set(normalizeColorKey(c.name), c);
        }
      });
    }

    // From rawVariants (only in-stock colors when variants carry stock data)
    if (rawVariants.length > 0) {
      const allowBackorders = Boolean(activeProduct?.allowBackorders);
      const hasAnyInStockVariant =
        allowBackorders ||
        rawVariants.some((v: any) => {
          const st = parseVariantStock(v);
          return st === null || st > 0;
        });
      rawVariants.forEach((v: any) => {
        const st = parseVariantStock(v);
        const isAvailable = allowBackorders || !hasAnyInStockVariant || st === null || st > 0;
        if (!isAvailable) return;
        const attrs = getVariantAttrs(v);
        const cVal = extractVariantColorFromAttributes(attrs);
        if (cVal && !isJunkVariantVal(cVal)) {
          const key = normalizeColorKey(cVal);
          if (!map.has(key)) {
            map.set(key, {
              name: cVal.trim(),
              imageUrl: v.imageUrl,
              background: parseColorToBackground(cVal.trim()),
            });
          } else if (!map.get(key)!.imageUrl && v.imageUrl) {
            map.get(key)!.imageUrl = v.imageUrl;
          }
        }
      });
    }

    // From legacy configurableVariations
    if (map.size === 0 && activeProduct?.configurableVariations) {
      const parsed = parseVariations(activeProduct.configurableVariations, variationLabels);
      parsed.colors.forEach((c) => {
        if (c && !isJunkVariantVal(c)) {
          const key = normalizeColorKey(c);
          if (!map.has(key)) {
            map.set(key, {
              name: c.trim(),
              background: parseColorToBackground(c.trim()),
            });
          }
        }
      });
    }

    return Array.from(map.values());
  }, [
    product.colors,
    rawVariants,
    activeProduct?.allowBackorders,
    activeProduct?.configurableVariations,
    variationLabels,
  ]);

  // 2. Resolve secondary option values and heading label (Size, Pack Size, EU Size, Bike Model, etc.)
  const { sizes, optionLabel } = useMemo(() => {
    const optionMap = new Map<string, string>();
    let resolvedLabel = "SIZE";

    const addOption = (rawVal: string) => {
      const trimmed = rawVal.trim();
      if (!trimmed || isJunkVariantVal(trimmed)) return;
      const key = trimmed.toLowerCase();
      if (!optionMap.has(key)) {
        optionMap.set(key, trimmed);
      }
    };

    const parsedLabelMap = parseConfigurableVariationLabels(variationLabels);
    for (const [k, lbl] of Object.entries(parsedLabelMap)) {
      if (!isVariantColorKey(k) && lbl) {
        resolvedLabel = lbl.toUpperCase();
        break;
      }
    }

    if (rawVariants.length > 0) {
      rawVariants.forEach((v: any) => {
        const attrs = getVariantAttrs(v);
        const secondaryOpt = extractVariantSecondaryOption(attrs, variationLabels);
        if (secondaryOpt && !isJunkVariantVal(secondaryOpt.value)) {
          addOption(secondaryOpt.value);
          if (resolvedLabel === "SIZE" && secondaryOpt.label && secondaryOpt.label !== "SIZE") {
            resolvedLabel = secondaryOpt.label;
          }
        }
      });
    }

    if (optionMap.size === 0 && activeProduct?.configurableVariations) {
      const parsed = parseVariations(activeProduct.configurableVariations, variationLabels);
      parsed.sizes.forEach((s) => {
        if (s) addOption(s);
      });
      if (parsed.sizeLabel && parsed.sizeLabel !== "SIZE") {
        resolvedLabel = parsed.sizeLabel;
      }
    }

    return {
      sizes: sortSizes(Array.from(optionMap.values())),
      optionLabel: resolvedLabel,
    };
  }, [rawVariants, activeProduct?.configurableVariations, variationLabels]);

  const optionLabelTitle = toTitleCaseLabel(optionLabel);
  const optionLabelLower = optionLabel.toLowerCase();

  // Helper to check if a color+option combo has stock
  const isComboAvailable = React.useCallback((targetColor: string, targetSize: string): boolean => {
    if (!targetSize) return false;
    if (rawVariants.length === 0 || activeProduct?.allowBackorders) {
      return activeProduct?.stockStatus !== 0 || Boolean(activeProduct?.allowBackorders);
    }
    const normSize = targetSize.trim().toLowerCase();
    const normCol = normalizeColorKey(targetColor);
    const matching = rawVariants.filter((v: any) => {
      const attrs = getVariantAttrs(v);
      const vSize = extractVariantSecondaryOption(attrs, variationLabels)?.value;
      if (!vSize || String(vSize).trim().toLowerCase() !== normSize) return false;
      if (!normCol) return true;
      const vColor = extractVariantColorFromAttributes(attrs);
      return !vColor || isJunkVariantVal(String(vColor)) || normalizeColorKey(String(vColor)) === normCol;
    });
    if (matching.length === 0) return false;
    return matching.some((v: any) => {
      const st = parseVariantStock(v);
      return st === null || st > 0;
    });
  }, [rawVariants, activeProduct?.allowBackorders, activeProduct?.stockStatus, variationLabels]);

  // Helper to check whether a color has any in-stock variant
  const isColorInStock = React.useCallback((targetColor: string): boolean => {
    if (rawVariants.length === 0 || activeProduct?.allowBackorders) {
      return activeProduct?.stockStatus !== 0 || Boolean(activeProduct?.allowBackorders);
    }
    const normCol = normalizeColorKey(targetColor);
    const matching = rawVariants.filter((v: any) => {
      const attrs = getVariantAttrs(v);
      const vColor = extractVariantColorFromAttributes(attrs);
      return !vColor || isJunkVariantVal(String(vColor)) || normalizeColorKey(String(vColor)) === normCol;
    });
    if (matching.length === 0) return false;
    return matching.some((v: any) => {
      const st = parseVariantStock(v);
      return st === null || st > 0;
    });
  }, [rawVariants, activeProduct?.allowBackorders, activeProduct?.stockStatus]);

  const disabledColors = useMemo(() => {
    if (rawVariants.length === 0 || activeProduct?.allowBackorders) return new Set<string>();
    const hasAnyInStockColor = colors.some((c) => isColorInStock(c.name));
    if (!hasAnyInStockColor) return new Set<string>();
    const out = new Set<string>();
    colors.forEach((c) => {
      if (!isColorInStock(c.name)) {
        out.add(normalizeColorKey(c.name));
      }
    });
    return out;
  }, [rawVariants.length, activeProduct?.allowBackorders, colors, isColorInStock]);

  // Initialize or reset selections once per modal open / product change
  // (never clobber an explicit user selection when fullProduct arrives asynchronously).
  useEffect(() => {
    if (!isOpen) {
      initializedSessionRef.current = null;
      userTouchedSelectionRef.current = false;
      return;
    }

    const sessionKey = `${product.id}::${initialSelectedColor || ""}::${initialSelectedSize || ""}`;
    const isFreshSession = initializedSessionRef.current !== sessionKey;
    if (!isFreshSession && userTouchedSelectionRef.current) {
      return;
    }
    if (isFreshSession) {
      initializedSessionRef.current = sessionKey;
      userTouchedSelectionRef.current = false;
      setSizeError(false);
      setQuantity(1);
      setIsAddedSuccess(false);
    }

    const candidateSize = initialSelectedSize
      ? sizes.find((s) => s.trim().toLowerCase() === initialSelectedSize.trim().toLowerCase()) || ""
      : "";

    let resolvedColor = "";
    if (initialSelectedColor) {
      const matched = colors.find(
        (c) => normalizeColorKey(c.name) === normalizeColorKey(initialSelectedColor)
      );
      if (matched) resolvedColor = matched.name;
    }
    if (!resolvedColor && colors.length > 0) {
      if (candidateSize) {
        const colorWithSize = colors.find((c) => isComboAvailable(c.name, candidateSize));
        resolvedColor = colorWithSize ? colorWithSize.name : (colors.find((c) => isColorInStock(c.name))?.name || colors[0].name);
      } else {
        resolvedColor = colors.find((c) => isColorInStock(c.name))?.name || colors[0].name;
      }
    }
    if (isFreshSession || (!selectedColor && resolvedColor)) {
      setSelectedColor(resolvedColor);
    }

    // Initialize secondary option:
    // 1) Pre-select explicit filtered option if available in stock for the resolved color
    // 2) Else if only 1 option exists, auto-select it
    // 3) Otherwise leave empty so user explicitly chooses their option
    if (isFreshSession || (!selectedSize && sizes.length === 1)) {
      if (candidateSize && isComboAvailable(resolvedColor, candidateSize)) {
        setSelectedSize(candidateSize);
      } else if (sizes.length === 1) {
        setSelectedSize(sizes[0]);
      } else {
        setSelectedSize("");
      }
    }
  }, [
    isOpen,
    product.id,
    initialSelectedColor,
    initialSelectedSize,
    colors,
    sizes,
    isComboAvailable,
    isColorInStock,
    selectedColor,
    selectedSize,
  ]);

  // 3. Secondary option availability for the selected color (aligned with PDP variant matching)
  const sizeAvailability = useMemo(() => {
    const availability: Record<string, { available: boolean; stock: number | null; variant?: any }> = {};
    const normCol = normalizeColorKey(selectedColor);

    sizes.forEach((size) => {
      const normSize = size.trim().toLowerCase();
      const matching = rawVariants.filter((v: any) => {
        const attrs = getVariantAttrs(v);
        const vSize = extractVariantSecondaryOption(attrs, variationLabels)?.value || "";
        if (!vSize || vSize.trim().toLowerCase() !== normSize) return false;
        if (!normCol) return true;
        const vColor = extractVariantColorFromAttributes(attrs);
        return !vColor || isJunkVariantVal(vColor) || normalizeColorKey(vColor) === normCol;
      });

      if (matching.length > 0) {
        const hasUntrackedStock = matching.some((v: any) => parseVariantStock(v) === null);
        const totalStock = hasUntrackedStock
          ? null
          : matching.reduce((acc: number, v: any) => acc + (parseVariantStock(v) ?? 0), 0);
        const inStockMatch = matching.find((v: any) => {
          const st = parseVariantStock(v);
          return activeProduct?.allowBackorders || st === null || st > 0;
        });
        availability[size] = {
          available: Boolean(activeProduct?.allowBackorders) || totalStock === null || totalStock > 0,
          stock: totalStock,
          variant: inStockMatch || matching[0],
        };
      } else if (rawVariants.length > 0) {
        availability[size] = {
          available: Boolean(activeProduct?.allowBackorders),
          stock: activeProduct?.allowBackorders ? null : 0,
        };
      } else {
        const isOverallInStock = activeProduct?.stockStatus !== 0;
        availability[size] = {
          available: isOverallInStock,
          stock: isOverallInStock ? null : 0,
        };
      }
    });

    return availability;
  }, [sizes, rawVariants, selectedColor, activeProduct?.allowBackorders, activeProduct?.stockStatus, variationLabels]);

  const isSelectionComplete =
    (colors.length === 0 || Boolean(selectedColor)) &&
    (sizes.length === 0 || Boolean(selectedSize));

  // 4. Resolve matching variants & active variant (aligned with PDP: only lock to a specific variant once selection is complete)
  const matchingVariants = useMemo(() => {
    if (rawVariants.length === 0) return [];
    const normCol = normalizeColorKey(selectedColor);
    const normSize = selectedSize.trim().toLowerCase();
    return rawVariants.filter((v: any) => {
      const attrs = getVariantAttrs(v);
      const vColor = extractVariantColorFromAttributes(attrs);
      const vSize = extractVariantSecondaryOption(attrs, variationLabels)?.value || "";
      const colorMatch =
        !normCol || !isMeaningfulVariantValue(vColor) || normalizeColorKey(vColor) === normCol;
      const sizeMatch =
        !normSize || !isMeaningfulVariantValue(vSize) || vSize.trim().toLowerCase() === normSize;
      return colorMatch && sizeMatch;
    });
  }, [rawVariants, selectedColor, selectedSize, variationLabels]);

  const activeVariant = useMemo(() => {
    if (!isSelectionComplete || matchingVariants.length === 0) return null;
    return (
      matchingVariants.find((v: any) => {
        const st = parseVariantStock(v);
        return activeProduct?.allowBackorders || st === null || st > 0;
      }) || matchingVariants[0]
    );
  }, [isSelectionComplete, matchingVariants, activeProduct?.allowBackorders]);

  // 5. Dynamic image matching the selected color
  const currentImage = useMemo(() => {
    if (activeVariant?.imageUrl) return activeVariant.imageUrl;

    if (selectedColor) {
      const colObj = colors.find((c) => c.name.toLowerCase() === selectedColor.toLowerCase());
      if (colObj?.imageUrl) return colObj.imageUrl;

      if (activeProduct?.colorImages) {
        const cMap = activeProduct.colorImages instanceof Map
          ? Object.fromEntries(activeProduct.colorImages)
          : activeProduct.colorImages;
        const matchKey = Object.keys(cMap).find((k) => k.toLowerCase() === selectedColor.toLowerCase());
        if (matchKey && cMap[matchKey]) return cMap[matchKey];
      }
    }

    return product.imageUrl || activeProduct?.images?.[0]?.url || "/no-image.svg";
  }, [activeVariant, selectedColor, colors, activeProduct, product.imageUrl]);

  // 6. Pricing resolution
  const { effectivePrice, originalPrice, hasDiscount, discountPercent } = useMemo(() => {
    const parentDates = {
      specialPriceFromDate: activeProduct?.specialPriceFromDate,
      specialPriceToDate: activeProduct?.specialPriceToDate,
    };
    let base = activeProduct?.basePrice || activeProduct?.price || 0;
    let special =
      resolveActiveSpecialPrice({
        basePrice: base,
        specialPrice: activeProduct?.specialPrice,
        ...parentDates,
      }) ?? 0;

    if (activeVariant) {
      const varBase = activeVariant.price && activeVariant.price > 0 ? activeVariant.price : base;
      if (activeVariant.price && activeVariant.price > 0) base = activeVariant.price;
      special =
        resolveActiveSpecialPrice(
          {
            basePrice: varBase,
            specialPrice: activeVariant.specialPrice,
            specialPriceFromDate: activeVariant.specialPriceFromDate,
            specialPriceToDate: activeVariant.specialPriceToDate,
          },
          undefined,
          parentDates
        ) ?? 0;
    }

    if (base === 0 && product.priceFormatted) {
      base = parseFloat(product.priceFormatted.replace(/[^0-9.]/g, "")) || 0;
    }

    const eff = (special > 0 && special < base) ? special : base;
    const orig = (special > 0 && special < base) ? base : 0;
    const discount = orig > 0 ? Math.round(((orig - eff) / orig) * 100) : 0;

    return {
      effectivePrice: eff,
      originalPrice: orig,
      hasDiscount: discount > 0,
      discountPercent: discount,
    };
  }, [activeProduct, activeVariant, product.priceFormatted]);

  // Check if current selection is out of stock (mirrors PDP availability logic)
  const variantStock = useMemo<number | null>(() => {
    if (activeProduct?.allowBackorders) return null;
    if (rawVariants.length > 0) {
      if (isSelectionComplete && activeVariant) {
        return parseVariantStock(activeVariant);
      }
      if (matchingVariants.length === 0) return 0;
      const numericStocks = matchingVariants
        .map((v: any) => parseVariantStock(v))
        .filter((st: number | null): st is number => st !== null);
      if (numericStocks.length === 0) return null;
      return Math.max(...numericStocks);
    }
    if (activeProduct?.stockStatus === 0) return 0;
    if (typeof activeProduct?.qty === "number") return Math.max(0, activeProduct.qty);
    return null;
  }, [activeProduct, rawVariants.length, isSelectionComplete, activeVariant, matchingVariants]);

  const isSelectedOutOfStock = useMemo(() => {
    if (activeProduct?.allowBackorders) return false;
    if (selectedSize && sizeAvailability[selectedSize]) {
      return !sizeAvailability[selectedSize].available;
    }
    if (rawVariants.length > 0) {
      return variantStock !== null && variantStock <= 0;
    }
    return activeProduct?.stockStatus === 0;
  }, [activeProduct?.allowBackorders, activeProduct?.stockStatus, selectedSize, sizeAvailability, rawVariants.length, variantStock]);

  const quantityBounds = useMemo(() => {
    return resolveOrderQuantityBounds({
      stock: variantStock,
      minCartQty: activeProduct?.minCartQty,
      maxCartQty: activeProduct?.maxCartQty,
      allowBackorders: Boolean(activeProduct?.allowBackorders),
    });
  }, [variantStock, activeProduct?.minCartQty, activeProduct?.maxCartQty, activeProduct?.allowBackorders]);

  useEffect(() => {
    const upper = quantityBounds.maxQty !== null && quantityBounds.maxQty > 0 ? quantityBounds.maxQty : null;
    if (upper !== null && quantity > upper) {
      setQuantity(upper);
      return;
    }
    const lower = upper !== null ? Math.min(quantityBounds.minQty, upper) : quantityBounds.minQty;
    if (quantity < lower) {
      setQuantity(lower);
    }
  }, [quantityBounds.minQty, quantityBounds.maxQty, quantity]);

  // Keyboard ESC and body scroll lock
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [isOpen, onClose]);

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // Secondary option validation (size, pack size, EU size, etc.)
    if (sizes.length > 0 && !selectedSize) {
      setSizeError(true);
      toast.error(`Please choose a ${optionLabelLower} to continue`);
      return;
    }

    // Color validation
    if (colors.length > 0 && !selectedColor) {
      toast.error("Please choose a colour to continue");
      return;
    }

    // Stock & order quantity limit check
    if (isSelectedOutOfStock || (quantityBounds.maxQty !== null && quantityBounds.maxQty <= 0)) {
      toast.error("This variant is currently out of stock");
      return;
    }
    if (quantity < quantityBounds.minQty) {
      toast.error(`Minimum order quantity is ${quantityBounds.minQty} units`);
      return;
    }
    if (quantityBounds.maxQty !== null && quantity > quantityBounds.maxQty) {
      toast.error(`Maximum ${quantityBounds.maxQty} unit${quantityBounds.maxQty === 1 ? "" : "s"} allowed`);
      return;
    }

    const hasColor = Boolean(colors.length > 0 && selectedColor);
    const hasSize = Boolean(sizes.length > 0 && selectedSize);
    const variantId =
      activeVariant?.sku?.trim() ||
      (activeVariant as any)?.id?.trim() ||
      (hasColor || hasSize ? `${selectedColor || ""}-${selectedSize || ""}` : undefined);

    const rawShipCost =
      activeProduct?.attributes instanceof Map
        ? activeProduct.attributes.get("ship_cost")
        : (activeProduct?.attributes as any)?.ship_cost;
    const resolvedShippingFee =
      Number((activeProduct as any)?.shippingFee) ||
      Number((product as any).shippingFee) ||
      Number(rawShipCost) ||
      0;

    addItem({
      id: crypto.randomUUID(),
      productId: product.id,
      sku: activeVariant?.sku?.trim() || activeProduct?.sku?.trim() || (product as any).sku || undefined,
      quantity,
      price: effectivePrice,
      variantId,
      image: currentImage,
      product: {
        _id: product.id,
        id: product.id,
        sku: activeProduct?.sku || (product as any).sku,
        name: product.name,
        basePrice: effectivePrice,
        price: effectivePrice,
        image: currentImage,
        images: [{ url: currentImage, altText: product.name }],
        slug: product.rawSlug || product.productUrl.replace(/^\//, "").split("?")[0],
        brand: activeProduct?.brand || (product as any).brand,
        categoryId: activeProduct?.categoryId,
        categorySlugs: activeProduct?.categorySlugs || [],
        selectedColor: hasColor ? selectedColor : undefined,
        selectedSize: hasSize ? selectedSize : undefined,
        maxStock: variantStock ?? undefined,
        minCartQty: activeProduct?.minCartQty,
        maxCartQty: activeProduct?.maxCartQty,
        allowBackorders: Boolean(activeProduct?.allowBackorders),
        isFreeShipping: resolvedShippingFee > 0 ? false : Boolean(activeProduct?.isFreeShipping ?? (product as any).isFreeShipping),
        shippingFee: resolvedShippingFee > 0 ? resolvedShippingFee : undefined,
        taxClassName: (activeProduct as any)?.taxClassName,
        weight: (activeProduct as any)?.weight ?? (product as any).weight,
      } as any,
    });

    setIsAddedSuccess(true);
    toast.success(`Added ${product.name} to cart!`);

    // Open cart drawer immediately for smooth shopping flow
    openDrawer();

    setTimeout(() => {
      setIsAddedSuccess(false);
      onClose();
    }, 600);
  };

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div 
      className="fixed inset-0 z-[9999] bg-neutral-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        className="w-full sm:max-w-md md:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-neutral-100 overflow-hidden flex flex-col max-h-[90vh] animate-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Swipe / Drag Indicator Bar */}
        <div className="w-12 h-1.5 bg-neutral-300 rounded-full mx-auto mt-2.5 mb-1 sm:hidden" />

        {/* Header / Product Preview Bar */}
        <div className="relative p-4 sm:p-5 border-b border-neutral-100 flex items-start gap-3 sm:gap-4 bg-neutral-50/60">
          {/* Product Thumbnail */}
          <div className="relative w-18 h-18 sm:w-20 sm:h-20 bg-white rounded-xl border border-neutral-200/80 p-1 shrink-0 overflow-hidden shadow-2xs">
            <CdnImage
              src={currentImage}
              alt={product.name}
              fill
              sizes="80px"
              className="object-contain mix-blend-multiply p-0.5"
            />
          </div>

          {/* Details */}
          <div className="flex-1 min-w-0 pr-6">
            <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block truncate">
              {product.category || "MOTORCYCLE GEAR"}
            </span>
            <h2 className="text-xs sm:text-sm font-bold text-neutral-900 line-clamp-2 leading-snug mt-0.5">
              {product.name}
            </h2>

            {/* Price Row */}
            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              <span className="text-sm sm:text-base font-black text-neutral-900 tracking-tight">
                {effectivePrice > 0 ? formatPrice(effectivePrice) : product.priceFormatted}
              </span>
              {hasDiscount && originalPrice > 0 && (
                <>
                  <span className="text-xs text-neutral-400 line-through font-semibold">
                    {formatPrice(originalPrice)}
                  </span>
                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-sm bg-emerald-100 text-emerald-800">
                    {discountPercent}% OFF
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Close Button */}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="absolute top-3.5 right-3.5 p-1.5 rounded-full text-neutral-400 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body: Color & Size Selections */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 custom-scrollbar">

          {/* 1. COLOUR SELECTION */}
          {colors.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <label className="text-xs font-bold uppercase tracking-wider text-neutral-700 flex items-center gap-1.5">
                  <span>Colour:</span>
                  <span className="text-brand font-black capitalize">
                    {selectedColor || "Select Colour"}
                  </span>
                </label>
                <span className="text-[11px] font-semibold text-neutral-400">
                  {colors.length} {colors.length === 1 ? "Option" : "Options"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {colors.map((colorObj) => {
                  const colorKey = normalizeColorKey(colorObj.name);
                  const isSelected = normalizeColorKey(selectedColor) === colorKey;
                  const isSoldOut = disabledColors.has(colorKey);
                  const isDisabled = isSoldOut && !isSelected;
                  return (
                    <button
                      key={colorObj.name}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => {
                        if (isDisabled) return;
                        userTouchedSelectionRef.current = true;
                        setSelectedColor(colorObj.name);
                        if (selectedSize && sizes.length > 1 && !isComboAvailable(colorObj.name, selectedSize)) {
                          setSelectedSize("");
                        }
                      }}
                      className={`group relative flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition-all ${
                        isSelected
                          ? "border-neutral-900 bg-neutral-900 text-white shadow-xs"
                          : isSoldOut
                          ? "border-dashed border-neutral-200 bg-neutral-100/70 text-neutral-400 cursor-not-allowed line-through opacity-75"
                          : "border-neutral-200 hover:border-neutral-400 bg-white text-neutral-700"
                      }`}
                      title={isSoldOut ? `${colorObj.name} (Sold Out)` : colorObj.name}
                      aria-label={isSoldOut ? `${colorObj.name} - Sold Out` : colorObj.name}
                    >
                      <span 
                        className={`w-4 h-4 rounded-full border shrink-0 transition-transform ${
                          isSelected
                            ? "border-white ring-1 ring-white/50 scale-105"
                            : isSoldOut
                            ? "border-black/10 opacity-50"
                            : "border-black/15 group-hover:scale-105"
                        }`}
                        style={{ background: (colorObj.background && isValidCssSwatch(colorObj.background)) ? colorObj.background : parseColorToBackground(colorObj.name) }}
                      />
                      <span className="text-xs font-bold capitalize truncate max-w-[140px]">
                        {colorObj.name}
                      </span>
                      {isSoldOut && (
                        <span className="text-[8px] font-semibold uppercase tracking-tighter no-underline text-neutral-400 leading-none">
                          Sold Out
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. SECONDARY OPTION SELECTION (Size, Pack Size, EU Size, etc.) */}
          {sizes.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <label className="text-xs font-bold uppercase tracking-wider text-neutral-700 flex items-center gap-1.5">
                  <span>{optionLabelTitle}:</span>
                  <span className={`font-black ${sizeError && !selectedSize ? "text-red-500 animate-pulse" : "text-brand"}`}>
                    {selectedSize || "Please Select"}
                  </span>
                </label>
                {sizeError && !selectedSize && (
                  <span className="text-[11px] font-bold text-red-500 animate-bounce">
                    Selection required *
                  </span>
                )}
              </div>

              <div className={sizes.some((s) => s.length > 5) ? "flex flex-wrap gap-2" : "grid grid-cols-4 sm:grid-cols-5 gap-2"}>
                {sizes.map((size) => {
                  const isSelected = selectedSize.trim().toLowerCase() === size.trim().toLowerCase();
                  const info = sizeAvailability[size];
                  const isAvailable = info ? info.available : true;

                  return (
                    <button
                      key={size}
                      type="button"
                      disabled={!isAvailable}
                      onClick={() => {
                        userTouchedSelectionRef.current = true;
                        setSelectedSize(size);
                        setSizeError(false);
                      }}
                      className={`relative py-2.5 ${sizes.some((s) => s.length > 5) ? "px-3.5 min-w-[68px]" : "px-2"} rounded-xl text-xs font-extrabold border transition-all flex flex-col items-center justify-center ${
                        isSelected
                          ? "bg-slate-900 text-white border-slate-900 shadow-md ring-2 ring-slate-900 ring-offset-1"
                          : isAvailable
                          ? sizeError
                            ? "border-amber-400 bg-amber-50/50 text-neutral-900 hover:border-slate-900"
                            : "border-neutral-200 bg-white text-neutral-800 hover:border-neutral-400"
                          : "border-dashed border-neutral-200 bg-neutral-100 text-neutral-300 cursor-not-allowed line-through"
                      }`}
                    >
                      <span>{size}</span>
                      {!isAvailable && (
                        <span className="text-[8px] font-semibold tracking-tighter text-neutral-400 uppercase leading-none mt-0.5">
                          Sold Out
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. QUANTITY & STOCK STATUS */}
          <div className="pt-2 border-t border-neutral-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-neutral-600">
                Qty:
              </span>
              <div className="inline-flex items-center border border-neutral-200 rounded-lg overflow-hidden bg-neutral-50 shadow-2xs">
                <button
                  type="button"
                  aria-disabled={quantity <= quantityBounds.minQty}
                  onClick={() => {
                    if (quantity <= quantityBounds.minQty) {
                      if (quantityBounds.minQty > 1) {
                        toast.info(`Minimum ${quantityBounds.minQty} units required per order`);
                      }
                      return;
                    }
                    setQuantity((q) => Math.max(quantityBounds.minQty, q - 1));
                  }}
                  className={`p-2 hover:bg-neutral-200 transition-colors ${
                    quantity <= quantityBounds.minQty ? "opacity-35 cursor-not-allowed hover:bg-neutral-50" : ""
                  }`}
                  aria-label="Decrease quantity"
                >
                  <MinusIcon className="w-3.5 h-3.5 text-neutral-700" />
                </button>
                <span className="px-3 text-xs font-black font-mono text-neutral-900 select-none">
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-disabled={quantityBounds.maxQty !== null && quantity >= quantityBounds.maxQty}
                  onClick={() => {
                    if (quantityBounds.maxQty !== null && quantity >= quantityBounds.maxQty) {
                      const isOrderLimitCap =
                        quantityBounds.configuredMaxQty !== null &&
                        (variantStock === null || quantityBounds.configuredMaxQty <= variantStock);
                      toast.info(
                        isOrderLimitCap
                          ? `Maximum ${quantityBounds.maxQty} unit${quantityBounds.maxQty === 1 ? "" : "s"} allowed per order`
                          : `Only ${quantityBounds.maxQty} unit${quantityBounds.maxQty === 1 ? "" : "s"} available in stock`
                      );
                      return;
                    }
                    setQuantity((q) => q + 1);
                  }}
                  className={`p-2 hover:bg-neutral-200 transition-colors ${
                    quantityBounds.maxQty !== null && quantity >= quantityBounds.maxQty ? "opacity-35 cursor-not-allowed hover:bg-neutral-50" : ""
                  }`}
                  aria-label="Increase quantity"
                >
                  <PlusIcon className="w-3.5 h-3.5 text-neutral-700" />
                </button>
              </div>
            </div>

            {/* Live Stock Badge */}
            <div className="flex items-center gap-1.5">
              {isSelectedOutOfStock ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                  <span>Out of Stock</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span>
                    {typeof variantStock === "number" && variantStock > 0
                      ? `${variantStock} available in stock`
                      : "Ready to Ship"}
                  </span>
                </span>
              )}
            </div>
          </div>

        </div>

        {/* Footer Actions */}
        <div className="p-4 sm:p-5 border-t border-neutral-100 bg-neutral-50/60 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleAddToCart}
            disabled={isSelectedOutOfStock}
            className={`w-full py-3.5 rounded-xl font-bold text-xs uppercase tracking-[0.15em] flex items-center justify-center gap-2 shadow-lg transition-all active:scale-[0.98] cursor-pointer ${
              isAddedSuccess
                ? "bg-emerald-600 text-white"
                : isSelectedOutOfStock
                ? "bg-neutral-300 text-neutral-500 cursor-not-allowed shadow-none"
                : sizes.length > 0 && !selectedSize
                ? "bg-neutral-900 hover:bg-neutral-800 text-white shadow-neutral-900/20"
                : "bg-banner hover:bg-orange-600 text-white shadow-orange-500/25"
            }`}
          >
            {isAddedSuccess ? (
              <>
                <CheckIcon className="w-4 h-4 stroke-[3]" />
                <span>ADDED TO CART!</span>
              </>
            ) : isSelectedOutOfStock ? (
              <span>OUT OF STOCK</span>
            ) : sizes.length > 0 && !selectedSize ? (
              <>
                <ShoppingBagIcon className="w-4 h-4" />
                <span>CHOOSE {optionLabel} TO ADD</span>
              </>
            ) : (
              <>
                <ShoppingBagIcon className="w-4 h-4" />
                <span>ADD TO CART &bull; {formatPrice(effectivePrice * quantity)}</span>
              </>
            )}
          </button>

          {/* Direct link to PDP for sizing charts, specs, or reviews */}
          <Link
            href={product.productUrl}
            onClick={onClose}
            className="w-full inline-flex items-center justify-center gap-1 text-[11px] font-bold text-neutral-500 hover:text-brand transition-colors pt-0.5"
          >
            <span>
              {optionLabel.includes("SIZE") && !optionLabel.includes("PACK")
                ? "View full details & size chart"
                : "View full details"}
            </span>
            <ArrowRightIcon className="w-3 h-3" />
          </Link>
        </div>

      </div>
    </div>,
    document.body
  );
};

export default QuickAddModal;
