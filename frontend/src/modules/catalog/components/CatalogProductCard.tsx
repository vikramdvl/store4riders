"use client";

import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { StarIcon, ShoppingBagIcon, CheckIcon } from "@heroicons/react/24/solid";
import { CatalogProduct } from "../types/catalog.types";
import { useCartStore } from "@/stores/useCartStore";
import { DeferredMedia } from "@/components/ui/DeferredMedia";
import { parseColorToBackground, isValidCssSwatch } from "@/core/utils/colorSwatchHelper";
import { getProductCandidateImages, toCatalogCdnWebpUrl } from "@/core/utils/mediaUrlHelper";

const QuickAddModal = dynamic(
  () => import("./QuickAddModal").then((mod) => mod.QuickAddModal),
  { ssr: false }
);

const FALLBACK_IMAGE = "/no-image.svg";

const resolveSwatchBg = (bg?: string, name?: string): string => {
  return (bg && isValidCssSwatch(bg)) ? bg : parseColorToBackground(name || "");
};

export const CatalogProductCard: React.FC<{ product: CatalogProduct; priority?: boolean; deferImage?: boolean }> = ({ product, priority = false, deferImage = false }) => {
  const router = useRouter();
  const [imgSrc, setImgSrc] = useState(() => toCatalogCdnWebpUrl(product.imageUrl) || product.imageUrl);
  const [fadeKey, setFadeKey] = useState(0);
  const triedUrlsRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    setImgSrc(toCatalogCdnWebpUrl(product.imageUrl) || product.imageUrl);
    setFadeKey(prev => prev + 1);
    triedUrlsRef.current.clear();
  }, [product.imageUrl]);

  const handleImageError = () => {
    if (imgSrc) {
      triedUrlsRef.current.add(imgSrc);
    }
    if (product.imageUrl && !triedUrlsRef.current.has(product.imageUrl)) {
      setImgSrc(product.imageUrl);
      setFadeKey((prev) => prev + 1);
      return;
    }
    if (product.rawProduct) {
      const candidates = getProductCandidateImages(product.rawProduct);
      const nextCandidate = candidates.find((url) => url && !triedUrlsRef.current.has(url));
      if (nextCandidate) {
        setImgSrc(nextCandidate);
        setFadeKey((prev) => prev + 1);
        return;
      }
    }
    setImgSrc(FALLBACK_IMAGE);
  };
  const [isAdded, setIsAdded] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const addItem = useCartStore((state) => state.addItem);
  const [selectedColorName, setSelectedColorName] = useState<string | null>(null);

  // Deduplicate product colors so duplicate swatches never appear
  const uniqueColors = React.useMemo(() => {
    if (!product.colors || product.colors.length === 0) return [];
    const seenNames = new Set<string>();
    const seenVisuals = new Set<string>();
    const result: typeof product.colors = [];

    for (const colorObj of product.colors) {
      if (!colorObj || !colorObj.name) continue;
      const normName = colorObj.name.trim().toLowerCase();
      const resolvedBg = resolveSwatchBg(colorObj.background, colorObj.name);
      const visualKey = `${resolvedBg}::${colorObj.imageUrl || ""}`;

      if (seenNames.has(normName) || (colorObj.imageUrl && seenVisuals.has(visualKey))) {
        continue;
      }

      seenNames.add(normName);
      if (colorObj.imageUrl) seenVisuals.add(visualKey);
      result.push(colorObj);
    }
    return result;
  }, [product.colors]);

  const updateImage = (newUrl: string) => {
    const cdnUrl = toCatalogCdnWebpUrl(newUrl) || newUrl;
    if (cdnUrl && cdnUrl !== imgSrc) {
      setImgSrc(cdnUrl);
      setFadeKey(prev => prev + 1);
    }
  };

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (product.isSoldOut) return;
    setIsQuickAddOpen(true);
  };

  const dynamicHref = React.useMemo(() => {
    if (!selectedColorName) return product.productUrl;
    const [rawPath, rawQuery = ""] = product.productUrl.split("?");
    const basePath = product.rawSlug ? `/${product.rawSlug}` : rawPath;
    const urlParams = new URLSearchParams(rawQuery);
    urlParams.set("color", selectedColorName);
    return `${basePath}?${urlParams.toString()}`;
  }, [selectedColorName, product.productUrl, product.rawSlug]);

  return (
    <div className="group w-full relative select-none">
      {/* Absolute Link covering the entire card to handle routing without wrapping interactive elements */}
      <Link 
        href={dynamicHref} 
        prefetch={false}
        className="absolute inset-0 z-0"
        aria-label={`View ${product.name}`}
      />

      {/* 1. MOBILE & TABLET CARD (Portrait Aspect with Bottom Gradient Overlay & Orange Rating Badge) */}
      <div className="lg:hidden relative aspect-[4/5] w-full bg-[#f4f4f4] overflow-hidden rounded-lg border border-neutral-200/70 shadow-xs pointer-events-none z-10">
        {deferImage ? (
          <DeferredMedia rootMargin="150px 0px" className="w-full h-full relative">
            <Image
              key={`mob-${fadeKey}`}
              src={imgSrc}
              alt={product.name}
              fill
              priority={priority}
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : "auto"}
              sizes="(max-width: 640px) 50vw, (max-width: 1280px) 50vw, 25vw"
              className="object-cover group-active:scale-95 transition-opacity duration-200"
              onError={handleImageError}
              unoptimized={true}
              referrerPolicy="no-referrer"
            />
          </DeferredMedia>
        ) : (
          <Image
            key={`mob-${fadeKey}`}
            src={imgSrc}
            alt={product.name}
            fill
            priority={priority}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            sizes="(max-width: 640px) 50vw, (max-width: 1280px) 50vw, 25vw"
            className="object-cover group-active:scale-95 transition-opacity duration-200"
            onError={handleImageError}
            unoptimized={true}
            referrerPolicy="no-referrer"
          />
        )}

        {/* Top-Left Badge (Single clean badge: Sold Out > Bestseller > Featured > Sale) */}
        {(product.isSoldOut || product.isBestSeller || product.showFeaturedBadge || product.discountBadge) && (
          <div className="absolute top-2 left-2 z-10 flex flex-col items-start">
            {product.isSoldOut ? (
              <div className="bg-neutral-900/90 backdrop-blur-xs text-white text-[9px] font-bold px-2 py-0.5 rounded-sm shadow-xs tracking-wider uppercase leading-none max-w-full truncate">
                SOLD OUT
              </div>
            ) : product.isBestSeller ? (
              <div className="bg-banner text-white text-[9px] font-bold px-2 py-0.5 rounded-sm shadow-xs tracking-wider uppercase leading-none max-w-full truncate">
                BESTSELLER
              </div>
            ) : product.showFeaturedBadge ? (
              <div className="bg-neutral-900/90 text-white text-[9px] font-bold px-2 py-0.5 rounded-sm shadow-xs tracking-wider uppercase leading-none max-w-full truncate">
                FEATURED
              </div>
            ) : product.discountBadge ? (
              <div className="bg-[#DC2626] text-white text-[9px] font-bold px-2 py-0.5 rounded-sm shadow-xs tracking-wider uppercase leading-none max-w-full truncate">
                SALE • {product.discountBadge} OFF
              </div>
            ) : null}
          </div>
        )}

        {/* Solid Orange Rating Badge (only shown when product has reviews) */}
        {Number(product.rating) > 0 && (
          <div className="absolute top-2 right-2 bg-banner text-white text-[9px] font-black px-1.5 py-0.5 rounded-sm flex items-center gap-0.5 shadow-xs z-10">
            <StarIcon className="w-2.5 h-2.5 text-white" />
            <span>{Number(product.rating).toFixed(1)}</span>
          </div>
        )}

        {/* Bottom Dark Gradient Overlay with Product Name & Price */}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-2.5 pt-10 z-10 flex flex-col justify-end">
          {product.colors && product.colors.length > 0 && (
            <div className="flex items-center gap-1 mb-1.5 pointer-events-auto w-fit bg-white/95 backdrop-blur-md px-2 py-0.5 rounded-full border border-neutral-200/90 shadow-xs">
              {product.colors.slice(0, 4).map((colorObj, idx) => (
                <button
                  key={`${idx}-${colorObj.name}`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedColorName(colorObj.name);
                    updateImage(colorObj.imageUrl || product.imageUrl);
                  }}
                  className={`w-4 h-4 rounded-[3px] border border-black/15 shadow-2xs transition-all ${
                    selectedColorName === colorObj.name
                      ? "ring-2 ring-neutral-900 ring-offset-1 ring-offset-white scale-110 z-10"
                      : "hover:scale-105"
                  }`}
                  style={{ background: resolveSwatchBg(colorObj.background, colorObj.name) }}
                  title={colorObj.name}
                  aria-label={`View ${colorObj.name} variant`}
                />
              ))}
              {product.colors.length > 4 && (
                <span className="text-[9px] text-neutral-700 font-bold ml-0.5">+{product.colors.length - 4}</span>
              )}
            </div>
          )}
          <p className="text-[11px] font-bold text-white line-clamp-1 leading-snug drop-shadow-xs">
            {product.name}
          </p>
          <div className="flex items-center justify-between gap-1.5 mt-0.5">
            <div className="flex items-baseline gap-1.5 min-w-0 flex-wrap">
              <p className="text-xs font-black text-white/95 drop-shadow-xs">
                {product.priceFormatted}
              </p>
              {product.originalPriceFormatted && (
                <p className="text-[10px] font-medium text-white/65 line-through drop-shadow-xs">
                  {product.originalPriceFormatted}
                </p>
              )}
              {(product.isBestSeller || product.showFeaturedBadge) && product.discountBadge && !product.isSoldOut && (
                <span className="bg-[#DC2626] text-white text-[8px] font-bold px-1 py-0.5 rounded-xs leading-none uppercase tracking-wide whitespace-nowrap">
                  {product.discountBadge} OFF
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleQuickAdd}
              disabled={product.isSoldOut}
              aria-label={product.isSoldOut ? "Sold out" : "Quick add to cart"}
              className={`pointer-events-auto p-1.5 rounded-full text-white shadow-md transition-transform flex items-center justify-center shrink-0 ${
                product.isSoldOut
                  ? "bg-neutral-600/80 cursor-not-allowed opacity-70"
                  : "bg-banner active:scale-90 hover:bg-orange-600"
              }`}
            >
              <ShoppingBagIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. DESKTOP CARD (Standard E-Commerce Clean Layout with Hover Quick-Add) */}
      <div className="hidden lg:flex flex-col gap-3 w-full pointer-events-none relative z-10">
        <div className="relative aspect-square w-full bg-[#f4f4f4] overflow-hidden rounded-xl shadow-[0_2px_10px_rgba(0,0,0,0.02)] border border-neutral-100">
          {deferImage ? (
            <DeferredMedia rootMargin="150px 0px" className="w-full h-full relative">
              <Image
                key={`desk-${fadeKey}`}
                src={imgSrc}
                alt={product.name}
                fill
                priority={priority}
                loading={priority ? "eager" : "lazy"}
                fetchPriority={priority ? "high" : "auto"}
                sizes="(max-width: 640px) 50vw, (max-width: 1280px) 33vw, 25vw"
                className="object-contain mix-blend-multiply group-hover:scale-105 transition-transform duration-300 ease-out will-change-transform"
                onError={handleImageError}
                unoptimized={true}
                referrerPolicy="no-referrer"
              />
            </DeferredMedia>
          ) : (
            <Image
              key={`desk-${fadeKey}`}
              src={imgSrc}
              alt={product.name}
              fill
              priority={priority}
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : "auto"}
              sizes="(max-width: 640px) 50vw, (max-width: 1280px) 33vw, 25vw"
              className="object-contain mix-blend-multiply group-hover:scale-105 transition-transform duration-300 ease-out will-change-transform"
              onError={handleImageError}
              unoptimized={true}
              referrerPolicy="no-referrer"
            />
          )}
          
          {/* Top-Left Badge (Single clean badge: Sold Out > Bestseller > Featured > Sale) */}
          {(product.isSoldOut || product.isBestSeller || product.showFeaturedBadge || product.discountBadge) && (
            <div className="absolute top-2.5 left-2.5 z-10 flex flex-col items-start">
              {product.isSoldOut ? (
                <div className="bg-neutral-900/90 backdrop-blur-md text-white text-[11px] font-bold px-2.5 py-1 rounded-sm shadow-xs tracking-wider uppercase leading-none max-w-full truncate">
                  SOLD OUT
                </div>
              ) : product.isBestSeller ? (
                <div className="bg-banner text-white text-[11px] font-bold px-2.5 py-1 rounded-sm shadow-xs tracking-wider uppercase leading-none max-w-full truncate">
                  BESTSELLER
                </div>
              ) : product.showFeaturedBadge ? (
                <div className="bg-neutral-900/90 text-white text-[11px] font-bold px-2.5 py-1 rounded-sm shadow-xs tracking-wider uppercase leading-none max-w-full truncate">
                  FEATURED
                </div>
              ) : product.discountBadge ? (
                <div className="bg-[#DC2626] text-white text-[11px] font-bold px-2.5 py-1 rounded-sm shadow-xs tracking-wider uppercase leading-none max-w-full truncate">
                  SALE • {product.discountBadge} OFF
                </div>
              ) : null}
            </div>
          )}

          {/* Liquid Glassmorphism Rating Badge (only shown when product has reviews) */}
          {Number(product.rating) > 0 && (
            <div className="absolute top-2.5 right-2.5 bg-white/70 backdrop-blur-md border border-white/50 shadow-xs text-neutral-900 text-[11px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 z-10">
              <StarIcon className="w-2.5 h-2.5 text-amber-500" />
              <span>{Number(product.rating).toFixed(1)}</span>
            </div>
          )}

          {/* Hover Overlay: Swatches + Quick Add */}
          <div className="absolute inset-x-2.5 bottom-2.5 z-20 flex flex-col gap-2 opacity-0 translate-y-3 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 pointer-events-auto">
            {/* Color Swatches */}
            {uniqueColors && uniqueColors.length > 0 && (
              <div className="flex w-fit mx-auto items-center justify-center gap-1.5 bg-white/95 backdrop-blur-md border border-neutral-200/90 shadow-[0_4px_16px_rgba(0,0,0,0.12)] px-2.5 py-1.5 rounded-full transition-colors">
                {uniqueColors.slice(0, 5).map((colorObj, idx) => (
                  <div key={`${idx}-${colorObj.name}`} className="relative group/swatch">
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedColorName(colorObj.name);
                        updateImage(colorObj.imageUrl || product.imageUrl);
                      }}
                      className={`w-5 h-5 sm:w-5.5 sm:h-5.5 rounded-[4px] border border-black/15 shadow-2xs transition-all duration-150 hover:scale-115 ${
                        selectedColorName === colorObj.name
                          ? "ring-2 ring-neutral-900 ring-offset-2 ring-offset-white scale-110 z-10 shadow-xs"
                          : "hover:border-neutral-500"
                      }`}
                      style={{ background: resolveSwatchBg(colorObj.background, colorObj.name) }}
                      aria-label={`View ${colorObj.name} variant`}
                    />
                    {/* Hover Tooltip */}
                    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/swatch:flex flex-col items-center bg-white shadow-xl rounded-md p-1.5 z-50 border border-neutral-200 min-w-[95px] animate-in fade-in zoom-in-95 duration-200">
                      <div className="w-full aspect-square mb-1.5 rounded-sm border border-neutral-200 shadow-2xs" style={{ background: resolveSwatchBg(colorObj.background, colorObj.name) }} />
                      <span className="text-[10px] text-center font-semibold text-neutral-800 truncate w-full px-1">{colorObj.name}</span>
                      <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-white border-b border-r border-neutral-200 rotate-45" />
                    </div>
                  </div>
                ))}
                {uniqueColors.length > 5 && (
                  <span className="text-[10px] text-neutral-700 font-bold bg-neutral-100 border border-neutral-200 px-1.5 py-0.5 rounded-full shadow-2xs">
                    +{uniqueColors.length - 5}
                  </span>
                )}
              </div>
            )}

            <button
              onClick={handleQuickAdd}
              disabled={product.isSoldOut}
              aria-label={product.isSoldOut ? "Sold out" : "Quick add to cart"}
              className={`w-full py-2.5 rounded-full font-bold text-xs uppercase tracking-[0.15em] flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95 ${
                product.isSoldOut
                  ? "bg-neutral-800/90 text-neutral-300 cursor-not-allowed"
                  : isAdded 
                  ? "bg-emerald-600 text-white" 
                  : "bg-banner hover:bg-orange-600 text-white"
              }`}
            >
              {product.isSoldOut ? (
                <span>SOLD OUT</span>
              ) : isAdded ? (
                <>
                  <CheckIcon className="w-3.5 h-3.5 stroke-[3]" />
                  <span>ADDED!</span>
                </>
              ) : (
                <>
                  <ShoppingBagIcon className="w-3.5 h-3.5" />
                  <span>QUICK ADD</span>
                </>
              )}
            </button>
          </div>
        </div>
        
        {/* Text Content */}
        <div className="flex flex-col space-y-0.5 px-0.5">
          {product.category && !product.category.toLowerCase().includes('root test') && (
            <span className="text-[9px] text-neutral-400 uppercase tracking-[0.15em] font-bold">
              {product.category}
            </span>
          )}
          <h3 className="product-title text-[13px] md:text-[14px] font-heading font-medium text-neutral-900 line-clamp-1 leading-tight m-0 no-underline">
            <Link href={dynamicHref} prefetch={false} className="pointer-events-auto block group-hover:text-brand transition-colors">
              {product.name}
            </Link>
          </h3>
          <div className="flex items-baseline gap-2 flex-wrap mt-0.5">
            <span className="text-xs md:text-[13px] font-extrabold text-neutral-900">
              {product.priceFormatted}
            </span>
            {product.originalPriceFormatted && (
              <span className="text-[11px] font-medium text-neutral-400 line-through">
                {product.originalPriceFormatted}
              </span>
            )}
            {product.discountBadge && !product.isSoldOut && (
              <span className="text-[10px] font-bold text-[#DC2626] uppercase">
                {product.discountBadge} OFF
              </span>
            )}
          </div>
        </div>
      </div>

      {isQuickAddOpen && (
        <QuickAddModal
          isOpen={isQuickAddOpen}
          onClose={() => setIsQuickAddOpen(false)}
          product={product}
          initialSelectedColor={selectedColorName}
          initialSelectedSize={product.selectedFilterSize}
        />
      )}
    </div>
  );
};

export default CatalogProductCard;
