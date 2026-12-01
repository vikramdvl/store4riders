"use client";

import React from "react";
import Link from "next/link";
import CdnImage from "@/components/ui/CdnImage";
import { KitProduct } from "../types/product-detail.types";

export const UpSellProducts: React.FC<{ products: KitProduct[]; title?: string }> = ({ products, title = "You May Also Like" }) => {
  const scrollRef = React.useRef<HTMLDivElement>(null);

  if (!products || products.length === 0) return null;

  const scroll = (direction: "left" | "right") => {
    if (scrollRef.current) {
      const scrollAmount = 300;
      scrollRef.current.scrollBy({
        left: direction === "left" ? -scrollAmount : scrollAmount,
        behavior: "smooth"
      });
    }
  };

  return (
    <div className="w-full mt-3 md:mt-16 mb-8 md:mb-12 border-t border-neutral-200/80 pt-4 md:pt-10">
      {/* Header with Navigation Arrows */}
      <div className="flex items-center justify-between mb-6 px-1">
        <div className="flex items-center gap-2.5">
          <span className="w-1.5 h-5 bg-[#d9480f] rounded-xs" />
          <h2 className="text-base md:text-lg font-extrabold uppercase tracking-wider text-[#111111]">
            {title}
          </h2>
        </div>

        {/* Show navigation arrows only if there are enough products to scroll */}
        {products.length > 4 && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => scroll("left")}
              className="w-8 h-8 rounded-full border border-[#cfcfcf] bg-white flex items-center justify-center text-[#111111] hover:border-[#111111] transition-all shadow-2xs cursor-pointer"
              aria-label="Previous items"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
              </svg>
            </button>
            <button
              onClick={() => scroll("right")}
              className="w-8 h-8 rounded-full border border-[#cfcfcf] bg-white flex items-center justify-center text-[#111111] hover:border-[#111111] transition-all shadow-2xs cursor-pointer"
              aria-label="Next items"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
              </svg>
            </button>
          </div>
        )}
      </div>
      
      {/* Responsive Slider / Grid Container */}
      <div 
        ref={scrollRef}
        className="flex gap-4 md:gap-5 overflow-x-auto scrollbar-none py-2 px-1"
      >
        {products.map((product) => (
          <Link 
            key={product.id} 
            href={product.productUrl}
            className="shrink-0 w-[190px] sm:w-[225px] md:w-[265px] block group cursor-pointer transform-gpu"
          >
            {/* Image Box */}
            <div className="relative aspect-square w-full bg-white rounded-xl overflow-hidden mb-3 border border-neutral-200 group-hover:border-neutral-400 transition-colors">
              <CdnImage
                src={product.imageUrl}
                alt={product.name}
                fill
                unoptimized
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.src = "/no-image.svg";
                }}
                className="object-contain mix-blend-multiply pointer-events-none group-hover:scale-105 transition-transform duration-500"
                sizes="(max-width: 640px) 170px, (max-width: 768px) 200px, 240px"
              />
            </div>

            {/* Product Meta */}
            <div className="px-1 mt-1">
              <h3 className="text-xs md:text-sm font-bold text-[#111111] font-sans line-clamp-2 leading-snug group-hover:text-brand transition-colors no-underline">
                {product.name}
              </h3>
              <div className="text-xs md:text-sm font-extrabold text-[#111111] font-sans mt-1.5">
                {product.priceFormatted}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
};
