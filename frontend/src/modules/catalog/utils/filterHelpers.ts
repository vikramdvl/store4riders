import { updateQueryUrlShallow } from "@/core/utils/shallowUrl";
import { CATALOG_PRICE_RANGES } from "@store4riders/shared-utils";

export const PRICE_RANGES = CATALOG_PRICE_RANGES;

export interface ActiveFilterPill {
  label: string;
  param: string;
  value: string;
  displayValue: string;
}

export function parseCsvParam(raw: string | null): string[] {
  return raw ? raw.split(",").map((v) => v.trim()).filter(Boolean) : [];
}

export const CATALOG_RESULTS_TOP_ID = "catalog-products-top";
const CATALOG_STICKY_HEADER_OFFSET = 96;
const CATALOG_FALLBACK_SCROLL_TOP = 120;

/**
 * Produces a deterministic query string for active filter/sort parameters,
 * intentionally excluding pagination (`page`) so post-filter scroll effects
 * do not interfere with page navigation.
 */
export function serializeCatalogFilterSignature(searchParams: URLSearchParams): string {
  const entries = Array.from(searchParams.entries())
    .filter(([key]) => key !== "page")
    .sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey)
    );
  return new URLSearchParams(entries).toString();
}

/**
 * Scrolls the viewport back up to the top of the catalog product listing
 * when the user is scrolled past it, so shrinking filter results stay visible
 * instead of stranding the user at the page footer.
 */
export function scrollToCatalogResultsTop(behavior: ScrollBehavior = "smooth"): void {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof window.scrollTo !== "function"
  ) {
    return;
  }

  // Defer scrolling while a modal/drawer locks body scroll; FloatingCatalogBar triggers
  // the scroll cleanly after unlocking on close.
  if (document.body?.style?.overflow === "hidden") return;

  const anchor = document.getElementById(CATALOG_RESULTS_TOP_ID);
  const targetTop = anchor
    ? Math.max(0, anchor.getBoundingClientRect().top + window.scrollY - CATALOG_STICKY_HEADER_OFFSET)
    : CATALOG_FALLBACK_SCROLL_TOP;

  if (window.scrollY > targetTop) {
    window.scrollTo({ top: targetTop, behavior });
  }
}

export function applyCatalogQueryParams(params: URLSearchParams, pathname?: string | null): void {
  params.delete("page");
  const currentPath =
    pathname || (typeof window !== "undefined" ? window.location.pathname : "/products");
  const qs = params.toString();
  const newUrl = qs ? `${currentPath}?${qs}` : currentPath;
  updateQueryUrlShallow(newUrl, { replace: true });
  scrollToCatalogResultsTop();
}

export function clearCatalogFilters(
  searchParams: URLSearchParams,
  pathname: string | null | undefined,
  isDedicatedBrandView: boolean
): void {
  const params = new URLSearchParams(Array.from(searchParams.entries()));
  const keepKeys = ["search", "q", "category", "sort"];
  if (isDedicatedBrandView) {
    keepKeys.push("brand");
  }
  for (const key of Array.from(params.keys())) {
    if (!keepKeys.includes(key)) {
      params.delete(key);
    }
  }
  applyCatalogQueryParams(params, pathname);
}

/**
 * Resolves the exact React Query key params for `/products/aggregations`
 * so desktop SidebarFilters and mobile FloatingCatalogBar prefetch share one cache entry.
 */
export function resolveCatalogAggregationParams(
  searchParams: { get: (key: string) => string | null },
  routeParams?: Record<string, string | string[] | undefined> | null
) {
  let category = searchParams.get("category") || "";
  if (!category && routeParams?.categorySlug) {
    const slugArr = routeParams.categorySlug as string[];
    category = slugArr[slugArr.length - 1] || "";
  }

  const rawRouteBrand =
    typeof routeParams?.brandSlug === "string"
      ? routeParams.brandSlug
      : Array.isArray(routeParams?.brandSlug)
        ? routeParams.brandSlug[routeParams.brandSlug.length - 1] || ""
        : "";
  let decodedRouteBrand = rawRouteBrand;
  if (/%[0-9a-f]{2}/i.test(rawRouteBrand)) {
    try {
      decodedRouteBrand = decodeURIComponent(rawRouteBrand);
    } catch {
      decodedRouteBrand = rawRouteBrand;
    }
  }

  const brand = searchParams.get("brand") || decodedRouteBrand || "";
  const search = searchParams.get("search") || searchParams.get("q") || "";
  const size = searchParams.get("size") || "";
  const colour = searchParams.get("colour") || searchParams.get("color") || "";
  const motorcycleModel = searchParams.get("motorcycle_model") || "";
  const minPrice = searchParams.get("minPrice") || searchParams.get("priceFrom") || searchParams.get("priceMin") || "";
  const maxPrice = searchParams.get("maxPrice") || searchParams.get("priceTo") || searchParams.get("priceMax") || "";
  const helmetType = searchParams.get("helmet_type") || "";
  const material = searchParams.get("material") || "";
  const ridingStyle = searchParams.get("riding_style") || "";
  const gender = searchParams.get("gender") || "";
  const suitableForTank = searchParams.get("suitable_for_tank") || "";
  const convertibleInBackpack = searchParams.get("convertible_in_backpack") || "";
  const luggageSuitableForUpsweptE = searchParams.get("luggage_suitable_for_upswept_e") || "";
  const magneticNonMagnetic = searchParams.get("magnetic_non_magnetic") || "";
  const onSale = searchParams.get("onSale") || "";

  return {
    category: category || undefined,
    search: search || undefined,
    brand: brand || undefined,
    size: size || undefined,
    colour: colour || undefined,
    motorcycle_model: motorcycleModel || undefined,
    minPrice: minPrice || undefined,
    maxPrice: maxPrice || undefined,
    helmet_type: helmetType || undefined,
    material: material || undefined,
    riding_style: ridingStyle || undefined,
    gender: gender || undefined,
    suitable_for_tank: suitableForTank || undefined,
    convertible_in_backpack: convertibleInBackpack || undefined,
    luggage_suitable_for_upswept_e: luggageSuitableForUpsweptE || undefined,
    magnetic_non_magnetic: magneticNonMagnetic || undefined,
    onSale: onSale || undefined,
  };
}
