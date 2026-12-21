"use client";

import React, { useState, useEffect, useRef, useTransition } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import CdnImage from "@/components/ui/CdnImage";
import { 
  MagnifyingGlassIcon, 
  XMarkIcon, 
  ArrowLeftIcon, 
  ChevronRightIcon, 
  ShoppingBagIcon,
  TagIcon
} from "@heroicons/react/24/outline";
import {
  useSearchSuggestions,
  SearchSuggestProduct,
  SearchSuggestCategory,
  SearchSuggestBrandLink,
  ScopedSuggestion,
} from "@/core/hooks/useSearch";
import { resolveActiveSpecialPrice, slugify } from "@store4riders/shared-utils";
import { normalizeExternalImageUrl } from "@/core/utils/mediaUrlHelper";

function normalizeRoutePath(slugOrUrl: string): string {
  const trimmed = (slugOrUrl || "").trim();
  if (!trimmed) return "/";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `/${trimmed.replace(/^\/+/, "")}`;
}

function buildSearchUrl(query: string, categorySlug?: string, brandName?: string): string {
  const params = new URLSearchParams();
  params.set("q", query);
  if (categorySlug) params.set("category", categorySlug);
  if (brandName) params.set("brand", brandName);
  return `/search?${params.toString()}`;
}

function getProductPricing(product: SearchSuggestProduct) {
  const base = Number(product.basePrice) || 0;
  const special = resolveActiveSpecialPrice(product as any) ?? base;
  const hasDiscount = special < base;
  const discountPercent = hasDiscount ? Math.round(((base - special) / base) * 100) : 0;
  const rawThumbnail = product.thumbnail || product.image || "";
  const thumbnail =
    rawThumbnail && rawThumbnail !== "/no-image.svg"
      ? normalizeExternalImageUrl(rawThumbnail)
      : "";
  return { base, special, hasDiscount, discountPercent, thumbnail };
}

const SuggestionCorrectedBanner: React.FC<{ correctedQuery?: string; isMobile?: boolean }> = ({
  correctedQuery,
  isMobile = false,
}) => {
  if (!correctedQuery) return null;
  return (
    <div
      className={
        isMobile
          ? "px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200/80 text-xs text-amber-900"
          : "px-3.5 py-1.5 bg-amber-50/90 border-b border-amber-200/70 text-[11px] text-amber-900"
      }
    >
      Showing results for <span className="font-semibold">&quot;{correctedQuery}&quot;</span>
    </div>
  );
};

const SuggestionRedirectBanner: React.FC<{
  redirect?: { url: string; title: string; type: string } | null;
  onSelect: () => void;
  isMobile?: boolean;
}> = ({ redirect, onSelect, isMobile = false }) => {
  if (!redirect?.url) return null;
  const content = (
    <Link
      href={normalizeRoutePath(redirect.url)}
      onClick={onSelect}
      className={
        isMobile
          ? "flex items-center justify-between p-2.5 bg-brand/5 hover:bg-brand/10 border border-brand/20 rounded-xl transition-all group cursor-pointer"
          : "flex items-center justify-between p-2 rounded-xl bg-white border border-brand/20 hover:border-brand/40 shadow-2xs group cursor-pointer"
      }
    >
      <div className={isMobile ? "flex items-center gap-2.5 min-w-0" : "flex items-center gap-2 min-w-0"}>
        <span
          className={
            isMobile
              ? "w-7 h-7 rounded-lg bg-brand text-white flex items-center justify-center shrink-0 shadow-2xs"
              : "w-6 h-6 rounded-md bg-brand text-white flex items-center justify-center shrink-0"
          }
        >
          <TagIcon className={isMobile ? "w-4 h-4 stroke-[2.25]" : "w-3.5 h-3.5 stroke-[2.25]"} />
        </span>
        <div className="min-w-0">
          <span
            className={
              isMobile
                ? "text-[10px] font-bold text-brand uppercase tracking-wider block leading-none"
                : "text-[9px] font-bold text-brand uppercase tracking-wider block leading-none"
            }
          >
            Direct Category Match
          </span>
          <span
            className={
              isMobile
                ? "text-xs sm:text-sm font-bold text-slate-900 group-hover:text-brand transition-colors truncate block mt-0.5"
                : "text-xs font-bold text-slate-900 group-hover:text-brand transition-colors truncate block"
            }
          >
            {redirect.title}
          </span>
        </div>
      </div>
      <ChevronRightIcon
        className={`${isMobile ? "w-4 h-4" : "w-3.5 h-3.5"} text-brand shrink-0 group-hover:translate-x-0.5 transition-transform`}
      />
    </Link>
  );

  return isMobile ? content : <div className="p-2 border-b border-slate-100 bg-brand/5">{content}</div>;
};

const SuggestionTaxonomyChips: React.FC<{
  categories: SearchSuggestCategory[];
  brands: string[];
  brandLinks?: SearchSuggestBrandLink[];
  scopedSuggestions: ScopedSuggestion[];
  debouncedQuery: string;
  onSelectLink: () => void;
  onSubmitScope: (query: string, categorySlug?: string, brandName?: string) => void;
  isMobile?: boolean;
}> = ({
  categories,
  brands,
  brandLinks,
  scopedSuggestions,
  debouncedQuery,
  onSelectLink,
  onSubmitScope,
  isMobile = false,
}) => {
  if (categories.length === 0 && brands.length === 0) {
    return null;
  }

  const resolveBrandHref = (brandName: string): string => {
    const matched = brandLinks?.find(
      (b) => b.name.trim().toLowerCase() === brandName.trim().toLowerCase()
    );
    const slug = (matched?.slug || slugify(brandName)).trim().toLowerCase();
    return slug ? `/brands/${encodeURIComponent(slug)}` : buildSearchUrl(brandName);
  };

  return (
    <div
      className={
        isMobile
          ? "flex flex-wrap gap-1.5 pb-2.5 border-b border-slate-100"
          : "px-3.5 py-2.5 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center gap-1.5 scrollbar-none"
      }
    >
      {categories.slice(0, 2).map((cat) => (
        <Link
          key={cat.id || cat.slug}
          href={cat.url ? normalizeRoutePath(cat.url) : buildSearchUrl(cat.name)}
          onClick={onSelectLink}
          className={
            isMobile
              ? "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200/60 transition-colors"
              : "inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-full bg-white text-slate-700 hover:text-brand hover:border-brand/40 border border-slate-200/90 shadow-2xs transition-all hover:bg-slate-50"
          }
        >
          <TagIcon className={isMobile ? "w-3.5 h-3.5 text-slate-500" : "w-3 h-3 text-slate-400"} />
          <span>{cat.name}</span>
        </Link>
      ))}
      {brands.slice(0, 2).map((brandName) => (
        <Link
          key={brandName}
          href={resolveBrandHref(brandName)}
          onClick={onSelectLink}
          className={
            isMobile
              ? "inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200/60 transition-colors cursor-pointer"
              : "inline-flex items-center px-2.5 py-1 text-[11px] font-medium rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200/80 transition-all cursor-pointer shadow-2xs"
          }
        >
          <span className="text-[10px] text-slate-400 font-semibold mr-1">Brand:</span>
          <span>{brandName}</span>
        </Link>
      ))}
    </div>
  );
};

const SuggestionProductCard: React.FC<{
  product: SearchSuggestProduct;
  onSelect: () => void;
  isActive?: boolean;
  isMobile?: boolean;
}> = ({ product, onSelect, isActive = false, isMobile = false }) => {
  const { base, special, hasDiscount, discountPercent, thumbnail } = getProductPricing(product);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [thumbnail]);

  return (
    <Link
      href={normalizeRoutePath(product.slug)}
      onClick={onSelect}
      className={
        isMobile
          ? "flex items-center gap-3 p-2.5 rounded-xl bg-white border border-slate-200/90 hover:border-slate-400 transition-all active:scale-[0.99] group"
          : `flex items-center gap-3 p-2 rounded-xl transition-colors group cursor-pointer ${
              isActive ? "bg-slate-100" : "hover:bg-slate-50"
            }`
      }
    >
      <div
        className={`relative ${
          isMobile ? "w-14 h-14 border-slate-200/80" : "w-12 h-12 border-slate-200/70"
        } rounded-lg overflow-hidden bg-slate-50 border shrink-0 p-1 flex items-center justify-center`}
      >
        {thumbnail && !imgError ? (
          <CdnImage
            src={thumbnail}
            alt={product.name}
            fill
            sizes={isMobile ? "56px" : "48px"}
            className="object-contain p-0.5"
            unoptimized={typeof thumbnail === "string" && thumbnail.startsWith("http")}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
          />
        ) : (
          <ShoppingBagIcon className={`${isMobile ? "w-5 h-5" : "w-4 h-4"} text-slate-300`} />
        )}
      </div>

      <div className="flex-1 min-w-0 pr-1">
        {(product.brand || product.matchedSku) && (
          <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
            {product.brand && (
              <p
                className={`${
                  isMobile ? "text-[10px]" : "text-[9px]"
                } font-bold text-slate-500 uppercase tracking-wider leading-none`}
              >
                {product.brand}
              </p>
            )}
            {product.matchedSku && (
              <span
                className={`${
                  isMobile ? "text-[10px]" : "text-[9px]"
                } font-mono font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded leading-none`}
              >
                SKU: {product.matchedSku}
              </span>
            )}
          </div>
        )}
        <h4
          className={`${
            isMobile ? "text-xs sm:text-sm" : "text-xs sm:text-[13px]"
          } font-semibold text-slate-900 group-hover:text-black line-clamp-1 leading-snug transition-colors`}
        >
          {product.name}
        </h4>
        <div className={`flex items-center ${isMobile ? "gap-2 mt-1 flex-wrap" : "gap-1.5 mt-0.5"}`}>
          <span className={`${isMobile ? "text-sm" : "text-xs sm:text-sm"} font-bold text-slate-950 font-sans`}>
            ₹{special.toLocaleString("en-IN")}
          </span>
          {hasDiscount && (
            <>
              <span className={`${isMobile ? "text-xs" : "text-[10px]"} text-slate-400 line-through`}>
                ₹{base.toLocaleString("en-IN")}
              </span>
              <span
                className={`${
                  isMobile ? "text-[10px]" : "text-[9px]"
                } font-bold text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200/60`}
              >
                {discountPercent}% OFF
              </span>
            </>
          )}
        </div>
      </div>

      <ChevronRightIcon
        className={
          isMobile
            ? "w-4 h-4 text-slate-400 group-hover:text-slate-800 transition-all shrink-0"
            : "w-3.5 h-3.5 text-slate-300 group-hover:text-slate-800 group-hover:translate-x-0.5 transition-all shrink-0"
        }
      />
    </Link>
  );
};

const SearchSkeletonList: React.FC<{ count?: number; isMobile?: boolean }> = ({
  count = 4,
  isMobile = false,
}) => (
  <div className={isMobile ? "space-y-3" : "p-2.5 space-y-2"} aria-label="Loading search results">
    <div className="flex flex-wrap gap-1.5 pb-2 border-b border-slate-100">
      {[1, 2, 3].map((tag) => (
        <div
          key={tag}
          className={`h-6 bg-slate-100 rounded-full animate-pulse ${tag === 1 ? "w-24" : tag === 2 ? "w-20" : "w-16"}`}
        />
      ))}
    </div>
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className={`flex items-center gap-3 ${
          isMobile ? "p-2.5 rounded-xl border border-slate-100 bg-white" : "p-2 rounded-xl"
        }`}
      >
        <div
          className={`${
            isMobile ? "w-14 h-14" : "w-12 h-12"
          } rounded-lg bg-slate-100 animate-pulse shrink-0`}
        />
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="h-2.5 w-14 bg-slate-100 rounded animate-pulse" />
          <div className="h-3.5 w-4/5 bg-slate-200/80 rounded animate-pulse" />
          <div className="h-3 w-20 bg-slate-100 rounded animate-pulse" />
        </div>
      </div>
    ))}
  </div>
);

interface SearchAutocompleteProps {
  isLight: boolean;
  onClose?: () => void;
  isMobileFull?: boolean;
}

export const SearchAutocomplete: React.FC<SearchAutocompleteProps> = ({ 
  isLight,
  onClose,
  isMobileFull = false
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [isSubmittingSearch, setIsSubmittingSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCloseRef = useRef(false);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const showSubmitting = isSubmittingSearch || isPending;

  const routeKey = `${pathname}?${searchParams?.toString() || ""}`;

  // Close mobile overlay / reset submitting state once route actually changes
  useEffect(() => {
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    setIsSubmittingSearch(false);
    setIsOpen(false);
    setActiveIndex(-1);
    if (pendingCloseRef.current) {
      pendingCloseRef.current = false;
      setTimeout(() => {
        onCloseRef.current?.();
      }, 80);
    }
  }, [routeKey]);

  useEffect(() => {
    return () => {
      if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
    };
  }, []);

  // Debounce query for API calls (200ms)
  useEffect(() => {
    setActiveIndex(-1);
    const handler = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 200);
    return () => clearTimeout(handler);
  }, [query]);

  // Auto-focus input on mobile full-screen view
  useEffect(() => {
    if (isMobileFull && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isMobileFull]);

  // Fetch live suggestions only when query length >= 2
  const { data, isLoading } = useSearchSuggestions(debouncedQuery);

  // Close dropdown on outside click or Escape key
  useEffect(() => {
    if (isMobileFull) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMobileFull]);

  const handleSubmit = async (
    e?: React.FormEvent, 
    searchQuery?: string,
    categorySlug?: string,
    brandName?: string
  ) => {
    if (e) e.preventDefault();
    const finalQuery = (searchQuery !== undefined ? searchQuery : query).trim();
    if (!finalQuery || showSubmitting) return;

    setIsSubmittingSearch(true);
    setActiveIndex(-1);
    inputRef.current?.blur();

    const scheduleSafetyReset = () => {
      if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = setTimeout(() => {
        setIsSubmittingSearch(false);
        if (pendingCloseRef.current) {
          pendingCloseRef.current = false;
          onClose?.();
        }
      }, 2500);
    };

    const navigateTo = (url: string) => {
      setIsOpen(false);
      if (onClose) {
        pendingCloseRef.current = true;
      }
      startTransition(() => {
        router.push(url);
      });
      // Safety reset in case user searches the exact same URL they are already on
      scheduleSafetyReset();
    };

    const hasExplicitScope = Boolean(categorySlug || brandName);

    // Only trigger direct redirects when user submitted an unscoped search
    if (!hasExplicitScope) {
      const suggestionsAlreadyChecked =
        debouncedQuery.toLowerCase() === finalQuery.toLowerCase() && data !== undefined;

      if (data?.redirect?.url && (!searchQuery || suggestionsAlreadyChecked)) {
        navigateTo(normalizeRoutePath(data.redirect.url));
        return;
      }

      if (!suggestionsAlreadyChecked) {
        try {
          const { checkSearchRedirect } = await import("@/core/hooks/useSearch");
          const redirectRes = await Promise.race([
            checkSearchRedirect(finalQuery),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 400)),
          ]);
          if (redirectRes?.hasRedirect && redirectRes.redirectUrl) {
            navigateTo(normalizeRoutePath(redirectRes.redirectUrl));
            return;
          }
        } catch {
          // Fallback to normal search
        }
      }
    }

    navigateTo(buildSearchUrl(finalQuery, categorySlug, brandName));
  };

  const handleProductClick = () => {
    setIsOpen(false);
    setActiveIndex(-1);
    setQuery("");
    if (onClose) {
      setIsSubmittingSearch(true);
      pendingCloseRef.current = true;
      if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = setTimeout(() => {
        setIsSubmittingSearch(false);
        if (pendingCloseRef.current) {
          pendingCloseRef.current = false;
          onClose();
        }
      }, 2500);
    }
  };

  const handleScopeSelect = (scopedQuery: string, categorySlug?: string, brandName?: string) => {
    handleSubmit(undefined, scopedQuery, categorySlug, brandName);
  };

  const products = (data?.products || []).filter((p) => p.inStock);
  const categories = data?.categories || [];
  const brands = data?.brands || [];
  const brandLinks = data?.brandLinks || [];
  const scopedSuggestions = data?.scopedSuggestions || [];
  const hasResults =
    products.length > 0 ||
    categories.length > 0 ||
    brands.length > 0 ||
    scopedSuggestions.length > 0 ||
    Boolean(data?.redirect?.url);
  
  // ONLY show dropdown if debounced query is at least 2 characters (No static empty suggestions)
  const isSearchActive = debouncedQuery.length >= 2;
  const showDesktopDropdown = !isMobileFull && isOpen && isSearchActive;

  // -------------------------------------------------------------
  // MOBILE FULL-SCREEN SEARCH VIEW
  // -------------------------------------------------------------
  if (isMobileFull) {
    return (
      <div className="h-full w-full flex flex-col bg-white text-slate-900 overflow-hidden font-sans">
        {/* Top Header Bar */}
        <div className="px-3 py-2.5 border-b border-slate-200 flex items-center gap-2 bg-white shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="p-2 -ml-1 rounded-full text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors active:scale-95 cursor-pointer"
          >
            <ArrowLeftIcon className="w-5 h-5 stroke-[2.25]" />
          </button>

          <form onSubmit={(e) => handleSubmit(e)} className="flex-1 min-w-0">
            <div className="relative flex items-center bg-slate-100 rounded-full border border-slate-200/90 focus-within:border-slate-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-slate-900/5 transition-all px-3 py-1.5">
              <MagnifyingGlassIcon className="w-4 h-4 text-slate-400 shrink-0 mr-2 stroke-[2.25]" />
              <input
                ref={inputRef}
                type="search"
                enterKeyHint="search"
                placeholder="Search helmets, jackets, boots, brands..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none font-medium [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear text"
                  className="p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/80 transition-colors ml-1 cursor-pointer"
                >
                  <XMarkIcon className="w-4 h-4 stroke-[2.5]" />
                </button>
              )}
            </div>
          </form>

          <button
            type="button"
            disabled={showSubmitting}
            onClick={(e) => handleSubmit(e)}
            className="text-slate-900 hover:bg-slate-100 disabled:opacity-50 font-bold text-sm px-2.5 py-1.5 rounded-lg active:scale-95 transition-all cursor-pointer shrink-0"
          >
            Search
          </button>
        </div>

        {/* Content Area */}
        <div className="relative flex-1 overflow-y-auto overscroll-contain p-4">
          {showSubmitting ? (
            <SearchSkeletonList count={5} isMobile={true} />
          ) : !isSearchActive ? (
            /* Clean Empty State: Simple Prompt */
            <div className="h-64 flex flex-col items-center justify-center text-center px-4 text-slate-400">
              <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mb-3 text-slate-400">
                <MagnifyingGlassIcon className="w-6 h-6 stroke-[1.75]" />
              </div>
              <p className="text-sm font-medium text-slate-700">Search Store4Riders Catalog</p>
              <p className="text-xs text-slate-400 mt-1 max-w-xs">
                Type at least 2 characters to discover motorcycle helmets, riding gear, and accessories.
              </p>
            </div>
          ) : isLoading ? (
            <SearchSkeletonList count={4} isMobile={true} />
          ) : !hasResults ? (
            /* Empty Results */
            <div className="py-12 px-4 text-center">
              <p className="text-sm font-semibold text-slate-800">
                No results found for &quot;{debouncedQuery}&quot;
              </p>
              <p className="text-xs text-slate-500 mt-1.5">
                Check your spelling or try searching for a brand like Axor, SMK, Rynox, or Forma.
              </p>
            </div>
          ) : (
            /* Results List */
            <div className="space-y-4">
              {data?.isCorrected && (
                <SuggestionCorrectedBanner correctedQuery={data.correctedQuery} isMobile />
              )}

              <SuggestionRedirectBanner
                redirect={data?.redirect}
                onSelect={handleProductClick}
                isMobile
              />

              <SuggestionTaxonomyChips
                categories={categories}
                brands={brands}
                brandLinks={brandLinks}
                scopedSuggestions={scopedSuggestions}
                debouncedQuery={debouncedQuery}
                onSelectLink={handleProductClick}
                onSubmitScope={handleScopeSelect}
                isMobile
              />

              {/* Products List */}
              {products.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                    Matching Products ({products.length})
                  </div>
                  {products.map((product) => (
                    <SuggestionProductCard
                      key={product.id || product.slug}
                      product={product}
                      onSelect={handleProductClick}
                      isMobile
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Mobile Sticky Bottom CTA */}
        {!showSubmitting && isSearchActive && hasResults && (
          <div className="p-3 border-t border-slate-200 bg-white/95 backdrop-blur-md shrink-0">
            <button
              type="button"
              onClick={(e) => handleSubmit(e)}
              className="w-full bg-neutral-900 hover:bg-black text-white font-bold text-sm py-3 rounded-xl shadow-md transition-all active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>View All Results for &quot;{debouncedQuery}&quot;</span>
              <ChevronRightIcon className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // DESKTOP AUTOCOMPLETE VIEW (PROPORTIONATE, SLEEK DROPDOWN)
  // -------------------------------------------------------------
  return (
    <div 
      className="relative flex items-center group w-28 sm:w-32 md:w-36 lg:w-32 xl:w-40 2xl:w-44 focus-within:w-36 sm:focus-within:w-44 md:focus-within:w-48 lg:focus-within:w-44 xl:focus-within:w-52 2xl:focus-within:w-60 transition-all duration-300 ease-out" 
      ref={containerRef}
    >
      <form onSubmit={(e) => handleSubmit(e)} className="w-full">
        <div className={`relative flex items-center rounded-full transition-all duration-200 w-full ${
          isLight
            ? "border bg-neutral-100/90 border-neutral-200/90 shadow-2xs focus-within:bg-white focus-within:border-slate-400 focus-within:ring-2 focus-within:ring-slate-900/5"
            : "border bg-black/45 backdrop-blur-md border-white/20 shadow-md focus-within:bg-black/65 focus-within:border-white/50 focus-within:ring-2 focus-within:ring-white/20"
        }`}>
          {/* Search Icon (shows spinner while navigating) */}
          <div className="pl-3 pr-1.5 pointer-events-none flex items-center">
            {showSubmitting ? (
              <span
                className={`w-3.5 h-3.5 border-2 border-t-transparent rounded-full animate-spin shrink-0 ${
                  isLight ? "border-slate-700" : "border-white"
                }`}
              />
            ) : (
              <MagnifyingGlassIcon className={`w-4 h-4 shrink-0 transition-colors ${
                isLight
                  ? "text-neutral-400 group-focus-within:text-slate-800 stroke-[2]"
                  : "text-white/60 group-focus-within:text-white stroke-[2]"
              }`} />
            )}
          </div>

          {/* Search Input */}
          <input
            ref={inputRef}
            type="search"
            enterKeyHint="search"
            placeholder="Search catalog..."
            value={query}
            onChange={(e) => {
              const nextValue = e.target.value;
              setQuery(nextValue);
              setIsOpen(nextValue.trim().length > 0);
            }}
            onFocus={() => {
              router.prefetch("/search");
              if (debouncedQuery.length >= 2) setIsOpen(true);
            }}
            onKeyDown={(e) => {
              const visibleProducts = products.slice(0, 8);
              if (!showDesktopDropdown || visibleProducts.length === 0) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((prev) => (prev + 1) % visibleProducts.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((prev) => (prev <= 0 ? visibleProducts.length - 1 : prev - 1));
              } else if (e.key === "Enter" && activeIndex >= 0 && visibleProducts[activeIndex]) {
                e.preventDefault();
                const selected = visibleProducts[activeIndex];
                handleProductClick();
                startTransition(() => {
                  router.push(normalizeRoutePath(selected.slug));
                });
              }
            }}
            className={`w-full bg-transparent text-xs sm:text-[13px] py-1.5 sm:py-2 pl-1 pr-2 focus:outline-none font-medium transition-colors [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden ${
              isLight 
                ? "text-neutral-900 placeholder:text-neutral-400" 
                : "text-white placeholder:text-white/60"
            }`}
            aria-label="Search motorcycle riding gear and helmets"
          />

          {/* Clear Button */}
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setIsOpen(false);
              }}
              className={`mr-2.5 p-0.5 rounded-full transition-colors flex items-center justify-center cursor-pointer ${
                isLight ? "text-neutral-400 hover:text-neutral-700 bg-neutral-200/70" : "text-white/60 hover:text-white bg-white/20"
              }`}
              aria-label="Clear search"
            >
              <XMarkIcon className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          )}
        </div>
      </form>

      {/* Sleek, proportionate desktop autocomplete dropdown (Slate / Black neutral theme) */}
      {showDesktopDropdown && (
        <div className="absolute top-full mt-2 right-0 w-[340px] sm:w-[380px] max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border border-slate-200/90 overflow-hidden z-50 animate-in fade-in slide-in-from-top-1 duration-150 font-sans">
          {isLoading ? (
            <SearchSkeletonList count={4} isMobile={false} />
          ) : !hasResults ? (
            /* Empty State */
            <div className="py-8 px-4 text-center">
              <p className="text-xs sm:text-sm font-semibold text-slate-800">
                No products found for &quot;{debouncedQuery}&quot;
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Try searching for &apos;Helmets&apos;, &apos;Jackets&apos;, &apos;Axor&apos;, or &apos;SMK&apos;
              </p>
            </div>
          ) : (
            /* Results Panel */
            <div className="flex flex-col">
              {data?.isCorrected && <SuggestionCorrectedBanner correctedQuery={data.correctedQuery} />}

              <SuggestionRedirectBanner redirect={data?.redirect} onSelect={handleProductClick} />

              <SuggestionTaxonomyChips
                categories={categories}
                brands={brands}
                brandLinks={brandLinks}
                scopedSuggestions={scopedSuggestions}
                debouncedQuery={debouncedQuery}
                onSelectLink={handleProductClick}
                onSubmitScope={handleScopeSelect}
              />

              {/* Product Rows List */}
              {products.length > 0 && (
                <div className="p-2 space-y-1 max-h-[380px] overflow-y-auto scrollbar-none">
                  {products.slice(0, 8).map((product, index) => (
                    <SuggestionProductCard
                      key={product.id || product.slug}
                      product={product}
                      onSelect={handleProductClick}
                      isActive={index === activeIndex}
                    />
                  ))}
                </div>
              )}

              {/* Bottom "View All" CTA Button (Sleek Charcoal / Neutral Black) */}
              <div className="p-2.5 bg-slate-50/90 border-t border-slate-100 flex items-center justify-between">
                <button
                  type="button"
                  onClick={(e) => handleSubmit(e)}
                  className="w-full py-2.5 px-3 rounded-xl bg-neutral-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-all active:scale-[0.99] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span>View All Results for &quot;{debouncedQuery}&quot;</span>
                  <ChevronRightIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SearchAutocomplete;
