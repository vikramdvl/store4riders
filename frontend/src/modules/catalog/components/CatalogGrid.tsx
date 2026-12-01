"use client";

import React from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { CatalogProductCard } from "./CatalogProductCard";
import { CatalogProduct } from "../types/catalog.types";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { updateQueryUrlShallow } from "@/core/utils/shallowUrl";

interface CatalogGridProps {
  products: CatalogProduct[];
  totalCount?: number;
  isLoading?: boolean;
  isFetching?: boolean;
  onPrefetchPage?: (page: number) => void;
}

export const CatalogGrid: React.FC<CatalogGridProps> = ({ 
  products, 
  totalCount = 0,
  isLoading = false,
  isFetching = false,
  onPrefetchPage
}) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const [jumpInput, setJumpInput] = React.useState("");

  const parsedPage = parseInt(searchParams.get("page") || "1", 10);
  const rawCurrentPage = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  const itemsPerPage = 12; // Strictly matching the backend API limit
  const totalPages = Math.ceil(totalCount / itemsPerPage) || 1;
  const currentPage = Math.min(rawCurrentPage, totalPages);

  const handlePageChange = (newPage: number) => {
    const targetPage = Math.min(Math.max(1, Math.trunc(newPage)), totalPages);
    if (!Number.isFinite(targetPage) || targetPage === currentPage) return;

    const current = new URLSearchParams(Array.from(searchParams.entries()));
    if (targetPage === 1) {
      current.delete("page");
    } else {
      current.set("page", targetPage.toString());
    }
    const qs = current.toString();
    const nextUrl = qs ? `${pathname}?${qs}` : pathname;
    // Use shallow History API update so Next.js updates useSearchParams() without triggering a full RSC server round-trip.
    updateQueryUrlShallow(nextUrl);

    if (typeof window !== "undefined") {
      window.scrollTo({ top: 120, behavior: "smooth" });
    }
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedTarget = parseInt(jumpInput.trim(), 10);
    if (!Number.isFinite(parsedTarget) || parsedTarget < 1) return;
    const clampedTarget = Math.min(parsedTarget, totalPages);
    setJumpInput("");
    handlePageChange(clampedTarget);
  };

  const startItem = totalCount === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const endItem = Math.min(currentPage * itemsPerPage, totalCount);
  const progressPercent = totalCount === 0 ? 0 : Math.min(100, Math.round((endItem / totalCount) * 100));

  const getPaginationRange = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    if (currentPage <= 4) {
      return [1, 2, 3, 4, 5, "...", totalPages];
    }

    if (currentPage >= totalPages - 3) {
      return [1, "...", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }

    return [1, "...", currentPage - 1, currentPage, currentPage + 1, "...", totalPages];
  };

  const paginationRange = getPaginationRange();

  return (
    <div className="flex flex-col w-full relative">
      
      {/* 1. Ultra-thin Flush Laser Loading Bar */}
      <div 
        className={`w-full h-0.5 bg-neutral-100 overflow-hidden mb-5 transition-opacity duration-300 ${
          isFetching ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        aria-hidden="true"
      >
        <div className="h-full bg-gradient-to-r from-transparent via-[#FF5429] to-transparent w-2/3 animate-progress-fast" />
      </div>

      {/* 2. Professional Frosted Minimalist Center Spinner (Tier-1 Luxury E-commerce Style) */}
      {isFetching && (
        <div className="absolute inset-0 z-20 flex items-start justify-center pt-24 sm:pt-36 pointer-events-none">
          <div className="sticky top-44 flex items-center justify-center w-12 h-12 rounded-full bg-white/95 shadow-[0_6px_25px_rgba(0,0,0,0.08)] border border-neutral-100 backdrop-blur-md transition-all animate-in fade-in zoom-in-95 duration-200">
            <div className="w-5 h-5 border-[2.5px] border-neutral-200 border-t-[#FF5429] rounded-full animate-spin" />
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-6 md:gap-8">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => (
            <div key={i} className="flex flex-col gap-2 animate-pulse">
              <div className="aspect-[3/4] bg-neutral-100 rounded-lg" />
              <div className="h-3 w-20 bg-neutral-100 rounded" />
              <div className="h-4 w-3/4 bg-neutral-100 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div
          className={`grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-6 md:gap-8 transition-opacity duration-300 ${
            isFetching ? "opacity-40 pointer-events-none select-none" : "opacity-100"
          }`}
        >
          {products.map((product, idx) => (
            <CatalogProductCard
              key={product.id}
              product={product}
              priority={idx < 2}
              deferImage={idx >= 4}
            />
          ))}
        </div>
      )}

      {/* Modern Minimalist Pagination Container */}
      {totalPages > 1 && (
        <div className="mt-8 pt-6 sm:mt-10 border-t border-neutral-100 flex flex-col items-center justify-center gap-6 select-none">
          
          {/* Top: Progress info & item count */}
          <div className="flex flex-col items-center gap-2.5">
            <p className="text-[13px] text-neutral-500">
              Showing <span className="font-bold text-neutral-900">{startItem}-{endItem}</span> of <span className="font-bold text-neutral-900">{totalCount.toLocaleString()}</span> products
            </p>
            {/* Subtle Progress Track */}
            <div className="w-48 h-1.5 bg-neutral-100 rounded-full overflow-hidden">
              <div 
                className="h-full bg-[#FF5429] transition-all duration-500 rounded-full"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Center: Numbered pagination controls */}
          <nav aria-label="Catalog pagination" className="flex flex-col items-center gap-4">
            
            <div className="flex items-center justify-center gap-1.5 sm:gap-4">
              {/* Numbered Pills */}
              {paginationRange.map((page, idx) => {
                if (page === "...") {
                  return (
                    <span 
                      key={`ellipsis-${idx}`} 
                      className="w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center text-xs sm:text-sm font-bold text-neutral-400 select-none"
                    >
                      ...
                    </span>
                  );
                }

                const pageNum = page as number;
                const isActive = pageNum === currentPage;

                return (
                  <button
                    key={pageNum}
                    onClick={() => handlePageChange(pageNum)}
                    onMouseEnter={() => {
                      if (pageNum !== currentPage) onPrefetchPage?.(pageNum);
                    }}
                    onFocus={() => {
                      if (pageNum !== currentPage) onPrefetchPage?.(pageNum);
                    }}
                    aria-current={isActive ? "page" : undefined}
                    className={`w-8 h-8 rounded-lg text-[13px] sm:w-10 sm:h-10 sm:rounded-xl sm:text-[15px] font-bold transition-all cursor-pointer flex items-center justify-center ${
                      isActive
                        ? "bg-neutral-900 text-white shadow-md"
                        : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-50"
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 sm:gap-3 mt-1 sm:mt-2">
              {/* Previous Button */}
              {currentPage > 1 && (
                <button
                  onClick={() => handlePageChange(currentPage - 1)}
                  onMouseEnter={() => onPrefetchPage?.(currentPage - 1)}
                  onFocus={() => onPrefetchPage?.(currentPage - 1)}
                  aria-label="Previous page"
                  className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center rounded-lg sm:rounded-xl bg-white border border-neutral-200 text-neutral-700 hover:border-neutral-300 hover:text-neutral-900 transition-all cursor-pointer shadow-xs"
                >
                  <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              )}

              {/* Next Button */}
              {currentPage < totalPages && (
                <button
                  onClick={() => handlePageChange(currentPage + 1)}
                  onMouseEnter={() => onPrefetchPage?.(currentPage + 1)}
                  onFocus={() => onPrefetchPage?.(currentPage + 1)}
                  aria-label="Next page"
                  className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center rounded-lg sm:rounded-xl bg-white border border-neutral-200 text-neutral-700 hover:border-neutral-300 hover:text-neutral-900 transition-all cursor-pointer shadow-xs"
                >
                  <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              )}
            </div>

            {/* Direct Page Jump for large catalogs (e.g. jumping straight to page 80 of 90) */}
            {totalPages > 7 && (
              <form
                onSubmit={handleJumpSubmit}
                className="flex items-center justify-center gap-2 pt-1"
                aria-label="Jump to page"
              >
                <label htmlFor="catalog-page-jump" className="text-xs font-medium text-neutral-500">
                  Go to page
                </label>
                <input
                  id="catalog-page-jump"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={totalPages}
                  value={jumpInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setJumpInput(val);
                    const parsed = parseInt(val.trim(), 10);
                    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= totalPages && parsed !== currentPage) {
                      onPrefetchPage?.(parsed);
                    }
                  }}
                  placeholder={String(currentPage)}
                  aria-label="Page number"
                  className="w-16 h-8 px-2 text-center text-xs font-bold text-neutral-900 bg-white border border-neutral-200 rounded-lg focus:outline-none focus:border-neutral-400"
                />
                <span className="text-xs text-neutral-400 font-medium">/ {totalPages}</span>
                <button
                  type="submit"
                  className="h-8 px-3 rounded-lg bg-neutral-900 text-white text-xs font-bold hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  Go
                </button>
              </form>
            )}
          </nav>
        </div>
      )}
      
      {!isLoading && !isFetching && products.length === 0 && (
        <div className="w-full py-20 flex flex-col items-center justify-center text-neutral-400">
          <p className="text-lg mb-2">No products found matching your criteria.</p>
          <button onClick={() => router.push('/products', { scroll: false })} className="text-banner hover:underline text-sm font-bold tracking-wider cursor-pointer">
            CLEAR FILTERS
          </button>
        </div>
      )}
      
    </div>
  );
};
