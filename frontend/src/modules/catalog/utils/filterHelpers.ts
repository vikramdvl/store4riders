import { updateQueryUrlShallow } from "@/core/utils/shallowUrl";

export const PRICE_RANGES = [
  { label: "< ₹3,000", short: "₹0.00 - ₹2,999.99", id: "under-3k", min: undefined, max: 3000 },
  { label: "₹3k – ₹6k", short: "₹3,000.00 - ₹5,999.99", id: "3k-6k", min: 3000, max: 6000 },
  { label: "₹6k – ₹10k", short: "₹6,000.00 - ₹9,999.99", id: "6k-10k", min: 6000, max: 10000 },
  { label: "> ₹10,000", short: "₹10,000.00 and above", id: "above-10k", min: 10000, max: undefined },
];

export interface ActiveFilterPill {
  label: string;
  param: string;
  value: string;
  displayValue: string;
}

export function parseCsvParam(raw: string | null): string[] {
  return raw ? raw.split(",").map((v) => v.trim()).filter(Boolean) : [];
}

export function applyCatalogQueryParams(params: URLSearchParams, pathname?: string | null): void {
  params.delete("page");
  const currentPath =
    pathname || (typeof window !== "undefined" ? window.location.pathname : "/products");
  const qs = params.toString();
  const newUrl = qs ? `${currentPath}?${qs}` : currentPath;
  updateQueryUrlShallow(newUrl, { replace: true });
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

  return {
    category: category || undefined,
    search: search || undefined,
    brand: brand || undefined,
    size: size || undefined,
    colour: colour || undefined,
    motorcycle_model: motorcycleModel || undefined,
  };
}
