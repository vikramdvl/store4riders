"use client";

import React, { useState } from "react";
import Link from "next/link";
import { StarIcon } from "@heroicons/react/24/solid";
import { ColorOption } from "../types/product-detail.types";
import { cleanRichContent, handleRichTextClick } from "@/core/utils/cleanRichContent";
import { formatOrderLimitLabel } from "@store4riders/shared-utils";

interface ProductInfoProps {
  id: string;
  category: string;
  brand?: string;
  brandSlug?: string;
  brandLogo?: string;
  rating: number;
  name: string;
  originalPriceFormatted?: string;
  discountBadge?: string;
  priceFormatted: string;
  shortDescription: string;
  colors?: ColorOption[];
  sizes?: string[];
  selectedColor?: string;
  selectedSize?: string;
  disabledColors?: string[];
  disabledSizes?: string[];
  sizeChart?: string;
  isFreeShipping?: boolean;
  shippingFee?: number;
  sku?: string;
  availableStock?: number | null;
  stockStatus?: number;
  allowBackorders?: boolean;
  minCartQty?: number;
  maxCartQty?: number;
  onColorChange?: (color: string) => void;
  onSizeChange?: (size: string) => void;
  compareItem?: CompareProductItem;
}

import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { apiClient } from "@/core/api/client";
import { useQueryClient } from "@tanstack/react-query";
import { useWishlist } from "@/core/hooks/useWishlist";
import { useAuthStore } from "@/stores/useAuthStore";
import { CompareButton } from "@/components/ui/CompareButton";
import type { CompareProductItem } from "@/stores/useCompareStore";

export const ProductInfo: React.FC<ProductInfoProps> = ({
  id,
  category,
  brand,
  brandSlug,
  brandLogo,
  rating,
  name,
  originalPriceFormatted,
  discountBadge,
  priceFormatted,
  shortDescription,
  colors,
  sizes,
  selectedColor,
  selectedSize,
  disabledColors = [],
  disabledSizes = [],
  sizeChart,
  isFreeShipping = false,
  shippingFee,
  sku,
  availableStock = null,
  stockStatus = 1,
  allowBackorders = false,
  minCartQty,
  maxCartQty,
  onColorChange,
  onSizeChange,
  compareItem,
}) => {
  const router = useRouter();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const [showReadMore, setShowReadMore] = useState(false);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const descRef = React.useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const { data: wishlistIds = [] } = useWishlist();

  React.useEffect(() => {
    setIsWishlisted(wishlistIds.includes(id));
  }, [wishlistIds, id]);

  React.useEffect(() => {
    if (descRef.current) {
      if (descRef.current.scrollHeight > descRef.current.clientHeight) {
        setShowReadMore(true);
      }
    }
  }, [shortDescription]);

  const handleScrollToDetailedDescription = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("expand-product-detail-description"));
      const el =
        document.getElementById("product-detail-description") ||
        document.getElementById("product-description-card");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  };

  return (
    <>
      <div className="flex flex-col gap-1.5">
        {/* Header: Brand (Left) & Rating (Right) */}
        <div className="flex items-center justify-between gap-3 min-h-[20px]">
          {brand ? (
            brandSlug ? (
              <Link
                href={`/brands/${brandSlug}`}
                className="inline-flex items-center gap-1.5 group text-[11px] md:text-xs font-black uppercase tracking-wider text-neutral-500 hover:text-blue-700 transition-colors"
                title={`Explore ${brand} collection`}
              >
                <span className="text-[10px] font-semibold text-neutral-400 normal-case tracking-normal">Brand:</span>
                <span className="text-blue-700 group-hover:underline underline-offset-2 font-black">
                  {brand}
                </span>
              </Link>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-[11px] md:text-xs font-black uppercase tracking-wider text-neutral-500">
                <span className="text-[10px] font-semibold text-neutral-400 normal-case tracking-normal">Brand:</span>
                <span className="text-blue-700 font-black">{brand}</span>
              </div>
            )
          ) : (
            <div />
          )}
          {rating > 0 ? (
            <div 
              onClick={() => {
                const visibleEl = Array.from(
                  document.querySelectorAll('[id="customer-reviews"], [id="customer-reviews-section"]')
                ).find((el) => (el as HTMLElement).offsetParent !== null) as HTMLElement | undefined;
                visibleEl?.scrollIntoView({ behavior: "smooth", block: "center" });
              }}
              className="flex items-center gap-1 bg-yellow-100/50 px-1.5 py-0.5 rounded-sm cursor-pointer hover:bg-yellow-200/50 transition-colors"
              title="Click to view customer reviews"
            >
              <StarIcon className="w-3.5 h-3.5 text-[#FFD700]" />
              <span className="text-[11px] font-bold text-neutral-700">{rating.toFixed(1)}</span>
            </div>
          ) : (
            <div 
              onClick={() => {
                const visibleEl = Array.from(
                  document.querySelectorAll('[id="customer-reviews"], [id="customer-reviews-section"]')
                ).find((el) => (el as HTMLElement).offsetParent !== null) as HTMLElement | undefined;
                visibleEl?.scrollIntoView({ behavior: "smooth", block: "center" });
                window.dispatchEvent(new CustomEvent("open-write-review-modal"));
              }}
              className="flex items-center gap-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-widest cursor-pointer hover:text-blue-700 transition-colors group"
              title="Click to write the first review"
            >
              <StarIcon className="w-3 h-3 text-neutral-300 group-hover:text-amber-400 transition-colors" />
              <span>Be the first to review</span>
            </div>
          )}
        </div>

        {/* Title (Max 3 lines, shows full on hover) */}
        <h1
          title={name}
          className="font-heading font-semibold text-[17px] sm:text-[19px] md:text-[20px] uppercase tracking-tight text-neutral-900 leading-snug line-clamp-3 cursor-help"
        >
          {name}
        </h1>

        {/* Pricing (Side by Side) */}
        <div className="flex items-center justify-between w-full mt-0.5">
          <div className="flex items-baseline gap-2">
            <span className="font-sans font-extrabold text-neutral-900 text-lg md:text-xl">
              {priceFormatted}
            </span>
            {originalPriceFormatted && discountBadge && (
              <>
                <span className="text-neutral-400 line-through text-xs md:text-sm font-medium">
                  {originalPriceFormatted}
                </span>
                <span className="bg-orange-600 text-white text-[8.5px] font-bold px-1.5 py-0.5 rounded-sm relative -top-0.5">
                  {discountBadge} OFF
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {compareItem && <CompareButton item={compareItem} size="md" showCompareLink />}
            <button
              suppressHydrationWarning
              onClick={(e) => {
                e.preventDefault();
                if (!isAuthenticated) {
                  toast.error("Please login to save to wishlist");
                  const currentPath = typeof window !== "undefined" ? window.location.pathname : `/products/${id}`;
                  router.push(`/login?redirect=${encodeURIComponent(currentPath)}`);
                  return;
                }

                const prev = isWishlisted;
                setIsWishlisted(!prev);

                apiClient.post("/wishlist/toggle", { productId: id })
                  .then((res) => {
                    queryClient.invalidateQueries({ queryKey: ["wishlist_ids"] });
                    queryClient.invalidateQueries({ queryKey: ["wishlist"] });
                    if (res.data?.data?.added || !prev) {
                      toast.success("Saved to wishlist!");
                    } else {
                      toast.error("Removed from wishlist");
                    }
                  })
                  .catch((err) => {
                    setIsWishlisted(prev); // revert on error
                    if (err.response?.status === 401) {
                      toast.error("Please login to save to wishlist");
                      const currentPath = typeof window !== "undefined" ? window.location.pathname : `/products/${id}`;
                      router.push(`/login?redirect=${encodeURIComponent(currentPath)}`);
                    } else {
                      toast.error("Failed to update wishlist");
                    }
                  });
              }}
              className={`flex items-center justify-center w-8 h-8 rounded-full transition-all active:scale-95 border ${isWishlisted
                  ? "text-red-500 bg-red-50 border-red-200 shadow-sm"
                  : "text-neutral-400 bg-neutral-50 border-neutral-200 hover:text-brand hover:bg-red-50 hover:border-red-200"
                }`}
              title={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
              aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill={isWishlisted ? "currentColor" : "none"} viewBox="0 0 24 24" strokeWidth={isWishlisted ? 0 : 2} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
              </svg>
            </button>
          </div>
        </div>

        {/* Live SKU & Stock Availability Indicator (updates immediately on variant change) */}
        {(sku || availableStock !== null || stockStatus === 0) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold mt-1">
            {sku && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-100 border border-neutral-200 text-neutral-500 font-mono text-[10.5px]">
                SKU: <span className="text-neutral-800 font-semibold">{sku}</span>
              </span>
            )}
            {!allowBackorders && (availableStock === 0 || stockStatus === 0) ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 font-bold uppercase tracking-wide text-[10px]">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                Out of Stock
              </span>
            ) : !allowBackorders && availableStock !== null && availableStock > 0 && availableStock <= 5 ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-bold text-[10.5px]">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                Only {availableStock} left in stock
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-[10.5px]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                In Stock
              </span>
            )}
            {(() => {
              const limitLabel = formatOrderLimitLabel(minCartQty, maxCartQty);
              return limitLabel ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-neutral-100 border border-neutral-200 text-neutral-700 font-semibold text-[10.5px]">
                  {limitLabel}
                </span>
              ) : null;
            })()}
          </div>
        )}

        {/* Trust Badges - Modern Tactile Clay Cards (MOBILE ONLY) */}
        <div className={`grid md:hidden ${(shippingFee && shippingFee > 0) || isFreeShipping ? 'grid-cols-3 gap-2 sm:gap-3.5' : 'grid-cols-2 gap-2 sm:gap-3.5'} w-full my-2.5`}>
          {/* 1. COD & EMI available */}
          <div className="flex flex-col items-center justify-center text-center p-2 sm:p-2.5 rounded-xl bg-gradient-to-b from-neutral-50/90 to-neutral-100/70 border border-neutral-200/70 shadow-[0_2px_4px_rgba(0,0,0,0.03),inset_0_1px_0_rgba(255,255,255,0.9)] hover:shadow-xs hover:border-orange-200 transition-all group">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-orange-50 border border-orange-100/80 flex items-center justify-center shadow-2xs mb-1.5 shrink-0 group-hover:scale-105 transition-transform">
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-orange-500 shrink-0">
                <path d="M4.5 3.75a3 3 0 0 0-3 3v.75h21v-.75a3 3 0 0 0-3-3h-15Z" />
                <path fillRule="evenodd" d="M22.5 9.75h-21v7.5a3 3 0 0 0 3 3h15a3 3 0 0 0 3-3v-7.5Zm-18 3.75a.75.75 0 0 1 .75-.75h6a.75.75 0 0 1 0 1.5h-6a.75.75 0 0 1-.75-.75Zm.75 2.25a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5h-3Z" clipRule="evenodd" />
              </svg>
            </div>
            <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-800 leading-tight">
              COD & EMI Available
            </span>
          </div>

          {/* 2. 100% genuine products */}
          <div className="flex flex-col items-center justify-center text-center p-2 sm:p-2.5 rounded-xl bg-gradient-to-b from-neutral-50/90 to-neutral-100/70 border border-neutral-200/70 shadow-[0_2px_4px_rgba(0,0,0,0.03),inset_0_1px_0_rgba(255,255,255,0.9)] hover:shadow-xs hover:border-blue-200 transition-all group">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-blue-50 border border-blue-100/80 flex items-center justify-center shadow-2xs mb-1.5 shrink-0 group-hover:scale-105 transition-transform">
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-blue-600 shrink-0">
                <path d="m23 12-2.44-2.78.34-3.68-3.61-.82-1.89-3.18L12 3 8.6 1.54 6.71 4.72l-3.61.81.34 3.68L1 12l2.44 2.78-.34 3.69 3.61.82 1.89 3.18L12 21l3.4 1.46 1.89-3.18 3.61-.82-.34-3.68L23 12zm-13 5-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z" />
              </svg>
            </div>
            <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-800 leading-tight">
              100% Genuine
            </span>
          </div>

          {/* 3. Shipping badge (configured charge or Free Shipping) */}
          {shippingFee && shippingFee > 0 ? (
            <div className="flex flex-col items-center justify-center text-center p-2 sm:p-2.5 rounded-xl bg-gradient-to-b from-amber-50/80 to-amber-100/50 border border-amber-200/80 shadow-[0_2px_4px_rgba(0,0,0,0.03),inset_0_1px_0_rgba(255,255,255,0.9)] hover:shadow-xs transition-all group">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-amber-50 border border-amber-200/80 flex items-center justify-center shadow-2xs mb-1.5 shrink-0 group-hover:scale-105 transition-transform">
                <svg viewBox="0 0 256 256" fill="currentColor" className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-amber-600 shrink-0">
                  <path d="M244.8,111.37l-25-35.75A15.91,15.91,0,0,0,206.67,69.5H176V56a16,16,0,0,0-16-16H24A16,16,0,0,0,8,56V184a16,16,0,0,0,16,16H42.79a32,32,0,1,0,58.42,0h53.58a32,32,0,1,0,58.42,0H232a16,16,0,0,0,16-16V117.8A16,16,0,0,0,244.8,111.37ZM72,216a16,16,0,1,1,16-16A16,16,0,0,1,72,216Zm112,0a16,16,0,1,1,16-16A16,16,0,0,1,184,216Zm48-32H213.21a32,32,0,1,0-58.42,0H176V85.5h30.67l25.33,36.19Z" />
                </svg>
              </div>
              <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-800 leading-tight">
                ₹{Number(shippingFee).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Shipping
              </span>
            </div>
          ) : isFreeShipping ? (
            <div className="flex flex-col items-center justify-center text-center p-2 sm:p-2.5 rounded-xl bg-gradient-to-b from-neutral-50/90 to-neutral-100/70 border border-neutral-200/70 shadow-[0_2px_4px_rgba(0,0,0,0.03),inset_0_1px_0_rgba(255,255,255,0.9)] hover:shadow-xs hover:border-emerald-200 transition-all group">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-50 border border-emerald-100/80 flex items-center justify-center shadow-2xs mb-1.5 shrink-0 group-hover:scale-105 transition-transform">
                <svg viewBox="0 0 256 256" fill="currentColor" className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-emerald-600 shrink-0">
                  <path d="M244.8,111.37l-25-35.75A15.91,15.91,0,0,0,206.67,69.5H176V56a16,16,0,0,0-16-16H24A16,16,0,0,0,8,56V184a16,16,0,0,0,16,16H42.79a32,32,0,1,0,58.42,0h53.58a32,32,0,1,0,58.42,0H232a16,16,0,0,0,16-16V117.8A16,16,0,0,0,244.8,111.37ZM72,216a16,16,0,1,1,16-16A16,16,0,0,1,72,216Zm112,0a16,16,0,1,1,16-16A16,16,0,0,1,184,216Zm48-32H213.21a32,32,0,1,0-58.42,0H176V85.5h30.67l25.33,36.19Z" />
                </svg>
              </div>
              <span className="text-[9.5px] sm:text-[10.5px] font-bold text-neutral-800 leading-tight">
                Free Shipping
              </span>
            </div>
          ) : null}
        </div>

        {/* Trust Badges - Clean Horizontal List (DESKTOP ONLY) */}
        <div className="hidden md:flex flex-wrap items-center gap-4 w-full my-2.5">
          {/* 1. 100% genuine products */}
          <div className="flex items-center gap-1.5">
            <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 text-blue-600 shrink-0">
              <path d="m23 12-2.44-2.78.34-3.68-3.61-.82-1.89-3.18L12 3 8.6 1.54 6.71 4.72l-3.61.81.34 3.68L1 12l2.44 2.78-.34 3.69 3.61.82 1.89 3.18L12 21l3.4 1.46 1.89-3.18 3.61-.82-.34-3.68L23 12zm-13 5-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z" />
            </svg>
            <span className="text-xs font-bold text-[#374151]">
              100% Genuine
            </span>
          </div>

          {/* 2. COD & EMI available */}
          <div className="flex items-center gap-1.5">
            <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 text-orange-500 shrink-0">
              <path d="M4.5 3.75a3 3 0 0 0-3 3v.75h21v-.75a3 3 0 0 0-3-3h-15Z" />
              <path fillRule="evenodd" d="M22.5 9.75h-21v7.5a3 3 0 0 0 3 3h15a3 3 0 0 0 3-3v-7.5Zm-18 3.75a.75.75 0 0 1 .75-.75h6a.75.75 0 0 1 0 1.5h-6a.75.75 0 0 1-.75-.75Zm.75 2.25a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5h-3Z" clipRule="evenodd" />
            </svg>
            <span className="text-xs font-bold text-[#374151]">
              COD & EMI Available
            </span>
          </div>

          {/* 3. Shipping badge (configured charge or Free shipping) */}
          {shippingFee && shippingFee > 0 ? (
            <div className="flex items-center gap-1.5">
              <svg viewBox="0 0 256 256" fill="currentColor" className="w-4 h-4 text-amber-600 shrink-0">
                <path d="M244.8,111.37l-25-35.75A15.91,15.91,0,0,0,206.67,69.5H176V56a16,16,0,0,0-16-16H24A16,16,0,0,0,8,56V184a16,16,0,0,0,16,16H42.79a32,32,0,1,0,58.42,0h53.58a32,32,0,1,0,58.42,0H232a16,16,0,0,0,16-16V117.8A16,16,0,0,0,244.8,111.37ZM72,216a16,16,0,1,1,16-16A16,16,0,0,1,72,216Zm112,0a16,16,0,1,1,16-16A16,16,0,0,1,184,216Zm48-32H213.21a32,32,0,1,0-58.42,0H176V85.5h30.67l25.33,36.19Z" />
              </svg>
              <span className="text-xs font-bold text-[#374151]">
                Shipping: ₹{Number(shippingFee).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
              </span>
            </div>
          ) : isFreeShipping ? (
            <div className="flex items-center gap-1.5">
              <svg viewBox="0 0 256 256" fill="currentColor" className="w-4 h-4 text-emerald-600 shrink-0">
                <path d="M244.8,111.37l-25-35.75A15.91,15.91,0,0,0,206.67,69.5H176V56a16,16,0,0,0-16-16H24A16,16,0,0,0,8,56V184a16,16,0,0,0,16,16H42.79a32,32,0,1,0,58.42,0h53.58a32,32,0,1,0,58.42,0H232a16,16,0,0,0,16-16V117.8A16,16,0,0,0,244.8,111.37ZM72,216a16,16,0,1,1,16-16A16,16,0,0,1,72,216Zm112,0a16,16,0,1,1,16-16A16,16,0,0,1,184,216Zm48-32H213.21a32,32,0,1,0-58.42,0H176V85.5h30.67l25.33,36.19Z" />
              </svg>
              <span className="text-xs font-bold text-[#374151]">
                Free shipping
              </span>
            </div>
          ) : null}
        </div>

        {/* Short Description (Collapsible) */}
        {shortDescription && (
          <div className="mt-1 relative">
            <div
              ref={descRef}
              onClick={(e) => handleRichTextClick(e, router)}
              className={`text-neutral-600 text-[13px] md:text-[14px] leading-relaxed font-sans text-left [&_p]:text-left [&_a]:text-blue-600 [&_a]:underline hover:[&_a]:text-blue-800 [&_a]:font-medium [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 ${isDescExpanded ? "" : "line-clamp-3"}`}
              dangerouslySetInnerHTML={{ __html: cleanRichContent(shortDescription) }}
            />
            <div className="flex items-center justify-between w-full mt-1">
              {showReadMore ? (
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => setIsDescExpanded(!isDescExpanded)}
                  className="text-[10px] font-extrabold text-blue-700 hover:text-blue-900 uppercase tracking-wider hover:underline transition-all flex items-center gap-1 py-0.5 cursor-pointer text-left"
                >
                  {isDescExpanded ? "READ LESS" : "READ MORE"}
                </button>
              ) : (
                <div />
              )}
              <button
                type="button"
                suppressHydrationWarning
                onClick={handleScrollToDetailedDescription}
                className="text-[10px] font-extrabold text-blue-700 hover:text-blue-900 uppercase tracking-wider hover:underline transition-all flex items-center gap-1 py-0.5 cursor-pointer text-right ml-auto"
              >
                Detailed Description
              </button>
            </div>
          </div>
        )}



      </div>
    </>
  );
};
