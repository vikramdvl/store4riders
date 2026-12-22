"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import CdnImage from "@/components/ui/CdnImage";
import { HeroProductCardData } from "../types/homepage.types";

export interface ProductCardProps {
  product: HeroProductCardData;
  className?: string;
}

/**
 * ProductCard Component
 *
 * Floating product card displayed over the hero banner.
 * Exactly matches the reference wireframe styling:
 * - Rounded corners with subtle shadow
 * - Product image on the left, details on the right
 * - Clean typography and Store4Riders brand accents
 *
 * @param {ProductCardProps} props Component properties
 * @returns {React.ReactElement} The rendered ProductCard component
 */
export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  className = "",
}) => {
  const [intentPrefetch, setIntentPrefetch] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [product.imageUrl]);

  return (
    <Link
      href={product.ctaUrl}
      prefetch={intentPrefetch ? true : false}
      onMouseEnter={() => setIntentPrefetch(true)}
      onTouchStart={() => setIntentPrefetch(true)}
      onFocus={() => setIntentPrefetch(true)}
      className={`bg-white/90 shadow-[0_8px_30px_rgb(0,0,0,0.12)] rounded-2xl p-3 flex items-center gap-4 w-[260px] md:w-[300px] group transition-transform duration-300 hover:-translate-y-1 will-change-transform border border-white/60 ${className}`}
    >
      {/* Clean Square Image Thumbnail */}
      <div className="relative w-20 h-20 md:w-24 md:h-24 rounded-xl overflow-hidden bg-neutral-100 flex-shrink-0 shadow-inner">
        <CdnImage
          src={imgFailed ? "/no-image.svg" : product.imageUrl || "/no-image.svg"}
          alt={product.title}
          fill
          sizes="(max-width: 1024px) 1px, 100px"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="object-cover group-hover:scale-105 transition-transform duration-300 will-change-transform"
        />
      </div>

      {/* Content Area */}
      <div className="flex-1 py-1">
        <p className="font-sans font-bold text-sm md:text-[15px] text-neutral-900 leading-tight line-clamp-2 group-hover:text-brand transition-colors no-underline">
          {product.title}
        </p>
        <p className="text-neutral-900 font-extrabold text-xs md:text-sm mt-1.5">
          {product.priceFormatted}
        </p>
        
        <div className="mt-2 flex items-center gap-1 text-[10px] md:text-xs font-bold text-neutral-500 uppercase tracking-wider group-hover:text-neutral-900 transition-colors">
          <span>{product.ctaText}</span>
          <svg className="w-3 h-3 transform group-hover:translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </div>
      </div>
    </Link>
  );
};

export default ProductCard;
