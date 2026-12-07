"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import TopBanner from "@/modules/homepage/components/TopBanner";
import Navbar from "@/modules/homepage/components/Navbar";
const Footer = dynamic(() => import("@/modules/homepage/components/Footer"));
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { CATALOG_SORT_OPTIONS } from "./constants/sortOptions";
import { SubcategoryTiles } from "./components/SubcategoryTiles";
import { CategorySEOAccordion } from "./components/CategorySEOAccordion";
import { CategoryDescriptionBlock } from "./components/CategoryDescriptionBlock";
import { hasMeaningfulRichHtml } from "@/core/utils/cleanRichContent";
const FloatingCatalogBar = dynamic(
  () => import("./components/FloatingCatalogBar")
);
import { CatalogProps } from "./types/catalog.types";
const SidebarSkeleton = () => (
  <div className="w-full flex flex-col gap-3 animate-pulse" aria-hidden="true">
    <div className="h-6 w-24 bg-neutral-200 rounded" />
    <div className="border-t-2 border-neutral-200 w-10 mb-1" />
    <div className="h-4 w-32 bg-neutral-200 rounded mb-2" />
    {[1, 2, 3, 4].map((i) => (
      <div key={i} className="border-b border-neutral-200 py-3 flex items-center justify-between">
        <div className="h-3.5 w-20 bg-neutral-200 rounded" />
        <div className="h-3.5 w-3.5 bg-neutral-200 rounded" />
      </div>
    ))}
  </div>
);

const SidebarFilters = dynamic(
  () => import("./components/SidebarFilters").then((mod) => mod.SidebarFilters),
  { loading: () => <SidebarSkeleton /> }
);
import { CatalogGrid } from "./components/CatalogGrid";
import { ActiveFilterBar } from "./components/ActiveFilterBar";
const StoreReviews = dynamic(
  () => import("@/modules/product-detail/components/StoreReviews").then((mod) => mod.StoreReviews),
  { ssr: false }
);
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { useStoreReviews } from "@/core/hooks/useStoreReviews";
import { useUIStore } from "@/stores/useUIStore";
import { useSearchParams, useParams, usePathname } from "next/navigation";
import { updateQueryUrlShallow } from "@/core/utils/shallowUrl";
import { DESKTOP_MEDIA_QUERY } from "@/core/utils/viewport";
import {
  CATALOG_RESULTS_TOP_ID,
  scrollToCatalogResultsTop,
  serializeCatalogFilterSignature,
} from "./utils/filterHelpers";

const SizeChartModal = dynamic(
  () => import("@/modules/product-detail/components/SizeChartModal").then((mod) => mod.SizeChartModal),
  { ssr: false }
);

/**
 * CatalogContent
 * Inner component to handle searchParams safely within Suspense
 */
const CatalogContent: React.FC<{
  products: any[];
  totalCount?: number;
  isLoading?: boolean;
  isFetching?: boolean;
  categoryNode?: any;
  onPrefetchPage?: (page: number) => void;
}> = ({ 
  products, 
  totalCount,
  isLoading,
  isFetching,
  categoryNode,
  onPrefetchPage
}) => {
  const searchParams = useSearchParams();
  const params = useParams();
  const pathname = usePathname();
  const [showSizeChart, setShowSizeChart] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);

  const filterSignature = serializeCatalogFilterSignature(searchParams);
  const currentPageParam = searchParams.get("page") || "1";
  const activeContextKey = `${pathname || ""}|${categoryNode?.slug || ""}|${filterSignature}`;
  const prevContextKeyRef = useRef(activeContextKey);
  const prevPageParamRef = useRef(currentPageParam);
  const pendingFilterScrollRef = useRef(false);

  // Ensure that if a filter change shrinks the grid asynchronously (which can cancel/clamp
  // an in-progress smooth scroll at the footer), we re-align to the top of results once loaded.
  useEffect(() => {
    if (prevPageParamRef.current !== currentPageParam) {
      prevPageParamRef.current = currentPageParam;
      // Pagination manages its own scroll (CatalogGrid.handlePageChange) unless filters also changed
      if (prevContextKeyRef.current === activeContextKey) {
        pendingFilterScrollRef.current = false;
      }
    }
    if (prevContextKeyRef.current !== activeContextKey) {
      prevContextKeyRef.current = activeContextKey;
      pendingFilterScrollRef.current = true;
    }
    if (
      !pendingFilterScrollRef.current ||
      isFetching ||
      isLoading ||
      (typeof document !== "undefined" && document.body?.style?.overflow === "hidden")
    ) {
      return;
    }
    pendingFilterScrollRef.current = false;
    let rafId = 0;
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      rafId = window.requestAnimationFrame(() => scrollToCatalogResultsTop("smooth"));
    } else {
      scrollToCatalogResultsTop("smooth");
    }
    return () => {
      if (rafId && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [activeContextKey, currentPageParam, isFetching, isLoading, products.length]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  
  const { data: publicSettings } = usePublicSettings({ includePolicyPages: false });
  const homepageReviewIds = useUIStore((state) => state.homepageReviewIds);
  const { data: storeReviewsData } = useStoreReviews({
    random: true,
    limit: 10,
    excludeIds: homepageReviewIds,
    enabled: isDesktop,
  });
  const hasStoreReviews = (storeReviewsData?.pages.flatMap((p) => p.data) || []).length > 0;
  const dynamicRating = publicSettings?.googleRating;
  const dynamicReviewCount = publicSettings?.googleReviewCount;

  const activeSizeChart = categoryNode?.sizeChart || categoryNode?.size_chart || "";
  
  let categoryParam = searchParams.get("category") || "";
  if (!categoryParam && params?.categorySlug) {
    const slugArr = params.categorySlug as string[];
    categoryParam = slugArr[slugArr.length - 1];
  }
  const sortParam = searchParams.get("sort") || "";
  let brandParam = searchParams.get("brand") || "";
  if (!brandParam && params?.brandSlug) {
    const slugArr = Array.isArray(params.brandSlug) ? params.brandSlug : [params.brandSlug];
    const rawBrandSlug = slugArr[slugArr.length - 1] || "";
    try {
      brandParam = /%[0-9a-f]{2}/i.test(rawBrandSlug) ? decodeURIComponent(rawBrandSlug) : rawBrandSlug;
    } catch {
      brandParam = rawBrandSlug;
    }
  }
  
  const searchQuery = (searchParams.get("search") || searchParams.get("q") || "").trim();

  // Strictly filter hero cards: ONLY display if admin explicitly assigned heroCategoryIds
  const assignedHeroCards = React.useMemo(() => {
    if (!Array.isArray(categoryNode?.heroCategoryIds) || categoryNode.heroCategoryIds.length === 0) {
      return [];
    }
    const rawCards = Array.isArray(categoryNode?.heroCategories) ? categoryNode.heroCategories : [];
    const allowedIdSet = new Set(
      categoryNode.heroCategoryIds.map((id: any) => String(id).toLowerCase().trim())
    );
    return rawCards.filter((card: any) => {
      const id = String(card._id || card.id || "").toLowerCase().trim();
      const slug = String(card.slug || "").toLowerCase().trim();
      return (id && allowedIdSet.has(id)) || (slug && allowedIdSet.has(slug));
    });
  }, [categoryNode]);

  const formatSlugLabel = (slug: string) => slug.replace(/-/g, " ");
  const cleanBrandLabel = brandParam ? (categoryNode?.name || formatSlugLabel(brandParam)) : "";
  const isQueryCoveredByBrand = Boolean(
    searchQuery &&
      cleanBrandLabel &&
      cleanBrandLabel.toLowerCase().includes(searchQuery.toLowerCase().trim())
  );
  const searchDisplayLabel = searchQuery
    ? cleanBrandLabel
      ? isQueryCoveredByBrand
        ? cleanBrandLabel
        : `${searchQuery} by ${cleanBrandLabel}`
      : searchQuery
    : "";

  const activeNodeSlug = categoryParam || brandParam;
  const pageTitle = searchDisplayLabel
    ? `RESULTS FOR "${searchDisplayLabel.toUpperCase()}"`
    : activeNodeSlug
    ? (categoryNode?.name || formatSlugLabel(activeNodeSlug)).toUpperCase()
    : "ALL PRODUCTS";



  const breadcrumbItems: { label: string; href?: string }[] = [
    { label: "HOME", href: "/" }
  ];

  if (searchDisplayLabel) {
    breadcrumbItems.push({ label: "SEARCH" });
    breadcrumbItems.push({ label: `"${searchDisplayLabel.toUpperCase()}"` });
  } else if (params?.categorySlug && Array.isArray(params.categorySlug)) {
    const slugArr = params.categorySlug as string[];
    let currentPath = "";
    slugArr.forEach((slug, idx) => {
      currentPath += `/${slug}`;
      const isLast = idx === slugArr.length - 1;
      const label = (isLast && categoryNode?.name ? categoryNode.name : formatSlugLabel(slug)).toUpperCase();
      if (isLast) {
        breadcrumbItems.push({ label });
      } else {
        breadcrumbItems.push({ label, href: currentPath });
      }
    });
  } else if (brandParam && categoryParam) {
    breadcrumbItems.push({ label: "BRANDS", href: "/brands" });
    breadcrumbItems.push({ label: brandParam.replace(/-/g, " ").toUpperCase(), href: `/brands/${brandParam}` });
    breadcrumbItems.push({ label: categoryParam.replace(/-/g, " ").toUpperCase() });
  } else if (categoryParam) {
    breadcrumbItems.push({ label: "PRODUCTS", href: "/products" });
    breadcrumbItems.push({ label: categoryParam.replace(/-/g, " ").toUpperCase() });
  } else if (brandParam) {
    breadcrumbItems.push({ label: "BRANDS", href: "/brands" });
    breadcrumbItems.push({ label: (categoryNode?.name || brandParam.replace(/-/g, " ")).toUpperCase() });
  } else {
    breadcrumbItems.push({ label: "PRODUCTS" });
  }
  









  const handleSortChange = (newSort: string) => {
    const current = new URLSearchParams(Array.from(searchParams.entries()));
    if (newSort) {
      current.set("sort", newSort);
    } else {
      current.delete("sort");
    }
    current.delete("page");
    const currentPath = pathname || (typeof window !== "undefined" ? window.location.pathname : "");
    const qs = current.toString();
    const newUrl = qs ? `${currentPath}?${qs}` : currentPath;
    updateQueryUrlShallow(newUrl, { replace: true });
    scrollToCatalogResultsTop();
  };

  const hasCategoryDescription = hasMeaningfulRichHtml(categoryNode?.description);

  const visibleFaqs = React.useMemo(() => {
    if (!Array.isArray(categoryNode?.faqs)) return [];
    return categoryNode.faqs.filter(
      (f: any) => f && hasMeaningfulRichHtml(f.question) && hasMeaningfulRichHtml(f.answer)
    );
  }, [categoryNode?.faqs]);

  return (
    <>
      {/* 1. Breadcrumb Navigation */}
      <Breadcrumb items={breadcrumbItems} />

      {/* 2. Main Catalog Area (Structured exactly as user wireframe) */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-3 sm:px-6 pt-3 pb-16 md:pb-20">
        
        {/* Category Heading (SEO H1) & Size Guide */}
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="min-w-0 flex-1">
            <h1 className="font-sans text-base min-[375px]:text-lg sm:text-2xl md:text-3xl font-extrabold uppercase tracking-wide text-neutral-900 leading-tight">
              {pageTitle}
            </h1>
            {searchDisplayLabel && (
              <p className="text-xs sm:text-sm text-neutral-500 font-medium mt-1">
                Found <strong className="text-neutral-900 font-bold">{totalCount || products.length}</strong> {totalCount === 1 ? "product" : "products"} for &ldquo;<span className="text-neutral-900 font-semibold">{searchDisplayLabel}</span>&rdquo;
              </p>
            )}
          </div>

          {activeSizeChart && (
            <button
              type="button"
              onClick={() => setShowSizeChart(true)}
              className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-800 text-[11px] sm:text-sm font-bold shadow-2xs hover:border-neutral-300 active:scale-95 transition-all cursor-pointer select-none"
              title={`View ${pageTitle} Size Guide`}
              aria-label={`View ${pageTitle} Size Guide`}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-brand shrink-0"
              >
                <rect x="2" y="8" width="20" height="8" rx="1" />
                <line x1="6" y1="16" x2="6" y2="12" />
                <line x1="10" y1="16" x2="10" y2="12" />
                <line x1="14" y1="16" x2="14" y2="12" />
                <line x1="18" y1="16" x2="18" y2="12" />
              </svg>
              <span>Size Guide</span>
            </button>
          )}
        </div>

        
        {/* 3. Subcategory Tiles / Hero Showcase Cards (Mobile Only as per design, strictly admin-assigned only) */}
        {assignedHeroCards.length > 0 && (
          <div className="block lg:hidden">
            <SubcategoryTiles 
              categoryName={pageTitle} 
              categorySlug={categoryParam || ""} 
              subcategories={assignedHeroCards} 
            />
          </div>
        )}

        {/* --- CLIENT LAYOUT REQUIREMENT: TWO ACCORDIONS AT TOP --- */}
        {categoryNode?.topAccordions && categoryNode.topAccordions.length > 0 && (
          <div className="w-full flex flex-col gap-2 mb-6 mt-4">
            <CategorySEOAccordion 
              categoryName="Category Top Info" 
              items={categoryNode.topAccordions.map((a: any, i: number) => ({ id: 'acc-'+i, title: a.title, content: a.content }))}
            />
        </div>
        )}

        {/* Category Description & Google Reviews Accordions */}
        <div className={`w-full flex flex-col gap-2 ${hasCategoryDescription ? "mb-6 mt-4" : "hidden md:flex mb-6 mt-4"}`}>
          <CategorySEOAccordion 
            categoryName="Category Info & Reviews" 
            items={[
              ...(hasCategoryDescription ? [{
                id: 'cat-desc',
                title: categoryParam ? 'Category Description' : (brandParam ? 'Brand Description' : 'Description'),
                content: <CategoryDescriptionBlock description={categoryNode.description} pageTitle={pageTitle} />
              }] : []),
              ...(hasStoreReviews ? [{
                id: 'google-reviews',
                title: (
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="w-[24px] h-[24px] rounded-full bg-neutral-50 border border-neutral-100 flex items-center justify-center shrink-0 shadow-2xs">
                      <svg className="w-[13px] h-[13px]" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                      </svg>
                    </div>
                    <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-neutral-900">
                      STORE REVIEWS
                    </span>
                    {dynamicRating && dynamicRating > 0 ? (
                      <span className="inline-flex items-center gap-1 bg-white border border-neutral-200/80 px-2 py-0.5 rounded-full text-[10px] font-bold text-neutral-800 shadow-2xs ml-0.5">
                        <span suppressHydrationWarning className="text-amber-500">★ {dynamicRating}</span>
                      </span>
                    ) : null}
                  </div>
                ),
                content: <StoreReviews hideHeader={true} />,
                className: 'hidden md:block'
              }] : [])
            ]}
          />
        </div>

        {/* 6. Product Grid + Desktop Sidebar Section */}
        <div className="flex flex-col lg:flex-row gap-6 xl:gap-10 items-start mt-4">
          
          {/* Left Sidebar Filters — Desktop only (On mobile/tablet, accessed via bottom floating bar) */}
          <aside className="hidden lg:block w-64 xl:w-[272px] shrink-0 lg:sticky lg:top-24 self-start max-h-[calc(100vh-112px)] overflow-y-auto scrollbar-thin pr-2">
            {isDesktop ? (
              <SidebarFilters 
                isFetching={isFetching} 
                sizeChart={activeSizeChart} 
                onOpenSizeChart={() => setShowSizeChart(true)} 
              />
            ) : (
              <SidebarSkeleton />
            )}
          </aside>

          {/* Right Product Grid (2 columns on mobile with dark gradient name & price overlay) */}
          <section id={CATALOG_RESULTS_TOP_ID} className="flex-1 w-full min-w-0">
            {/* Sort & Count Header (Responsive: Visible on both Mobile & Desktop; Desktop also utilizes middle space for active filter pills) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 sm:pb-4 border-b border-neutral-100 mb-4 sm:mb-6">
              <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                <span className="text-[11px] sm:text-xs font-bold text-neutral-400 uppercase tracking-wider truncate">
                  {totalCount !== undefined ? `${totalCount.toLocaleString()} ${totalCount === 1 ? "Product" : "Products"}` : "Products Overview"}
                </span>
                {isFetching && (
                  <span className="flex items-center gap-1.5 text-xs text-neutral-500 font-medium shrink-0">
                    <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 border-2 border-neutral-300 border-t-[#FF5429] rounded-full animate-spin" />
                    <span className="hidden min-[420px]:inline text-[10px] sm:text-[11px] font-semibold text-neutral-500 tracking-normal">Filtering...</span>
                  </span>
                )}
              </div>

              <div className="hidden lg:flex flex-1 min-w-0 items-center">
                <ActiveFilterBar variant="inline" />
              </div>

              <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                <label htmlFor="catalog-sort" className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-neutral-500 whitespace-nowrap">
                  Sort by:
                </label>
                <SearchableSelect
                  id="catalog-sort"
                  searchable={false}
                  options={CATALOG_SORT_OPTIONS}
                  value={sortParam}
                  onChange={handleSortChange}
                  className="w-[155px] sm:w-[175px] z-30"
                  buttonClassName="!rounded-lg !py-1.5 !px-2.5 !bg-neutral-50 hover:!bg-neutral-100 !border-neutral-200 !text-[11px] sm:!text-xs !font-semibold !text-neutral-800"
                />
              </div>
            </div>

            <CatalogGrid 
              products={products} 
              totalCount={totalCount} 
              isLoading={isLoading}
              isFetching={isFetching}
              onPrefetchPage={onPrefetchPage}
            />
          </section>
        </div>

        
        {/* --- CLIENT LAYOUT REQUIREMENT: FAQ AT BOTTOM WITH SCHEMA --- */}
        {visibleFaqs.length > 0 && (
          <div className="cv-auto mt-12 pt-8 border-t border-neutral-200 flex flex-col items-center">
            <div className="w-full max-w-4xl">
              <h2 className="font-bold text-lg min-[375px]:text-xl sm:text-2xl uppercase tracking-wide text-neutral-900 leading-tight mb-6 text-center">
                Frequently Asked Questions
              </h2>
              <CategorySEOAccordion 
                categoryName={pageTitle} 
                enableFaqSchema={true}
                items={visibleFaqs.map((f: any, i: number) => ({ id: 'faq-'+i, title: f.question, content: f.answer }))}
              />
        </div>
        </div>
        )}


        {/* 7. Floating Reviews & Category Filter Bar (Mobile only) */}
        <FloatingCatalogBar 
          totalCount={totalCount} 
          isFetching={isFetching} 
          averageRating={dynamicRating}
          reviewCount={dynamicReviewCount}
          sizeChart={activeSizeChart}
          onOpenSizeChart={() => setShowSizeChart(true)}
        />

        {/* Category Size Chart Modal (Desktop & Mobile) */}
        {activeSizeChart && showSizeChart && (
          <SizeChartModal
            isOpen={showSizeChart}
            onClose={() => setShowSizeChart(false)}
            sizeChart={activeSizeChart}
            productName={`${pageTitle} Size Guide`}
          />
        )}
      </main>
    </>
  );
};

/**
 * CatalogModule
 * 
 * Semantic, SEO-friendly layout for the Product Listing Page.
 */
export const CatalogModule: React.FC<CatalogProps> = ({ products, totalCount, isLoading, isFetching, categoryNode, onPrefetchPage }) => {
  return (
    <div className="w-full flex flex-col font-sans bg-white relative min-h-screen">
      
      {/* 1. Header Global Area */}
      <TopBanner
        message="Helmets, jackets, gloves: 100% genuine, EMI and COD available."
      />
      <div className="bg-[#161616] border-b border-[#2a2a2a] sticky top-0 z-40 shadow-xs">
        <Navbar
          logoText="Store4Riders"
          theme="dark-solid"
        />
      </div>

      <div className="w-full flex-1 flex flex-col">
        <CatalogContent 
          products={products} 
          totalCount={totalCount} 
          isLoading={isLoading}
          isFetching={isFetching}
          categoryNode={categoryNode}
          onPrefetchPage={onPrefetchPage}
        />
      </div>

      {/* 4. Global Footer */}
      <div className="cv-auto bg-neutral-950 pb-32 lg:pb-0 w-full mt-auto"><Footer /></div>
    </div>
  );
};
