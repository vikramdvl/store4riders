"use client";

import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import Image from "next/image";
import { Play } from "lucide-react";
import { ProductImage } from "../types/product-detail.types";
import { normalizeExternalImageUrl, getVideoEmbedInfo, detectImageColor, normalizeForCompare, toCatalogCdnWebpUrl } from "@/core/utils/mediaUrlHelper";

const FALLBACK_IMAGE = "/no-image.svg";

const toGalleryCdnUrl = (rawUrl?: string | null): string => {
  const normalized = normalizeExternalImageUrl(rawUrl);
  return toCatalogCdnWebpUrl(normalized) || normalized;
};

/**
 * High-performance Thumbnail:
 * Uses lazy loading and off-main-thread decoding (decoding="async")
 * so thumbnail processing never stutters the main UI thread.
 */
const Thumbnail = React.memo(
  ({
    img,
    idx,
    isActive,
    productTitle,
    fallbackUrl,
    onClick,
  }: {
    img: ProductImage;
    idx: number;
    isActive: boolean;
    productTitle?: string;
    fallbackUrl?: string;
    onClick: () => void;
  }) => {
    const rawUrl = img?.url || (idx === 0 ? fallbackUrl : "");
    const normalizedUrl = normalizeExternalImageUrl(rawUrl);
    const cdnUrl = toGalleryCdnUrl(rawUrl);
    const [src, setSrc] = useState(cdnUrl || fallbackUrl || FALLBACK_IMAGE);

    useEffect(() => {
      const u = img?.url || (idx === 0 ? fallbackUrl : "");
      if (u) {
        setSrc(toGalleryCdnUrl(u));
      }
    }, [img?.url, idx, fallbackUrl]);

    return (
      <button
        type="button"
        suppressHydrationWarning
        onClick={onClick}
        className={`relative w-24 sm:w-28 md:w-32 aspect-square shrink-0 rounded-md overflow-hidden bg-white transition-all duration-150 cursor-pointer shadow-2xs ${
          isActive ? "border-2 border-neutral-900" : "border border-neutral-200 hover:border-neutral-400"
        }`}
      >
        <img
          src={src}
          alt={img?.altText || (productTitle ? `${productTitle} thumbnail ${idx + 1}` : `Product thumbnail ${idx + 1}`)}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          className="w-full h-full object-contain mix-blend-multiply absolute inset-0"
          onError={() => {
            if (normalizedUrl && src !== normalizedUrl) {
              setSrc(normalizedUrl);
            } else if (fallbackUrl && src !== fallbackUrl) {
              setSrc(fallbackUrl);
            } else {
              setSrc(FALLBACK_IMAGE);
            }
          }}
        />
      </button>
    );
  }
);
Thumbnail.displayName = "Thumbnail";



export const ProductGallery: React.FC<{
  images: ProductImage[];
  selectedColor?: string;
  selectedSize?: string;
  activeVariantImageUrl?: string;
  colorImages?: Record<string, string>;
  colors?: Array<{ name: string; background: string; imageUrl?: string }>;
  productTitle?: string;
  videoUrl?: string;
  onColorChange?: (color: string) => void;
}> = ({
  images,
  selectedColor,
  selectedSize,
  activeVariantImageUrl,
  colorImages,
  colors,
  productTitle,
  videoUrl,
  onColorChange,
}) => {
  const knownColorNames = useMemo(() => (colors || []).map((c) => c.name), [colors]);

  // Arrange gallery images: selected color images first (+ common uncolored images), followed by other color images.
  // This guarantees ALL uploaded product pictures are visible in the thumbnail gallery,
  // with the selected color's images prioritized at the beginning.
  const displayedImages = useMemo(() => {
    if (!images || images.length === 0) return [];

    if (selectedColor && knownColorNames.length > 0) {
      const normSelected = normalizeForCompare(selectedColor);

      const matchingColorImages = images.filter((img) => {
        const imgColor = img.detectedColor || detectImageColor(img, knownColorNames);
        return imgColor && normalizeForCompare(imgColor) === normSelected;
      });

      const commonImages = images.filter((img) => {
        const imgColor = img.detectedColor || detectImageColor(img, knownColorNames);
        return !imgColor;
      });

      const otherColorImages = images.filter((img) => {
        const imgColor = img.detectedColor || detectImageColor(img, knownColorNames);
        return imgColor && normalizeForCompare(imgColor) !== normSelected;
      });

      // Priority primary image for selected color:
      // Priority: activeVariantImageUrl -> colorImages[selectedColor] -> colors[selectedColor].imageUrl
      const preferredVariantImg = normalizeExternalImageUrl(
        activeVariantImageUrl ||
        (colorImages && Object.entries(colorImages).find(([k]) => normalizeForCompare(k) === normSelected)?.[1]) ||
        colors?.find((c) => normalizeForCompare(c.name) === normSelected)?.imageUrl
      );

      if (preferredVariantImg && preferredVariantImg !== FALLBACK_IMAGE) {
        const existingIdx = matchingColorImages.findIndex(
          (img) => normalizeExternalImageUrl(img.url) === preferredVariantImg
        );
        if (existingIdx > 0) {
          const [promoted] = matchingColorImages.splice(existingIdx, 1);
          matchingColorImages.unshift(promoted);
        } else if (existingIdx === -1) {
          matchingColorImages.unshift({
            url: preferredVariantImg,
            altText: `${productTitle || "Product"} - ${selectedColor}`,
            detectedColor: selectedColor,
            angle: 1,
          });
        }
      }

      if (matchingColorImages.length > 0 || otherColorImages.length > 0) {
        return [...matchingColorImages, ...commonImages, ...otherColorImages];
      }
    }

    return images;
  }, [images, selectedColor, knownColorNames, activeVariantImageUrl, colorImages, colors, productTitle]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [mainSrc, setMainSrc] = useState(
    () => toGalleryCdnUrl(displayedImages?.[0]?.url || activeVariantImageUrl || images?.[0]?.url) || FALLBACK_IMAGE
  );
  const [isVideoActive, setIsVideoActive] = useState(false);
  const [isIframeLoading, setIsIframeLoading] = useState(true);

  // 120 FPS Buttery-Smooth Zoom: Uses cached bounding rect & CSS variables
  const [isZoomed, setIsZoomed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const rafId = useRef<number | null>(null);

  const videoEmbed = useMemo(() => getVideoEmbedInfo(videoUrl), [videoUrl]);

  // Sync main image when activeVariantImageUrl changes (e.g. variant size/color change)
  useEffect(() => {
    if (activeVariantImageUrl) {
      const clean = toGalleryCdnUrl(activeVariantImageUrl);
      if (clean) setMainSrc(clean);
    }
  }, [activeVariantImageUrl]);

  // When selectedColor changes, immediately reset to Angle 1 of that color (index 0 in displayedImages)
  useEffect(() => {
    setIsVideoActive(false);
    setActiveIndex(0);
    const colorTarget = colors?.find((c) => normalizeForCompare(c.name) === normalizeForCompare(selectedColor || ""))?.imageUrl;
    const variantTarget = activeVariantImageUrl;
    const targetUrl = toGalleryCdnUrl(variantTarget || colorTarget || displayedImages?.[0]?.url);
    if (targetUrl && targetUrl !== FALLBACK_IMAGE) {
      setMainSrc(targetUrl);
    }
  }, [selectedColor, displayedImages, activeVariantImageUrl, colors]);

  const handleSelect = useCallback(
    (idx: number) => {
      setIsVideoActive(false);
      setActiveIndex(idx);
      const clickedImg = displayedImages[idx];
      const targetUrl = toGalleryCdnUrl(clickedImg?.url);
      if (targetUrl) {
        setMainSrc(targetUrl);
      }

      // Dynamically detect and switch color when a thumbnail is clicked
      if (onColorChange && clickedImg) {
        const detected = clickedImg.detectedColor || detectImageColor(clickedImg, knownColorNames);
        if (detected && normalizeForCompare(detected) !== normalizeForCompare(selectedColor)) {
          onColorChange(detected);
        }
      }
    },
    [displayedImages, onColorChange, knownColorNames, selectedColor]
  );

  const handleVideoClick = useCallback(() => {
    setIsVideoActive(true);
    setIsIframeLoading(true);
    setIsZoomed(false);
  }, []);

  // 120 FPS Smooth Mouse Zoom: Caches rect on enter, updates CSS vars on RAF
  const handleMouseEnter = useCallback(() => {
    if (isVideoActive) return;
    if (typeof window !== "undefined" && window.innerWidth >= 1280) {
      if (containerRef.current) {
        rectRef.current = containerRef.current.getBoundingClientRect();
      }
      setIsZoomed(true);
    }
  }, [isVideoActive]);

  const handleMouseLeave = useCallback(() => {
    setIsZoomed(false);
    rectRef.current = null;
    if (rafId.current) {
      cancelAnimationFrame(rafId.current);
      rafId.current = null;
    }
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (isVideoActive) return;
    if (!rectRef.current && containerRef.current) {
      rectRef.current = containerRef.current.getBoundingClientRect();
    }
    const rect = rectRef.current;
    if (!rect) return;

    const clientX = e.clientX;
    const clientY = e.clientY;

    if (rafId.current) cancelAnimationFrame(rafId.current);

    rafId.current = requestAnimationFrame(() => {
      const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));

      if (containerRef.current) {
        containerRef.current.style.setProperty("--zoom-x", `${x}%`);
        containerRef.current.style.setProperty("--zoom-y", `${y}%`);
      }
    });
  }, [isVideoActive]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const touchStartXRef = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isVideoActive) return;
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (isVideoActive || touchStartXRef.current === null) return;
    const touchEndX = e.changedTouches[0].clientX;
    const diff = touchStartXRef.current - touchEndX;
    if (Math.abs(diff) > 40 && displayedImages.length > 1) {
      if (diff > 0) {
        const nextIdx = (activeIndex + 1) % displayedImages.length;
        handleSelect(nextIdx);
      } else {
        const prevIdx = (activeIndex - 1 + displayedImages.length) % displayedImages.length;
        handleSelect(prevIdx);
      }
    }
    touchStartXRef.current = null;
  };

  const scroll = (direction: "left" | "right") => {
    if (scrollRef.current) {
      const scrollAmount = 200;
      scrollRef.current.scrollBy({
        left: direction === "left" ? -scrollAmount : scrollAmount,
        behavior: "smooth",
      });
    }
  };

  if (!images || images.length === 0) return null;

  return (
    <div className="flex flex-col gap-4 relative select-none">
      {/* Main Large Viewer (Photo / Zoom / Video Player) — Exact same container, Flipkart style */}
      <div
        ref={containerRef}
        className={`relative aspect-square w-full max-w-[500px] md:max-w-[580px] max-h-[500px] md:max-h-[580px] mx-auto lg:mx-0 bg-white rounded-xl border border-neutral-200 overflow-hidden will-change-transform ${
          isVideoActive ? "cursor-default" : "cursor-default lg:cursor-none"
        }`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onMouseMove={handleMouseMove}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {isVideoActive && videoEmbed ? (
          /* Active Video Player View ÔÇö Plays inline in the same div, zero modal popup */
          <div className="relative w-full h-full bg-black flex items-center justify-center cursor-default z-30">
            {/* Zero-Lag Video Poster & Loader ÔÇö eliminates blank black screen while buffering */}
            {isIframeLoading && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950 overflow-hidden">
                {videoEmbed.thumbnailUrl ? (
                  <img
                    src={videoEmbed.thumbnailUrl}
                    alt="Loading Video"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-45 scale-105 blur-xs transition-opacity duration-300"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800" />
                )}
                <div className="absolute inset-0 bg-black/40 flex flex-col items-center justify-center gap-3">
                  <div className="w-9 h-9 border-3 border-brand border-t-transparent rounded-full animate-spin shadow-lg" />
                  <span className="text-xs font-bold text-white/95 tracking-wide drop-shadow-md">
                    Loading video player...
                  </span>
                </div>
              </div>
            )}

            {videoEmbed.type === "youtube" || videoEmbed.type === "vimeo" || videoEmbed.type === "iframe" ? (
              <iframe
                src={`${videoEmbed.embedUrl}${videoEmbed.embedUrl.includes("?") ? "&" : "?"}autoplay=1`}
                title={productTitle || "Product Video"}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                onLoad={() => setIsIframeLoading(false)}
              />
            ) : (
              <video
                src={videoEmbed.embedUrl}
                controls
                autoPlay
                className="w-full h-full object-contain"
                onLoadedData={() => setIsIframeLoading(false)}
              />
            )}
          </div>
        ) : (
          /* Standard Image View with GPU-accelerated Zoom */
          <>
            <Image
              src={mainSrc}
              alt={displayedImages[activeIndex]?.altText || (productTitle ? `${productTitle} - Image ${activeIndex + 1}` : "Product image")}
              fill
              unoptimized
              referrerPolicy="no-referrer"
              className="object-contain mix-blend-multiply transition-opacity duration-150"
              priority
              fetchPriority="high"
              sizes="(max-width: 768px) 100vw, 50vw"
              onError={() => {
                const rawActive = displayedImages[activeIndex]?.url
                  ? normalizeExternalImageUrl(displayedImages[activeIndex].url)
                  : "";
                const firstImg = displayedImages[0]?.url ? normalizeExternalImageUrl(displayedImages[0].url) : "";
                if (rawActive && mainSrc !== rawActive) {
                  setMainSrc(rawActive);
                } else if (firstImg && mainSrc !== firstImg) {
                  setMainSrc(firstImg);
                } else {
                  setMainSrc(FALLBACK_IMAGE);
                }
              }}
            />

            {/* 120 FPS GPU Magnifier: zero React re-renders while moving mouse */}
            {isZoomed && (
              <>
                <div
                  className="absolute inset-0 z-10 pointer-events-none hidden lg:block will-change-transform"
                  style={{
                    clipPath: "circle(125px at var(--zoom-x, 50%) var(--zoom-y, 50%))",
                  }}
                >
                  <div className="relative w-full h-full bg-white">
                    <Image
                      src={mainSrc}
                      alt={displayedImages[activeIndex]?.altText ? `${displayedImages[activeIndex].altText} (Zoomed)` : (productTitle ? `${productTitle} (Zoomed)` : "Product zoomed view")}
                      fill
                      unoptimized
                      referrerPolicy="no-referrer"
                      className="object-contain mix-blend-multiply will-change-transform"
                      style={{
                        transformOrigin: "var(--zoom-x, 50%) var(--zoom-y, 50%)",
                        transform: "scale(1.8)",
                      }}
                    />
                  </div>
                </div>

                <div
                  className="absolute z-20 pointer-events-none hidden lg:block rounded-full border-2 border-neutral-300 shadow-[inset_0_0_20px_rgba(0,0,0,0.06),0_8px_30px_rgba(0,0,0,0.18)] will-change-transform"
                  style={{
                    left: "calc(var(--zoom-x, 50%) - 125px)",
                    top: "calc(var(--zoom-y, 50%) - 125px)",
                    width: "250px",
                    height: "250px",
                  }}
                />
              </>
            )}
          </>
        )}
      </div>

      {/* Thumbnails Row with Arrows & Video Thumbnail */}
      <div className="relative flex items-center group w-full max-w-[500px] md:max-w-[580px] mx-auto lg:mx-0">
        <button
          type="button"
          suppressHydrationWarning
          onClick={() => scroll("left")}
          className="absolute left-0 z-10 bg-white shadow-md border border-neutral-200 rounded-full p-1.5 hover:bg-neutral-50 transition-all -ml-3 hidden md:flex opacity-0 group-hover:opacity-100 cursor-pointer active:scale-95"
          aria-label="Scroll left"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </button>

        <div
          ref={scrollRef}
          className="flex gap-2 sm:gap-4 overflow-x-auto hide-scrollbar pb-2 px-1 w-full scroll-smooth"
        >
          {/* Primary Front Cover Image */}
          {displayedImages[0] && (
            <Thumbnail
              key={`${displayedImages[0].url || 0}-0`}
              img={displayedImages[0]}
              idx={0}
              isActive={!isVideoActive && activeIndex === 0}
              productTitle={productTitle}
              fallbackUrl={mainSrc}
              onClick={() => handleSelect(0)}
            />
          )}

          {/* Flipkart-Style Video Thumbnail (Position #2, immediately visible without scrolling) */}
          {videoEmbed && (
            <button
              type="button"
              suppressHydrationWarning
              onClick={handleVideoClick}
              className={`relative w-24 sm:w-28 md:w-32 aspect-square shrink-0 rounded-md overflow-hidden bg-slate-900 transition-all duration-150 flex flex-col items-center justify-center group cursor-pointer shadow-2xs ${
                isVideoActive
                  ? "border-2 border-neutral-900"
                  : "border border-neutral-200 hover:border-neutral-400"
              }`}
              title="Watch Product Video"
            >
              {videoEmbed.thumbnailUrl ? (
                <>
                  <img
                    src={videoEmbed.thumbnailUrl}
                    alt="Video Thumbnail"
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover opacity-70 group-hover:opacity-85 transition-opacity absolute inset-0"
                  />
                  <div className="absolute inset-0 bg-black/35 group-hover:bg-black/15 transition-colors" />
                </>
              ) : images?.[0]?.url ? (
                <>
                  <img
                    src={normalizeExternalImageUrl(images[0].url)}
                    alt="Video Thumbnail"
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-contain mix-blend-multiply opacity-50 absolute inset-0"
                  />
                  <div className="absolute inset-0 bg-black/30 group-hover:bg-black/15 transition-colors" />
                </>
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800" />
              )}
              <div className="relative z-10 flex flex-col items-center gap-1">
                <div className="w-7 h-7 rounded-full bg-brand text-white flex items-center justify-center shadow-md group-hover:scale-110 transition-transform">
                  <Play size={12} fill="currentColor" className="ml-0.5" />
                </div>
                <span className="text-[10px] font-bold text-white tracking-wider uppercase bg-black/75 px-1.5 py-0.5 rounded shadow-xs">
                  Video
                </span>
              </div>
            </button>
          )}

          {/* Remaining Angle Product Images */}
          {displayedImages.slice(1).map((img, i) => {
            const idx = i + 1;
            return (
              <Thumbnail
                key={`${img.url || idx}-${idx}`}
                img={img}
                idx={idx}
                isActive={!isVideoActive && activeIndex === idx}
                productTitle={productTitle}
                onClick={() => handleSelect(idx)}
              />
            );
          })}
        </div>

        <button
          type="button"
          suppressHydrationWarning
          onClick={() => scroll("right")}
          className="absolute right-0 z-10 bg-white shadow-md border border-neutral-200 rounded-full p-1.5 hover:bg-neutral-50 transition-all -mr-3 hidden md:flex opacity-0 group-hover:opacity-100 cursor-pointer active:scale-95"
          aria-label="Scroll right"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>
      </div>
    </div>
  );
};
