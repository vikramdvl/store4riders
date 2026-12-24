"use client";

import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import Image from "next/image";
import { Play, ZoomIn, X, ChevronLeft, ChevronRight } from "lucide-react";
import { ProductImage } from "../types/product-detail.types";
import { normalizeExternalImageUrl, getVideoEmbedInfo, detectImageColor, normalizeForCompare, toCatalogCdnWebpUrl, preloadImageUrls, buildImageFallbackCandidates } from "@/core/utils/mediaUrlHelper";
import { useBodyScrollLock } from "@/core/hooks/useBodyScrollLock";
import { isDesktopViewport } from "@/core/utils/viewport";
import { scheduleAfterLoadAndIdle } from "@/core/utils/scheduleIdle";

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
    const candidates = useMemo(
      () => buildImageFallbackCandidates([toGalleryCdnUrl(rawUrl), rawUrl], FALLBACK_IMAGE),
      [rawUrl]
    );
    const [attemptIdx, setAttemptIdx] = useState(0);
    const imgRef = useRef<HTMLImageElement>(null);

    const src = candidates[Math.min(attemptIdx, candidates.length - 1)] || FALLBACK_IMAGE;

    useEffect(() => {
      setAttemptIdx(0);
    }, [img?.url]);

    const advanceFallback = useCallback(() => {
      setAttemptIdx((prev) => (prev + 1 < candidates.length ? prev + 1 : prev));
    }, [candidates.length]);

    useEffect(() => {
      const el = imgRef.current;
      if (el && el.complete && el.naturalWidth === 0 && src !== FALLBACK_IMAGE) {
        advanceFallback();
      }
    }, [src, advanceFallback]);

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
          ref={imgRef}
          src={src}
          alt={img?.altText || (productTitle ? `${productTitle} thumbnail ${idx + 1}` : `Product thumbnail ${idx + 1}`)}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          className="w-full h-full object-contain mix-blend-multiply absolute inset-0"
          onError={advanceFallback}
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

  // Keep gallery thumbnails in stable admin order (images[0] always stays #1 and never jumps to #4/#5 on color change).
  // Only append an active variant image if it isn't already present in the gallery.
  const displayedImages = useMemo(() => {
    if (!images || images.length === 0) return [];
    if (!selectedColor || knownColorNames.length <= 1) return images;

    const normSelected = normalizeForCompare(selectedColor);
    const preferredVariantImg = normalizeExternalImageUrl(
      activeVariantImageUrl ||
      (colorImages && Object.entries(colorImages).find(([k]) => normalizeForCompare(k) === normSelected)?.[1]) ||
      colors?.find((c) => normalizeForCompare(c.name) === normSelected)?.imageUrl
    );

    if (
      preferredVariantImg &&
      preferredVariantImg !== FALLBACK_IMAGE &&
      !images.some((img) => normalizeExternalImageUrl(img.url) === preferredVariantImg)
    ) {
      return [
        ...images,
        {
          url: preferredVariantImg,
          altText: `${productTitle || "Product"} - ${selectedColor}`,
          detectedColor: selectedColor,
          angle: 1,
        },
      ];
    }

    return images;
  }, [images, selectedColor, knownColorNames.length, activeVariantImageUrl, colorImages, colors, productTitle]);

  const resolveTargetMatch = useCallback(
    (targetColor?: string, targetVariantUrl?: string) => {
      const normSelected = normalizeForCompare(targetColor || "");
      const colorFromSwatches = normSelected
        ? colors?.find((c) => normalizeForCompare(c.name) === normSelected)?.imageUrl
        : undefined;
      const colorFromMap =
        normSelected && colorImages
          ? Object.entries(colorImages).find(([k]) => normalizeForCompare(k) === normSelected)?.[1]
          : undefined;
      const colorTarget = colorFromSwatches || colorFromMap;
      const variantTarget = targetVariantUrl;
      const resolvedRawTarget = normalizeExternalImageUrl(variantTarget || colorTarget);

      let matchedIdx = resolvedRawTarget
        ? displayedImages.findIndex((img) => normalizeExternalImageUrl(img.url) === resolvedRawTarget)
        : -1;
      if (matchedIdx < 0 && normSelected) {
        matchedIdx = displayedImages.findIndex((img) => {
          const imgColor = img.detectedColor || detectImageColor(img, knownColorNames);
          return imgColor && normalizeForCompare(imgColor) === normSelected;
        });
      }

      const nextIdx = matchedIdx >= 0 ? matchedIdx : 0;
      const targetUrl = toGalleryCdnUrl(variantTarget || colorTarget || displayedImages?.[nextIdx]?.url);
      return { nextIdx, targetUrl };
    },
    [colors, colorImages, displayedImages, knownColorNames]
  );

  const initialMatch = useMemo(
    () => (selectedColor ? resolveTargetMatch(selectedColor, activeVariantImageUrl) : null),
    // Initial mount snapshot only; reactive changes are handled by the sync effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [activeIndex, setActiveIndex] = useState(() => initialMatch?.nextIdx ?? 0);
  const [mainSrc, setMainSrc] = useState(
    () =>
      (initialMatch?.targetUrl && initialMatch.targetUrl !== FALLBACK_IMAGE
        ? initialMatch.targetUrl
        : toGalleryCdnUrl(activeVariantImageUrl || displayedImages?.[0]?.url || images?.[0]?.url)) || FALLBACK_IMAGE
  );
  const [isVideoActive, setIsVideoActive] = useState(false);
  const [isIframeLoading, setIsIframeLoading] = useState(true);

  // 120 FPS Buttery-Smooth Zoom: Uses cached bounding rect & CSS variables
  const [isZoomed, setIsZoomed] = useState(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [isLightboxZoomed, setIsLightboxZoomed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const rafId = useRef<number | null>(null);

  useBodyScrollLock(isLightboxOpen);

  const lastPreloadedKeyRef = useRef<string>("");

  const urlsToWarm = useMemo(
    () =>
      [
        ...displayedImages.slice(1, 5).map((img) => img?.url),
        ...(colors || []).slice(0, 4).map((c) => c?.imageUrl),
      ].filter((u): u is string => typeof u === "string" && u.trim().length > 0),
    [displayedImages, colors]
  );

  const warmGalleryImages = useCallback(() => {
    if (urlsToWarm.length === 0) return;
    const key = urlsToWarm.join("|");
    if (lastPreloadedKeyRef.current === key) return;
    lastPreloadedKeyRef.current = key;
    preloadImageUrls(urlsToWarm, { convertToCdnWebp: true });
  }, [urlsToWarm]);

  useEffect(() => {
    if (urlsToWarm.length === 0) return;
    return scheduleAfterLoadAndIdle(warmGalleryImages, {
      loadFallbackMs: 2000,
      idleTimeoutMs: 2500,
      fallbackDelayMs: 1800,
    });
  }, [urlsToWarm, warmGalleryImages]);

  useEffect(() => {
    if (!isLightboxOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsLightboxOpen(false);
        setIsLightboxZoomed(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isLightboxOpen]);

  const videoEmbed = useMemo(() => getVideoEmbedInfo(videoUrl), [videoUrl]);

  const pendingClickedUrlRef = useRef<string | null>(null);
  const prevSelectedColorRef = useRef<string | undefined>(selectedColor);
  const prevVariantUrlRef = useRef<string | undefined>(activeVariantImageUrl);

  // Sync main image ONLY when selectedColor or activeVariantImageUrl actually changes from external variant/swatch selection.
  // If the change originated from clicking/swiping a specific gallery image, preserve that exact image instead of snapping back!
  useEffect(() => {
    const colorChanged =
      normalizeForCompare(prevSelectedColorRef.current) !== normalizeForCompare(selectedColor);
    const variantChanged =
      normalizeExternalImageUrl(prevVariantUrlRef.current) !== normalizeExternalImageUrl(activeVariantImageUrl);

    prevSelectedColorRef.current = selectedColor;
    prevVariantUrlRef.current = activeVariantImageUrl;

    if (!colorChanged && !variantChanged) return;

    setIsVideoActive(false);

    const pendingUrl = pendingClickedUrlRef.current;
    if (pendingUrl) {
      pendingClickedUrlRef.current = null;
      const matchedIdx = displayedImages.findIndex(
        (img) => normalizeExternalImageUrl(img.url) === pendingUrl
      );
      setActiveIndex(matchedIdx >= 0 ? matchedIdx : 0);
      const cdnPending = toGalleryCdnUrl(pendingUrl);
      if (cdnPending && cdnPending !== FALLBACK_IMAGE) {
        setMainSrc(cdnPending);
      }
      return;
    }

    const { nextIdx, targetUrl } = resolveTargetMatch(selectedColor, activeVariantImageUrl);
    setActiveIndex(nextIdx);
    if (targetUrl && targetUrl !== FALLBACK_IMAGE) {
      setMainSrc(targetUrl);
    }
  }, [selectedColor, activeVariantImageUrl, displayedImages, resolveTargetMatch]);

  const handleSelect = useCallback(
    (idx: number) => {
      setIsVideoActive(false);
      setActiveIndex(idx);
      const clickedImg = displayedImages[idx];
      const normalizedClicked = normalizeExternalImageUrl(clickedImg?.url);
      const targetUrl = toGalleryCdnUrl(clickedImg?.url);
      if (targetUrl) {
        setMainSrc(targetUrl);
      }

      // Dynamically detect and switch color when a thumbnail is clicked, while preserving the clicked image
      if (onColorChange && clickedImg) {
        const detected = clickedImg.detectedColor || detectImageColor(clickedImg, knownColorNames);
        if (detected && normalizeForCompare(detected) !== normalizeForCompare(selectedColor)) {
          pendingClickedUrlRef.current = normalizedClicked || null;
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

  // 120 FPS Smooth Mouse Zoom: Caches rect on enter, updates CSS vars on RAF (desktop & landscape tablet only)
  const handleMouseEnter = useCallback(() => {
    if (isVideoActive) return;
    if (isDesktopViewport()) {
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
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const goToAdjacentImage = useCallback(
    (direction: "prev" | "next") => {
      if (displayedImages.length <= 1) return;
      const targetIdx =
        direction === "next"
          ? (activeIndex + 1) % displayedImages.length
          : (activeIndex - 1 + displayedImages.length) % displayedImages.length;
      handleSelect(targetIdx);
    },
    [activeIndex, displayedImages.length, handleSelect]
  );

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isVideoActive) return;
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (isVideoActive || !touchStartRef.current) return;
    const touch = e.changedTouches[0];
    const diffX = touchStartRef.current.x - touch.clientX;
    const diffY = touchStartRef.current.y - touch.clientY;
    // Only trigger swipe when horizontal movement is deliberate and dominates vertical scroll
    if (Math.abs(diffX) > 40 && Math.abs(diffX) > Math.abs(diffY) && displayedImages.length > 1) {
      goToAdjacentImage(diffX > 0 ? "next" : "prev");
    }
    touchStartRef.current = null;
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
        className={`relative aspect-square w-full max-w-[500px] md:max-w-[580px] max-h-[500px] md:max-h-[580px] mx-auto lg:mx-0 bg-white rounded-xl border border-neutral-200 overflow-hidden will-change-transform touch-pan-y ${
          isVideoActive ? "cursor-default" : "cursor-zoom-in lg:cursor-none"
        }`}
        onPointerEnter={warmGalleryImages}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onMouseMove={handleMouseMove}
        onTouchStart={(e) => {
          warmGalleryImages();
          handleTouchStart(e);
        }}
        onTouchEnd={handleTouchEnd}
        onClick={() => {
          if (!isVideoActive) {
            setIsLightboxOpen(true);
            setIsLightboxZoomed(false);
          }
        }}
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
              className="object-contain mix-blend-multiply"
              priority
              fetchPriority="high"
              sizes="(max-width: 768px) 100vw, 50vw"
              onError={() => {
                const rawActive = displayedImages[activeIndex]?.url
                  ? normalizeExternalImageUrl(displayedImages[activeIndex].url)
                  : "";
                const cdnActive = displayedImages[activeIndex]?.url
                  ? toGalleryCdnUrl(displayedImages[activeIndex].url)
                  : "";
                if (rawActive && mainSrc === cdnActive && mainSrc !== rawActive) {
                  setMainSrc(rawActive);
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

            {/* Mobile/Tablet Slide Indicator & Zoom Trigger */}
            {displayedImages.length > 1 && (
              <div className="lg:hidden absolute bottom-2.5 left-2.5 z-20 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-bold tracking-wide pointer-events-none">
                {activeIndex + 1} / {displayedImages.length}
              </div>
            )}
            <button
              type="button"
              suppressHydrationWarning
              aria-label="Zoom image"
              onClick={(e) => {
                e.stopPropagation();
                setIsLightboxOpen(true);
                setIsLightboxZoomed(false);
              }}
              className="lg:hidden absolute bottom-2.5 right-2.5 z-20 p-2 rounded-full bg-white/90 border border-neutral-200 text-neutral-700 shadow-sm active:scale-95 transition-transform touch-manipulation"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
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

      {/* Fullscreen Zoom Lightbox (Works on Phone, Tablet & Desktop) */}
      {isLightboxOpen && !isVideoActive && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Product image zoom viewer"
          className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-3 sm:p-6"
          onClick={() => {
            setIsLightboxOpen(false);
            setIsLightboxZoomed(false);
          }}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div className="w-full max-w-4xl flex items-center justify-between text-white mb-2 px-1">
            <span className="text-xs font-bold tracking-wide text-white/80">
              {displayedImages.length > 1 ? `${activeIndex + 1} / ${displayedImages.length} • ` : ""}
              {isLightboxZoomed ? "Tap image to zoom out" : "Tap image to zoom 2x"}
            </span>
            <button
              type="button"
              aria-label="Close zoom"
              onClick={(e) => {
                e.stopPropagation();
                setIsLightboxOpen(false);
                setIsLightboxZoomed(false);
              }}
              className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer touch-manipulation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="relative w-full max-w-3xl aspect-square bg-white rounded-xl overflow-auto flex items-center justify-center"
            onClick={(e) => {
              e.stopPropagation();
              setIsLightboxZoomed((z) => !z);
            }}
          >
            <img
              src={mainSrc}
              alt={displayedImages[activeIndex]?.altText || productTitle || "Product zoomed image"}
              referrerPolicy="no-referrer"
              className={`max-w-full max-h-full object-contain transition-transform duration-200 select-none ${
                isLightboxZoomed ? "scale-[2] cursor-zoom-out" : "scale-100 cursor-zoom-in"
              }`}
            />

            {displayedImages.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous image"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToAdjacentImage("prev");
                  }}
                  className="absolute left-2 sm:left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white transition-colors cursor-pointer touch-manipulation"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  aria-label="Next image"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToAdjacentImage("next");
                  }}
                  className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white transition-colors cursor-pointer touch-manipulation"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
