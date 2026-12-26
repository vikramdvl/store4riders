"use client";

import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { ShoppingCartIcon, ShoppingBagIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, XMarkIcon } from "@heroicons/react/24/solid";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ColorOption } from "../types/product-detail.types";
import { useCartStore } from "@/stores/useCartStore";
import { useUIStore } from "@/stores/useUIStore";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { buildImageFallbackCandidates } from "@/core/utils/mediaUrlHelper";
import { SizeChartModal } from "./SizeChartModal";

interface StickyFooterBarProps {
  productName: string;
  productImage?: string;
  fallbackImage?: string;
  priceFormatted: string;
  unitPrice?: number;
  originalPriceFormatted?: string;
  discountBadge?: string;
  colors: ColorOption[];
  sizes: string[];
  sizeLabel?: string;
  selectedColor?: string;
  selectedSize?: string;
  disabledColors?: string[];
  disabledSizes?: string[];
  onColorChange?: (color: string) => void;
  onSizeChange?: (size: string) => void;
  googleRating?: number;
  googleReviewCount?: string | number;
  sizeChart?: string;
  onAddToCart: (color: string, size: string, qty?: number) => boolean | void;
  onBuyNow?: (color: string, size: string, qty?: number) => boolean | void;
  minQty?: number;
  maxStock?: number | null;
  availableStock?: number | null;
  stockStatus?: number;
  allowBackorders?: boolean;
}

const MobileSelectorTrigger: React.FC<{
  label: string;
  isOpen: boolean;
  hasError: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, isOpen, hasError, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    className={`border rounded-lg px-2 flex flex-col flex-1 basis-0 min-w-0 items-start justify-center shadow-2xs transition-transform active:scale-95 duration-100 h-full select-none ${
      hasError
        ? "border-red-500 bg-red-50/70 ring-1 ring-red-500"
        : isOpen
        ? "border-brand bg-orange-50/50 ring-1 ring-brand"
        : "border-neutral-300 bg-white active:bg-neutral-50"
    }`}
  >
    <div className="flex items-center justify-between w-full text-[8.5px] sm:text-[9px] font-bold text-neutral-500 uppercase leading-none mb-1">
      <span className="truncate">{label}</span>
      <ChevronDownIcon className="w-2.5 h-2.5 text-neutral-400 shrink-0 ml-0.5" />
    </div>
    <div className="w-full flex justify-center items-center leading-none min-w-0">
      {children}
    </div>
  </button>
);

export const StickyFooterBar: React.FC<StickyFooterBarProps> = React.memo(({
  productName,
  productImage,
  fallbackImage,
  priceFormatted,
  unitPrice,
  originalPriceFormatted,
  discountBadge,
  colors,
  sizes,
  sizeLabel = "SIZE",
  selectedColor,
  selectedSize,
  disabledColors = [],
  disabledSizes = [],
  onColorChange,
  onSizeChange,
  googleRating: propGoogleRating,
  googleReviewCount: propGoogleReviewCount,
  sizeChart,
  onAddToCart,
  onBuyNow,
  minQty = 1,
  maxStock,
  availableStock = null,
  stockStatus = 1,
  allowBackorders = false,
}) => {
  const effectiveMin = Math.max(1, Math.floor(minQty || 1));
  const router = useRouter();
  const { data: publicSettings } = usePublicSettings();
  const googleRating = propGoogleRating ?? publicSettings?.googleRating;
  const googleReviewCount = propGoogleRating ? propGoogleReviewCount : publicSettings?.googleReviewCount;
  const [hasAdded, setHasAdded] = useState(false);
  const [showSizeChart, setShowSizeChart] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<"color" | "size" | null>(null);
  const [isSizePromptModal, setIsSizePromptModal] = useState(false);
  const [sizeError, setSizeError] = useState(false);
  const [colorError, setColorError] = useState(false);
  const [modalImgIdx, setModalImgIdx] = useState(0);
  const [quantity, setQuantity] = useState<number>(effectiveMin);

  const modalImageCandidates = React.useMemo(
    () => buildImageFallbackCandidates([productImage, fallbackImage], "/no-image.svg"),
    [productImage, fallbackImage]
  );
  const modalImagesKey = modalImageCandidates.join("|");
  
  const cartItems = useCartStore((state) => state.items);
  const cartCount = cartItems.reduce((acc, item) => acc + (item.quantity || 1), 0);
  const setIsBottomModalOpen = useUIStore((state) => state.setIsBottomModalOpen);

  const dropdownRef = useRef<HTMLDivElement>(null);
  
  useEffect(() => {
    setIsBottomModalOpen(openDropdown !== null || showSizeChart);
    // Cleanup on unmount just in case
    return () => setIsBottomModalOpen(false);
  }, [openDropdown, showSizeChart, setIsBottomModalOpen]);

  const closeDropdown = React.useCallback(() => {
    setOpenDropdown(null);
    setIsSizePromptModal(false);
  }, []);

  useEffect(() => {
    if (!openDropdown) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDropdown();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openDropdown, closeDropdown]);

  useEffect(() => {
    setModalImgIdx(0);
  }, [modalImagesKey]);

  // Clamp selected quantity into [effectiveMin, maxStock] when variant/cart limits change
  useEffect(() => {
    const upperBound = typeof maxStock === "number" && maxStock > 0 ? maxStock : null;
    if (upperBound !== null && quantity > upperBound) {
      setQuantity(upperBound);
      return;
    }
    const lowerBound = upperBound !== null ? Math.min(effectiveMin, upperBound) : effectiveMin;
    if (quantity < lowerBound) {
      setQuantity(lowerBound);
    }
  }, [maxStock, effectiveMin, quantity]);

  const hasColors = Boolean(colors && colors.length > 0);
  const hasSizes = Boolean(sizes && sizes.length > 0);

  const activeColor = selectedColor || (colors.length === 1 ? colors[0]?.name : "") || "";
  const activeSize = selectedSize || "";
  const longestColorLabel = React.useMemo(() => {
    const names = colors.map((c) => c.name || "");
    names.push("Select");
    return names.reduce((longest, curr) => (curr.length > longest.length ? curr : longest), "");
  }, [colors]);

  const handleColorClick = React.useCallback((colorName: string) => {
    if (disabledColors.includes(colorName)) return;
    setColorError(false);
    setHasAdded(false);
    if (onColorChange) onColorChange(colorName);
    if (!isSizePromptModal) {
      setOpenDropdown(null);
    }
  }, [disabledColors, onColorChange, isSizePromptModal]);

  const handleSizeClick = React.useCallback((sizeName: string) => {
    if (disabledSizes.includes(sizeName)) return;
    setSizeError(false);
    setHasAdded(false);
    if (onSizeChange) onSizeChange(sizeName);
    if (!isSizePromptModal) {
      setOpenDropdown(null);
    }
  }, [disabledSizes, onSizeChange, isSizePromptModal]);

  const handleDecreaseQuantity = React.useCallback(() => {
    if (quantity <= effectiveMin) {
      if (effectiveMin > 1) {
        toast.error(`Minimum ${effectiveMin} units required per order`);
      }
      return;
    }
    setQuantity((q) => Math.max(effectiveMin, q - 1));
  }, [effectiveMin, quantity]);

  const handleIncreaseQuantity = React.useCallback(() => {
    if (typeof maxStock === "number" && quantity >= maxStock) {
      toast.error(`Maximum ${maxStock} unit${maxStock === 1 ? "" : "s"} allowed per order`);
      return;
    }
    setQuantity((q) => q + 1);
  }, [maxStock, quantity]);

  const handleAddToCartClick = React.useCallback(() => {
    if (hasColors && colors.length > 1 && !activeColor) {
      setColorError(true);
      toast.error("Please select a color to add to cart");
      setOpenDropdown("color");
      return;
    }
    if (hasSizes && !activeSize) {
      setSizeError(true);
      toast.error(`Please select a ${sizeLabel.toLowerCase()} to add to cart`);
      setIsSizePromptModal(true);
      setOpenDropdown("size");
      return;
    }
    const result = onAddToCart(activeColor, activeSize, quantity);
    if (result === false) return;
    setColorError(false);
    setSizeError(false);
    setIsSizePromptModal(false);
    setOpenDropdown(null);
    setHasAdded(true);
  }, [hasColors, colors, activeColor, hasSizes, activeSize, sizeLabel, onAddToCart, quantity]);

  // Live dynamic price calculation based on quantity
  const numericUnitPrice = React.useMemo(() => {
    if (typeof unitPrice === "number" && unitPrice > 0) return unitPrice;
    const parsed = Number(priceFormatted.replace(/[^0-9.]/g, ""));
    return !isNaN(parsed) && parsed > 0 ? parsed : 0;
  }, [unitPrice, priceFormatted]);

  const displayedPriceFormatted = React.useMemo(() => {
    if (numericUnitPrice > 0 && quantity > 1) {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(numericUnitPrice * quantity);
    }
    return priceFormatted;
  }, [numericUnitPrice, quantity, priceFormatted]);

  const isAllSizesOutOfStock = hasSizes && sizes.length > 0 && disabledSizes.length >= sizes.length;

  const isOutOfStock = React.useMemo(() => {
    if (allowBackorders) return false;
    if (availableStock === 0) return true;
    if (hasColors && activeColor && disabledColors.includes(activeColor)) return true;
    if (isAllSizesOutOfStock) return true;
    if (hasSizes && activeSize && disabledSizes.includes(activeSize)) return true;
    if (!hasColors && !hasSizes) return stockStatus === 0;
    return false;
  }, [allowBackorders, availableStock, hasColors, hasSizes, activeColor, activeSize, disabledColors, disabledSizes, isAllSizesOutOfStock, stockStatus]);

  const setIsPDP = useUIStore((state) => state.setIsPDP);
  const setCurrentProductName = useUIStore((state) => state.setCurrentProductName);
  const isMobileMenuOpen = useUIStore((state) => state.isMobileMenuOpen);
  useEffect(() => {
    setIsPDP(true);
    if (productName) {
      setCurrentProductName(productName);
    }
    return () => {
      setIsPDP(false);
      setCurrentProductName(null);
    };
  }, [setIsPDP, setCurrentProductName, productName]);

  return (
    <div
      id="pdp-sticky-bar"
      className={`fixed bottom-0 left-0 w-full z-40 bg-white/95 supports-[backdrop-filter]:bg-white/90 backdrop-blur-2xl border-t border-neutral-200/80 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] transform-gpu will-change-transform transition-all duration-300 pb-safe ${
        openDropdown || showSizeChart || isMobileMenuOpen ? "translate-y-full opacity-0 pointer-events-none" : "translate-y-0 opacity-100"
      }`}
    >
      
      {/* Top Floating Mini-Bar (Google Reviews - Matching Category Page, only shown when rating exists) */}
      {googleRating && googleRating > 0 ? (
      <div className="w-full bg-white border-b border-neutral-200/80 py-2.5 px-4 shadow-[0_-4px_15px_rgba(0,0,0,0.02)]">
        <div className="max-w-[1400px] mx-auto flex items-center justify-between">
          <a
            href="https://www.google.com/maps/search/?api=1&query=Store4Riders"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-between group active:opacity-85 transition-opacity"
          >
            <div className="flex items-center gap-2.5">
              {/* Google "G" Logo */}
              <div className="w-[28px] h-[28px] rounded-full bg-neutral-50 border border-neutral-100 flex items-center justify-center shrink-0 shadow-sm">
                <svg className="w-[14px] h-[14px]" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                </svg>
              </div>
              
              <div className="flex flex-col items-start">
                <div className="flex items-center gap-1.5">
                  <span className="text-neutral-900 font-black text-[13px] leading-none tracking-tight mt-px">{googleRating}</span>
                  {/* 4.5 Stars */}
                  <div className="flex gap-[1px] text-[#FBBC05]">
                    <svg className="w-[11px] h-[11px]" fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>
                    <svg className="w-[11px] h-[11px]" fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>
                    <svg className="w-[11px] h-[11px]" fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>
                    <svg className="w-[11px] h-[11px]" fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>
                    <svg className="w-[11px] h-[11px]" viewBox="0 0 20 20" fill="url(#halfStarPDPSticky)"><defs><linearGradient id="halfStarPDPSticky"><stop offset="50%" stopColor="currentColor"/><stop offset="50%" stopColor="#e5e7eb"/></linearGradient></defs><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>
                  </div>
                </div>
                <span className="text-neutral-500 font-medium text-[10px] tracking-wide mt-0.5">
                  {googleReviewCount ? `Based on ${googleReviewCount} reviews` : "Based on verified reviews"}
                </span>
              </div>
            </div>
            
            <div className="flex items-center gap-0.5 text-[#4285F4] font-bold text-[11px] uppercase tracking-wider group-hover:underline">
              See all reviews
              <svg className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform stroke-[2.5] mb-px" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </div>
          </a>
        </div>
      </div>
      ) : null}

      <div className="max-w-[1400px] mx-auto px-3 lg:px-6 pt-2 pb-5 md:py-3 relative" ref={dropdownRef}>
        
        {/* MOBILE LAYOUT (Exactly as requested by client) */}
        <div className="flex md:hidden flex-col gap-2 w-full">
          {/* Top Row: Name and Price */}
          <div className="flex justify-between items-start w-full gap-2">
             <span className="font-sans font-bold text-xs uppercase text-neutral-800 line-clamp-2 leading-tight flex-1 pt-0.5">
               {productName}
             </span>
             <div className="flex flex-col items-end shrink-0">
               <span className="text-sm font-black text-neutral-900">{displayedPriceFormatted}</span>
               {quantity > 1 && numericUnitPrice > 0 && (
                 <span className="text-[10px] font-bold text-neutral-500 leading-none mt-0.5">
                   ({priceFormatted} × {quantity})
                 </span>
               )}
               <span className="text-[8px] font-bold text-neutral-400 uppercase tracking-tight leading-none mt-0.5">MRP inclusive of all taxes</span>
             </div>
          </div>

          {/* Row 2: Quantity & Size Chart (Mobile) */}
          <div className="flex items-center justify-between w-full -my-0.5 min-h-[26px]">
            {/* Compact Mobile Quantity Pill */}
            {!(isOutOfStock || priceFormatted === "Contact for Price") ? (
              <div className="inline-flex items-center gap-1.5 bg-neutral-100 rounded-md px-2 py-0.5 border border-neutral-200 shadow-2xs">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-neutral-500">Qty:</span>
                <button
                  type="button"
                  onClick={handleDecreaseQuantity}
                  aria-disabled={quantity <= effectiveMin}
                  className={`w-5 h-5 flex items-center justify-center text-neutral-700 hover:text-neutral-900 font-black text-xs rounded bg-white border border-neutral-200 shadow-2xs active:scale-95 ${
                    quantity <= effectiveMin ? "opacity-35 cursor-not-allowed" : ""
                  }`}
                  aria-label="Decrease quantity"
                >
                  -
                </button>
                <span className="w-5 text-center text-xs font-black text-neutral-900 select-none">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={handleIncreaseQuantity}
                  aria-disabled={typeof maxStock === "number" && quantity >= maxStock}
                  className={`w-5 h-5 flex items-center justify-center text-neutral-700 hover:text-neutral-900 font-black text-xs rounded bg-white border border-neutral-200 shadow-2xs active:scale-95 ${
                    typeof maxStock === "number" && quantity >= maxStock ? "opacity-35 cursor-not-allowed" : ""
                  }`}
                  aria-label="Increase quantity"
                >
                  +
                </button>
              </div>
            ) : (
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-neutral-400">
                {hasSizes ? sizeLabel : "Product Sizing"}
              </span>
            )}

            {/* Size Chart Link (Mobile) */}
            {sizeChart && (
              <button 
                type="button"
                onClick={() => setShowSizeChart(true)}
                className="inline-flex items-center gap-1.5 text-blue-700 hover:text-blue-900 hover:underline cursor-pointer select-none whitespace-nowrap active:opacity-75"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-blue-700 shrink-0">
                  <rect x="2" y="8" width="20" height="8" rx="1" />
                  <line x1="6" y1="16" x2="6" y2="12" />
                  <line x1="10" y1="16" x2="10" y2="12" />
                  <line x1="14" y1="16" x2="14" y2="12" />
                  <line x1="18" y1="16" x2="18" y2="12" />
                </svg>
                <span className="text-[11px] font-extrabold uppercase tracking-wider whitespace-nowrap">Size Chart</span>
              </button>
            )}
          </div>

          {/* Bottom Row: Size/Color Dropdowns & Action Buttons */}
          <div className="flex items-center justify-between w-full gap-1.5 sm:gap-2 relative">
            {/* Triggers in bottom bar */}
            {(hasSizes || hasColors) && (
              <div className="flex flex-1 min-w-0 items-center gap-1.5 sm:gap-2 h-[44px]">
                {hasSizes && (
                  <MobileSelectorTrigger
                    label={sizeLabel}
                    isOpen={openDropdown === "size"}
                    hasError={Boolean(sizeError && !activeSize)}
                    onClick={() => {
                      setIsSizePromptModal(false);
                      setOpenDropdown(openDropdown === "size" ? null : "size");
                    }}
                  >
                    <span className={`text-[12px] sm:text-[13px] font-black leading-none truncate ${
                      activeSize ? "text-neutral-900" : sizeError ? "text-red-600" : "text-banner"
                    }`}>
                      {activeSize || "Select"}
                    </span>
                  </MobileSelectorTrigger>
                )}

                {hasColors && (
                  <MobileSelectorTrigger
                    label="COLOR"
                    isOpen={openDropdown === "color"}
                    hasError={Boolean(colorError && !activeColor)}
                    onClick={() => {
                      setIsSizePromptModal(false);
                      setOpenDropdown(openDropdown === "color" ? null : "color");
                    }}
                  >
                    {activeColor ? (
                      <div className="flex items-center justify-center gap-1 leading-none w-full min-w-0">
                        <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border border-neutral-300 shrink-0" style={{ background: colors.find(c => c.name === activeColor)?.background || '#111' }} />
                        <span className="text-[12px] sm:text-[13px] font-black text-neutral-900 truncate leading-tight">{activeColor}</span>
                      </div>
                    ) : (
                      <span className={`text-[12px] sm:text-[13px] font-black leading-none truncate ${colorError ? "text-red-600" : "text-banner"}`}>
                        Select
                      </span>
                    )}
                  </MobileSelectorTrigger>
                )}
              </div>
            )}

            {/* ACTION BUTTONS (MOBILE) - ADD TO CART ONLY */}
            <div className={`${(hasSizes || hasColors) ? "w-[132px] sm:w-[160px] shrink-0" : "w-full flex-1"} flex items-center h-[44px]`}>
              {hasAdded ? (
                <button 
                  type="button"
                  onClick={() => router.push("/cart")} 
                  className="w-full h-full bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white px-2 rounded-md font-black tracking-wider text-[11px] sm:text-xs flex justify-center items-center gap-1.5 shadow-md transition-all active:scale-95 animate-in zoom-in duration-100 select-none"
                >
                  <CheckIcon className="w-4 h-4 stroke-[3]" />
                  <span className="leading-none mt-0.5">VIEW CART</span>
                  <ArrowRightIcon className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button 
                  type="button"
                  onClick={handleAddToCartClick}
                  disabled={isOutOfStock || priceFormatted === "Contact for Price"}
                  className={`w-full h-full flex items-center justify-center gap-1.5 rounded-md font-black uppercase tracking-tight sm:tracking-wider text-[11px] sm:text-xs shadow-xs active:scale-95 duration-100 transition-all select-none px-2 ${
                    (isOutOfStock || priceFormatted === "Contact for Price")
                      ? 'bg-neutral-200 text-neutral-500 cursor-not-allowed border border-neutral-300' 
                      : 'bg-[#d9480f] hover:bg-[#b83b0a] text-white shadow-sm'
                  }`}
                >
                  {!(isOutOfStock || priceFormatted === "Contact for Price") && <ShoppingCartIcon className="w-3.5 h-3.5 shrink-0" />}
                  <span>{priceFormatted === "Contact for Price" ? "UNAVAILABLE" : isOutOfStock ? "RESTOCKING" : "ADD TO CART"}</span>
                </button>
              )}
            </div>

          </div>
        </div>

        {/* DESKTOP LAYOUT (Preserved Exactly As Before) */}
        <div className="hidden md:flex justify-between items-center gap-4 w-full">
          {/* Left: Product Name & Price (Desktop) */}
          <div className="flex flex-col min-w-[140px] max-w-[240px] lg:max-w-xs shrink-0">
            <span className="font-heading text-xs md:text-sm font-medium text-neutral-900 truncate leading-tight">
              {productName}
            </span>
            <div className="flex items-baseline gap-2 mt-0.5 whitespace-nowrap">
              <span className="text-[#111111] font-extrabold text-base md:text-xl leading-tight">
                {displayedPriceFormatted}
              </span>
              {quantity > 1 && numericUnitPrice > 0 && (
                <span className="text-xs text-neutral-500 font-semibold">
                  ({priceFormatted} × {quantity})
                </span>
              )}
            </div>
          </div>

          {/* Right: Selectors & CTA */}
          <div className="flex items-center gap-4 justify-end min-w-0 flex-1">
            {/* Desktop: Full Color Selector */}
            {hasColors && (
              <div className="flex flex-col gap-1 shrink-0">
                <div className="inline-grid text-[9px] uppercase font-bold tracking-wider text-neutral-500 whitespace-nowrap">
                  {/* Reserve exact width of longest color name via CSS pseudo-element (no duplicate DOM text) */}
                  <span
                    data-reserve={`COLOR: ${longestColorLabel}`}
                    aria-hidden="true"
                    className="col-start-1 row-start-1 invisible pointer-events-none select-none font-extrabold truncate max-w-[180px] before:content-[attr(data-reserve)]"
                  />
                  <div className="col-start-1 row-start-1 flex items-center gap-1.5 min-w-0">
                    <span className={`shrink-0 ${colorError && !activeColor ? "text-red-600" : ""}`}>COLOR:</span>
                    <span
                      className={`font-extrabold truncate max-w-[140px] ${colorError && !activeColor ? "text-red-600" : "text-neutral-900"}`}
                      title={activeColor || "Select"}
                    >
                      {activeColor || "Select"}
                    </span>
                    {colorError && !activeColor && (
                      <span className="text-[9px] font-extrabold uppercase tracking-wider text-red-600 animate-pulse shrink-0">
                        • Required
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5" suppressHydrationWarning>
                  {colors.map((colorObj, idx) => {
                    const isSelected = activeColor === colorObj.name;
                    const isDisabled = disabledColors.includes(colorObj.name);
                    return (
                      <button
                        key={`sticky-color-${idx}-${colorObj.name}`}
                        type="button"
                        suppressHydrationWarning
                        onClick={() => handleColorClick(colorObj.name)}
                        disabled={isDisabled}
                        className={`w-7 h-7 rounded-full border-2 transition-all duration-150 relative ${
                          isSelected
                            ? "border-[#111111] scale-110 ring-2 ring-[#111111]/30 ring-offset-1 z-10"
                            : "border-neutral-300/90 hover:border-neutral-500 opacity-85 hover:opacity-100"
                        } ${isDisabled ? "opacity-30 cursor-not-allowed hover:border-neutral-300" : ""}`}
                        style={{ background: colorObj.background }}
                        title={isDisabled ? `${colorObj.name} - Out of Stock` : colorObj.name}
                      >
                        {isDisabled && (
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div className="w-full h-0.5 bg-neutral-400 rotate-45 transform origin-center" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Desktop: Full Size Selector */}
            {hasSizes && (
              <div className={`flex flex-col gap-1 min-w-0 ${hasColors ? "border-l border-neutral-200/80 pl-4" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`text-[9px] uppercase font-bold tracking-wider truncate ${sizeError && !activeSize ? "text-red-600" : "text-neutral-500"}`}>
                      {sizeLabel}
                    </span>
                    {sizeError && !activeSize && (
                      <span className="text-[9px] font-extrabold uppercase tracking-wider shrink-0 text-red-600 animate-pulse">
                        • Required
                      </span>
                    )}
                  </div>
                  {sizeChart && (
                    <button 
                      type="button"
                      suppressHydrationWarning
                      onClick={() => setShowSizeChart(true)}
                      className="flex items-center gap-1 text-blue-700 hover:text-blue-900 group transition-colors shrink-0"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-blue-700 shrink-0">
                        <rect x="2" y="8" width="20" height="8" rx="1" />
                        <line x1="6" y1="16" x2="6" y2="12" />
                        <line x1="10" y1="16" x2="10" y2="12" />
                        <line x1="14" y1="16" x2="14" y2="12" />
                        <line x1="18" y1="16" x2="18" y2="12" />
                      </svg>
                      <span className="text-[9px] font-black uppercase text-blue-700 group-hover:text-blue-900 underline underline-offset-2 tracking-wider whitespace-nowrap">SIZE CHART</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5 scrollbar-none" suppressHydrationWarning>
                  {sizes.map(size => {
                    const isSelected = activeSize === size;
                    const isDisabled = disabledSizes.includes(size);
                    return (
                      <button
                        key={`sticky-size-${size}`}
                        type="button"
                        suppressHydrationWarning
                        onClick={() => handleSizeClick(size)}
                        disabled={isDisabled}
                        className={`min-w-[32px] h-8 px-2 text-xs font-bold rounded-lg border transition-all duration-150 shrink-0 whitespace-nowrap ${
                          isDisabled 
                            ? "border-neutral-200 text-neutral-400 bg-neutral-100/50 cursor-not-allowed line-through" 
                            : isSelected 
                            ? "border-neutral-900 bg-neutral-900 text-white shadow-xs" 
                            : sizeError && !activeSize
                            ? "border-amber-400 bg-amber-50/40 text-neutral-800 hover:border-neutral-900"
                            : "border-neutral-200/90 text-neutral-700 bg-white/70 hover:bg-white hover:border-neutral-400"
                        }`}
                      >
                        {size}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Desktop CTA & Quantity */}
            <div className="flex items-center gap-2.5 ml-4 shrink-0">
              {/* Desktop Quantity Stepper */}
              {!(isOutOfStock || priceFormatted === "Contact for Price") && !hasAdded && (
                <div className="flex items-center border border-neutral-300 rounded-lg bg-neutral-50 h-[42px] overflow-hidden shadow-2xs">
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={handleDecreaseQuantity}
                    aria-disabled={quantity <= effectiveMin}
                    aria-label="Decrease quantity"
                    className={`w-8 h-full flex items-center justify-center text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/70 transition-colors text-sm font-black ${
                      quantity <= effectiveMin ? "opacity-35 cursor-not-allowed" : ""
                    }`}
                  >
                    -
                  </button>
                  <span className="w-8 text-center text-xs font-black text-neutral-900 select-none">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={handleIncreaseQuantity}
                    aria-disabled={typeof maxStock === "number" && quantity >= maxStock}
                    aria-label="Increase quantity"
                    className={`w-8 h-full flex items-center justify-center text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/70 transition-colors text-sm font-black ${
                      typeof maxStock === "number" && quantity >= maxStock ? "opacity-35 cursor-not-allowed" : ""
                    }`}
                  >
                    +
                  </button>
                </div>
              )}

              {hasAdded ? (
                <button 
                  type="button"
                  suppressHydrationWarning
                  onClick={() => router.push("/cart")} 
                  className="bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white px-8 py-3 rounded-xl font-black tracking-wider text-sm flex items-center gap-2 shadow-md transition-all whitespace-nowrap active:scale-95 animate-in zoom-in-95 duration-200"
                >
                  <CheckIcon className="w-4 h-4 stroke-[3]" />
                  <span>VIEW CART</span>
                  <ArrowRightIcon className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button 
                  type="button"
                  suppressHydrationWarning
                  onClick={handleAddToCartClick}
                  disabled={isOutOfStock || priceFormatted === "Contact for Price"}
                  className={`${
                    (isOutOfStock || priceFormatted === "Contact for Price")
                      ? 'bg-neutral-200 text-neutral-500 cursor-not-allowed border border-neutral-300' 
                      : 'bg-[#d9480f] hover:bg-[#b83b0a] text-white shadow-sm'
                  } px-8 py-3 rounded-lg font-extrabold uppercase tracking-wider text-sm flex items-center gap-2 transition-all whitespace-nowrap active:scale-[0.99]`}
                >
                  {!(isOutOfStock || priceFormatted === "Contact for Price") && <ShoppingCartIcon className="w-4 h-4" />}
                  <span>{priceFormatted === "Contact for Price" ? "PRICE UNAVAILABLE" : isOutOfStock ? "RESTOCKING SOON" : "ADD TO CART"}</span>
                </button>
              )}
            </div>
          </div>
        </div>

      </div>

      {/* Unified Responsive Variant & Size Validation Popup (Mobile Bottom Sheet / Desktop Modal) */}
      {openDropdown && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4">
          {/* Dark Backdrop Overlay */}
          <div
            className="fixed inset-0 bg-neutral-950/65 backdrop-blur-xs animate-in fade-in duration-200"
            onClick={closeDropdown}
          />

          {/* Solid Modal / Bottom Sheet */}
          <div
            role="dialog"
            aria-modal="true"
            aria-label={openDropdown === "color" ? "Select Color" : `Select ${sizeLabel}`}
            className="relative w-full sm:max-w-md md:max-w-lg z-[110] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-neutral-100 overflow-hidden flex flex-col max-h-[88vh] animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Mobile Pull Indicator */}
            <div className="w-12 h-1.5 bg-neutral-200 rounded-full mx-auto mt-2.5 mb-1 sm:hidden" />

            {/* Header with Product Preview */}
            <div className="relative p-4 sm:p-5 border-b border-neutral-100 flex items-start gap-3 sm:gap-4 bg-neutral-50/70">
              {(productImage || fallbackImage) && (
                <div className="relative w-16 h-16 sm:w-20 sm:h-20 bg-white rounded-xl border border-neutral-200/80 p-1 shrink-0 overflow-hidden shadow-2xs">
                  <Image
                    src={modalImageCandidates[Math.min(modalImgIdx, modalImageCandidates.length - 1)] || "/no-image.svg"}
                    alt={productName}
                    fill
                    sizes="80px"
                    unoptimized
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setModalImgIdx((prev) =>
                        prev + 1 < modalImageCandidates.length ? prev + 1 : prev
                      )
                    }
                    className="object-contain mix-blend-multiply p-0.5"
                  />
                </div>
              )}

              <div className="flex-1 min-w-0 pr-7">
                <h4 className="font-sans font-extrabold text-[11px] uppercase tracking-wider text-neutral-500">
                  {openDropdown === "color" ? "Select Color" : `Select ${sizeLabel}`}
                </h4>
                <p className="text-xs sm:text-sm font-bold text-neutral-900 line-clamp-2 leading-snug mt-0.5">
                  {productName}
                </p>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-sm sm:text-base font-black text-neutral-900 tracking-tight">
                    {displayedPriceFormatted}
                  </span>
                  {quantity > 1 && numericUnitPrice > 0 && (
                    <span className="text-xs text-neutral-500 font-medium">
                      ({priceFormatted} × {quantity})
                    </span>
                  )}
                  {originalPriceFormatted && discountBadge && (
                    <>
                      <span className="text-xs text-neutral-400 line-through font-semibold">
                        {originalPriceFormatted}
                      </span>
                      <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-sm bg-emerald-100 text-emerald-800">
                        {discountBadge} OFF
                      </span>
                    </>
                  )}
                </div>
                {openDropdown === "size" && hasColors && activeColor && (
                  <div className="inline-flex items-center gap-1.5 mt-1.5 text-[11px] font-semibold text-neutral-600">
                    <span
                      className="w-3 h-3 rounded-full border border-neutral-300 shrink-0"
                      style={{ background: colors.find((c) => c.name === activeColor)?.background || "#111" }}
                    />
                    <span className="truncate">Color: <strong className="text-neutral-900">{activeColor}</strong></span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={closeDropdown}
                className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white border border-neutral-200/80 flex items-center justify-center text-neutral-500 hover:text-neutral-900 active:bg-neutral-100 transition-colors cursor-pointer"
                aria-label="Close"
              >
                <XMarkIcon className="w-4 h-4 stroke-2" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Validation alert banner when triggered from Add to Cart without size */}
              {openDropdown === "size" && sizeError && !activeSize && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
                  <span>Please select a {sizeLabel.toLowerCase()} to add this item to your cart.</span>
                </div>
              )}

              {/* Color Swatches */}
              {openDropdown === "color" && colors && colors.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] uppercase font-bold tracking-wider text-neutral-500">
                    <span>SELECTED COLOR:</span>
                    <span className="text-neutral-900 font-black">{activeColor}</span>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap py-1">
                    {colors.map((colorObj, idx) => {
                      const isSelected = activeColor === colorObj.name;
                      const isDisabled = disabledColors.includes(colorObj.name);
                      return (
                        <button
                          key={`sheet-color-${idx}-${colorObj.name}`}
                          type="button"
                          onClick={() => handleColorClick(colorObj.name)}
                          disabled={isDisabled}
                          className={`w-11 h-11 rounded-full border-2 transition-transform duration-75 active:scale-90 relative flex items-center justify-center select-none cursor-pointer ${
                            isSelected
                              ? "border-brand scale-110 ring-3 ring-brand/25 ring-offset-2 z-10 shadow-sm"
                              : "border-neutral-300 hover:border-neutral-500 opacity-90 hover:opacity-100"
                          } ${isDisabled ? "opacity-30 cursor-not-allowed hover:border-neutral-300" : ""}`}
                          style={{ background: colorObj.background }}
                          title={isDisabled ? `${colorObj.name} - Out of Stock` : colorObj.name}
                        >
                          {isSelected && (
                            <CheckIcon className={`w-4 h-4 ${colorObj.name.toLowerCase() === "white" ? "text-black" : "text-white"} drop-shadow-xs`} />
                          )}
                          {isDisabled && (
                            <div className="absolute inset-0 flex items-center justify-center">
                              <div className="w-full h-0.5 bg-neutral-400 rotate-45 transform origin-center" />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Size Swatches */}
              {openDropdown === "size" && sizes && sizes.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between text-[11px] uppercase font-bold tracking-wider">
                    <div className="flex items-center gap-1.5 text-neutral-500">
                      <span>{sizeLabel}:</span>
                      <span className={`font-black ${sizeError && !activeSize ? "text-red-600" : "text-neutral-900"}`}>
                        {activeSize || "Please Select"}
                      </span>
                    </div>
                    {sizeChart && (
                      <button
                        type="button"
                        onClick={() => {
                          closeDropdown();
                          setShowSizeChart(true);
                        }}
                        className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 font-bold uppercase tracking-wider cursor-pointer hover:underline text-[10px] whitespace-nowrap active:opacity-75"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-blue-700 shrink-0">
                          <rect x="2" y="8" width="20" height="8" rx="1" />
                          <line x1="6" y1="16" x2="6" y2="12" />
                          <line x1="10" y1="16" x2="10" y2="12" />
                          <line x1="14" y1="16" x2="14" y2="12" />
                          <line x1="18" y1="16" x2="18" y2="12" />
                        </svg>
                        <span className="whitespace-nowrap">Size Chart</span>
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5 py-1">
                    {sizes.map((size) => {
                      const isSelected = activeSize === size;
                      const isDisabled = disabledSizes.includes(size);
                      return (
                        <button
                          key={`sheet-size-${size}`}
                          type="button"
                          onClick={() => handleSizeClick(size)}
                          disabled={isDisabled}
                          className={`min-h-[44px] py-1.5 px-2 text-xs font-extrabold rounded-xl border transition-all duration-75 active:scale-95 select-none flex flex-col items-center justify-center cursor-pointer ${
                            isDisabled
                              ? "border-dashed border-neutral-200 text-neutral-400 bg-neutral-100/60 cursor-not-allowed line-through"
                              : isSelected
                              ? "border-neutral-900 bg-neutral-900 text-white shadow-md ring-2 ring-neutral-900 ring-offset-1"
                              : sizeError
                              ? "border-amber-400 bg-amber-50/50 text-neutral-900 hover:border-neutral-900"
                              : "border-neutral-200 text-neutral-800 bg-white hover:border-neutral-400 hover:bg-neutral-50 active:bg-neutral-100"
                          }`}
                        >
                          <span>{size}</span>
                          {isDisabled && (
                            <span className="text-[8px] font-semibold tracking-tighter text-neutral-400 uppercase leading-none mt-0.5 no-underline">
                              Sold Out
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Footer CTAs inside Modal / Bottom Sheet */}
            {openDropdown && (
              <div className="p-4 sm:p-5 border-t border-neutral-100 bg-neutral-50/70 space-y-3">
                {/* Modal Quantity Stepper */}
                {!(isOutOfStock || priceFormatted === "Contact for Price") && (
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-600">Quantity</span>
                      {typeof maxStock === "number" && (
                        <span className="text-[10px] text-neutral-400 font-medium">
                          {maxStock > 0 ? `${maxStock} available in stock` : "Out of stock"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center border border-neutral-200 rounded-lg overflow-hidden bg-white shadow-2xs">
                      <button
                        type="button"
                        onClick={handleDecreaseQuantity}
                        disabled={quantity <= 1}
                        className="w-9 h-8 flex items-center justify-center text-neutral-700 hover:bg-neutral-100 disabled:opacity-30 disabled:cursor-not-allowed font-black text-sm active:scale-95"
                        aria-label="Decrease quantity"
                      >
                        -
                      </button>
                      <span className="w-9 text-center font-black text-xs text-neutral-900 select-none">
                        {quantity}
                      </span>
                      <button
                        type="button"
                        onClick={handleIncreaseQuantity}
                        disabled={typeof maxStock === "number" && quantity >= maxStock}
                        className="w-9 h-8 flex items-center justify-center text-neutral-700 hover:bg-neutral-100 disabled:opacity-30 disabled:cursor-not-allowed font-black text-sm active:scale-95"
                        aria-label="Increase quantity"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddToCartClick}
                    disabled={isOutOfStock || priceFormatted === "Contact for Price"}
                    className={`w-full py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98] cursor-pointer ${
                      isOutOfStock || priceFormatted === "Contact for Price"
                        ? "bg-neutral-200 text-neutral-500 cursor-not-allowed shadow-none"
                        : "bg-[#d9480f] hover:bg-[#b83b0a] text-white"
                    }`}
                  >
                    <ShoppingBagIcon className="w-4 h-4 shrink-0" />
                    <span>
                      {priceFormatted === "Contact for Price"
                        ? "UNAVAILABLE"
                        : isOutOfStock
                        ? "RESTOCKING SOON"
                        : quantity > 1
                        ? `ADD TO CART • ${displayedPriceFormatted}`
                        : "ADD TO CART"}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Responsive Size Chart Modal */}
      <SizeChartModal
        isOpen={showSizeChart}
        onClose={() => setShowSizeChart(false)}
        sizeChart={sizeChart}
        productName={productName}
      />
    </div>
  );
});

StickyFooterBar.displayName = "StickyFooterBar";
