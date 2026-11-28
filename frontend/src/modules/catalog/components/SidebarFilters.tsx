"use client";

import React, { useMemo } from "react";
import { 
  X, 
  ChevronDown,
  ChevronRight,
  Check
} from "lucide-react";
import { useParams, useRouter, useSearchParams, usePathname } from "next/navigation";
import { useProductAggregations } from "@/core/hooks/useProducts";
import { slugify, sortSizeEntities } from "@store4riders/shared-utils";
import { updateQueryUrlShallow } from "@/core/utils/shallowUrl";

const PRICE_RANGES = [
  { label: "< ₹3,000", short: "₹0.00 - ₹2,999.99", id: "under-3k", min: undefined, max: 3000 },
  { label: "₹3k – ₹6k", short: "₹3,000.00 - ₹5,999.99", id: "3k-6k", min: 3000, max: 6000 },
  { label: "₹6k – ₹10k", short: "₹6,000.00 - ₹9,999.99", id: "6k-10k", min: 6000, max: 10000 },
  { label: "> ₹10,000", short: "₹10,000.00 and above", id: "above-10k", min: 10000, max: undefined },
];

function FilterCheckbox({
  checked,
  onChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <div className="relative flex items-center justify-center shrink-0">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        aria-label={ariaLabel}
        className="sr-only peer"
      />
      <div
        className={`w-4 h-4 rounded-sm border transition-all duration-150 flex items-center justify-center select-none peer-focus-visible:ring-2 peer-focus-visible:ring-banner/40 peer-focus-visible:ring-offset-1 ${
          checked
            ? "bg-banner border-banner text-white shadow-2xs"
            : "border-neutral-300 bg-white group-hover:border-neutral-400"
        }`}
      >
        {checked && <Check className="w-3 h-3 text-white stroke-[3]" />}
      </div>
    </div>
  );
}

function AccordionSection({ title, children, defaultOpen = true }: { title: string, children: React.ReactNode, defaultOpen?: boolean }) {
  const [isOpen, setIsOpen] = React.useState(defaultOpen);
  return (
    <div className="border-b border-solid border-neutral-200 py-3.5">
      <button 
        type="button"
        suppressHydrationWarning
        onClick={() => setIsOpen(!isOpen)} 
        className="w-full flex items-center justify-between text-left cursor-pointer group outline-none"
      >
        <span className="font-bold text-[13px] uppercase tracking-wide text-neutral-900 group-hover:text-banner transition-colors">{title}</span>
        <ChevronDown className={`w-4 h-4 text-neutral-400 transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`} />
      </button>
      <div className={`grid transition-all duration-300 ease-in-out ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className="overflow-hidden">
          <div className="flex flex-col gap-2.5 pt-3.5">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

interface SidebarFiltersProps {
  isFetching?: boolean;
  sizeChart?: string;
  onOpenSizeChart?: () => void;
}

export function SidebarFilters({ 
  isFetching = false, 
  sizeChart, 
  onOpenSizeChart 
}: SidebarFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const pathname = usePathname();
  const [isPending, startTransition] = React.useTransition();
  const isUpdating = isFetching || isPending;
  
  let currentCategory = searchParams.get("category") || "";
  if (!currentCategory && params?.categorySlug) {
    const slugArr = params.categorySlug as string[];
    currentCategory = slugArr[slugArr.length - 1];
  }

  // Extract brand from either URL search params or dynamic path segment (for Brand Pages)
  const isBrandPage = !!params?.brandSlug;
  const rawRouteBrand = typeof params?.brandSlug === "string"
    ? params.brandSlug
    : Array.isArray(params?.brandSlug)
      ? params.brandSlug[params.brandSlug.length - 1] || ""
      : "";
  let decodedRouteBrand = rawRouteBrand;
  if (/%[0-9a-f]{2}/i.test(rawRouteBrand)) {
    try {
      decodedRouteBrand = decodeURIComponent(rawRouteBrand);
    } catch {
      decodedRouteBrand = rawRouteBrand;
    }
  }
  const currentBrandParam = searchParams.get("brand") || decodedRouteBrand || "";
  const currentSearch = searchParams.get("search") || searchParams.get("q") || "";
  
  // Scope aggregations to the base context (category, search, or dedicated brand page).
  // Do NOT pass dynamic filter toggles (color, size, etc.) here — keeping base facets cached prevents
  // heavy un-paginated DB aggregations from firing on every single checkbox click!
  const { data: aggregations, isLoading } = useProductAggregations({
    category: currentCategory || undefined,
    search: currentSearch || undefined,
    brand: isBrandPage ? currentBrandParam : undefined,
  });

  const CATEGORIES = aggregations?.categories 
    ? aggregations.categories.slice(0, 30).map((c: any) => {
        const rawParts = c.name.split('>');
        const parts = rawParts.map((p: string) => p.trim()).filter((p: string) => 
          !p.toLowerCase().includes('root') && !p.toLowerCase().includes('default category')
        );
        const displayName = parts.length > 0 ? parts[parts.length - 1] : rawParts[rawParts.length - 1].trim();
        const indent = Math.max(0, parts.length - 1) * 12; // increased indent for visual hierarchy
        const fullSlug = parts.length > 0 ? parts.map((p: string) => slugify(p)).join('/') : slugify(displayName);
        return { 
          fullName: c.name, 
          displayName,
          slug: slugify(displayName), 
          fullSlug,
          count: c.count,
          indent
        };
      })
    : [];
    
  const BRANDS = aggregations?.brands 
    ? aggregations.brands.slice(0, 15).map((b: any) => ({ name: b.name, short: b.name, count: b.count }))
    : [];
    
  const SIZES = useMemo(() => {
    if (!aggregations?.sizes) return [];
    return sortSizeEntities(
      aggregations.sizes.map((s: any) => ({ name: s.name, count: s.count })),
      (s: any) => s.name
    );
  }, [aggregations?.sizes]);
    
  const COLOURS = useMemo(() => {
    if (!aggregations?.colors) return [];
    
    return aggregations.colors.map((c: any) => {
      const nameLower = c.name.toLowerCase();
      let hex = "#cccccc";
      
      if (nameLower.includes('red')) hex = '#DC2626';
      else if (nameLower.includes('blue')) hex = '#2563EB';
      else if (nameLower.includes('green') || nameLower.includes('olive') || nameLower.includes('khaki')) hex = '#16A34A';
      else if (nameLower.includes('yellow')) hex = '#EAB308';
      else if (nameLower.includes('orange') || nameLower.includes('org')) hex = '#EA580C';
      else if (nameLower.includes('white')) hex = '#FFFFFF';
      else if (nameLower.includes('brown') || nameLower.includes('tan')) hex = '#78350F';
      else if (nameLower.includes('grey') || nameLower.includes('gray') || nameLower.includes('anthracite') || nameLower.includes('titanium')) hex = '#6B7280';
      else if (nameLower.includes('black') || nameLower.includes('noir') || nameLower.includes('matte')) hex = '#111111';
      else if (nameLower.includes('silver')) hex = '#9CA3AF';
      else if (nameLower.includes('hi-viz') || nameLower.includes('neon')) hex = '#D9F99D';

      return { name: c.name, count: c.count, hex };
    });
  }, [aggregations?.colors]);

  const DYNAMIC_FILTERS = useMemo(() => {
    if (!aggregations?.dynamicAttributes) return [];
    return Object.entries(aggregations.dynamicAttributes).map(([code, values]: [string, any]) => {
      let label = code.replace(/_/g, " ").toUpperCase();
      if (code === 'helmet_type') label = 'HELMET TYPE';
      if (code === 'riding_style') label = 'RIDING STYLE';
      if (code === 'motorcycle_model') label = 'MOTORCYCLE MODEL';
      return { code, label, values };
    });
  }, [aggregations?.dynamicAttributes]);

  // Active filters parsing
  const activeBrands = currentBrandParam ? currentBrandParam.split(",").map(b => b.trim()) : [];
  const activeSizes = searchParams.get("size") ? searchParams.get("size")!.split(",").map(s => s.trim()) : [];
  const activeColours = searchParams.get("colour") ? searchParams.get("colour")!.split(",").map(c => c.trim()) : [];

  // Local optimistic state for instant (0ms) visual checkbox ticking
  const [optimisticParams, setOptimisticParams] = React.useState<Record<string, string[]>>({});

  React.useEffect(() => {
    const map: Record<string, string[]> = {
      brand: activeBrands,
      size: activeSizes,
      colour: activeColours,
    };
    DYNAMIC_FILTERS.forEach((df: any) => {
      const val = searchParams.get(df.code);
      map[df.code] = val ? val.split(",").map((v: string) => v.trim()) : [];
    });
    setOptimisticParams(map);
  }, [searchParams, currentBrandParam, DYNAMIC_FILTERS]);

  const isParamActive = (paramName: string, value: string, fallback: string[]): boolean => {
    const list = optimisticParams[paramName];
    return list !== undefined ? list.includes(value) : fallback.includes(value);
  };
  const currentMinPrice = searchParams.get("minPrice") ? Number(searchParams.get("minPrice")) : undefined;
  const currentMaxPrice = searchParams.get("maxPrice") ? Number(searchParams.get("maxPrice")) : undefined;

  const activePriceObj = PRICE_RANGES.find(p => p.min === currentMinPrice && p.max === currentMaxPrice);
  const activePriceId = activePriceObj?.id || (currentMinPrice || currentMaxPrice ? "custom" : "all");

  const isCategoryActive = (slug: string) => {
    if (!currentCategory && !slug) return true;
    if (!currentCategory || !slug) return false;
    return currentCategory.toLowerCase() === slug.toLowerCase();
  };

  const handleCategoryClick = (slug: string, fullSlug?: string) => {
    const queryParams = new URLSearchParams(Array.from(searchParams.entries()));
    queryParams.set("page", "1");
    
    if (isBrandPage) {
      if (!slug) {
        queryParams.delete("category");
      } else {
        queryParams.set("category", slug);
      }
      const qs = queryParams.toString() ? `?${queryParams.toString()}` : '';
      startTransition(() => {
        router.push(`/brands/${encodeURIComponent(currentBrandParam)}${qs}`, { scroll: false });
      });
      return;
    }

    queryParams.delete("category"); // Clean it up from search params just in case
    // If they uncheck the category, they go back to all products
    if (!slug) {
      startTransition(() => {
        router.push(`/products?${queryParams.toString()}`, { scroll: false });
      });
    } else {
      // Use the beautiful nested URL
      const path = fullSlug ? `/${fullSlug}` : `/${slug}`;
      const qs = queryParams.toString() ? `?${queryParams.toString()}` : '';
      startTransition(() => {
        router.push(`${path}${qs}`, { scroll: false });
      });
    }
  };

  const handleSingleSelectFilter = (paramName: string, value: string) => {
    const currentVal = searchParams.get(paramName);
    const params = new URLSearchParams(Array.from(searchParams.entries()));

    if (currentVal === value) {
      params.delete(paramName);
      setOptimisticParams(prev => {
        const next = { ...prev };
        delete next[paramName];
        return next;
      });
    } else {
      params.set(paramName, value);
      setOptimisticParams(prev => ({
        ...prev,
        [paramName]: [value]
      }));
    }

    params.delete("page");
    const currentPath = pathname || (typeof window !== "undefined" ? window.location.pathname : "/products");
    const qs = params.toString();
    const newUrl = qs ? `${currentPath}?${qs}` : currentPath;
    updateQueryUrlShallow(newUrl, { replace: true });
    startTransition(() => {
      router.replace(newUrl, { scroll: false });
    });
  };

  const toggleArrayParam = (paramName: string, value: string) => {
    if (paramName === 'motorcycle_model') {
      handleSingleSelectFilter(paramName, value);
      return;
    }
    // Instant 0ms optimistic visual toggle
    setOptimisticParams(prev => {
      const current = prev[paramName] || (
        paramName === 'brand' ? activeBrands :
        paramName === 'size' ? activeSizes :
        paramName === 'colour' ? activeColours :
        (searchParams.get(paramName) ? searchParams.get(paramName)!.split(',').map(s => s.trim()) : [])
      );
      const updated = current.includes(value)
        ? current.filter(item => item !== value)
        : [...current, value];
      return { ...prev, [paramName]: updated };
    });

    const params = new URLSearchParams(Array.from(searchParams.entries()));
    const current = params.get(paramName) ? params.get(paramName)!.split(",") : [];
    
    if (current.includes(value)) {
      const updated = current.filter(item => item !== value);
      if (updated.length > 0) params.set(paramName, updated.join(","));
      else params.delete(paramName);
    } else {
      current.push(value);
      params.set(paramName, current.join(","));
    }
    
    params.delete("page");
    const currentPath = pathname || (typeof window !== "undefined" ? window.location.pathname : "/products");
    const qs = params.toString();
    const newUrl = qs ? `${currentPath}?${qs}` : currentPath;
    updateQueryUrlShallow(newUrl, { replace: true });
    startTransition(() => {
      router.replace(newUrl, { scroll: false });
    });
  };

  const handleBrandToggle = (brandName: string) => toggleArrayParam("brand", brandName);
  const handleSizeToggle = (size: string) => toggleArrayParam("size", size);
  const handleColourToggle = (colour: string) => toggleArrayParam("colour", colour);
  const handleDynamicFilterToggle = (code: string, val: string) => toggleArrayParam(code, val);

  const handlePriceSelect = (range: any) => {
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    if (range.id === "all") {
      params.delete("minPrice");
      params.delete("maxPrice");
    } else {
      if (range.min !== undefined) params.set("minPrice", range.min.toString());
      else params.delete("minPrice");
      if (range.max !== undefined) params.set("maxPrice", range.max.toString());
      else params.delete("maxPrice");
    }
    params.delete("page");
    const currentPath = pathname || (typeof window !== "undefined" ? window.location.pathname : "/products");
    const qs = params.toString();
    const newUrl = qs ? `${currentPath}?${qs}` : currentPath;
    updateQueryUrlShallow(newUrl, { replace: true });
    startTransition(() => {
      router.replace(newUrl, { scroll: false });
    });
  };

  const removeArrayParamItem = (paramName: string, value: string) => {
    toggleArrayParam(paramName, value);
  };

  const isDedicatedBrandView = isBrandPage || (!currentCategory && !!currentBrandParam);

  const clearAllFilters = () => {
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    const keepKeys = ['search', 'q', 'category']; // Keep search query and category
    if (isDedicatedBrandView) {
      keepKeys.push('brand');
    }
    const allKeys = Array.from(params.keys());
    allKeys.forEach(key => {
      if (!keepKeys.includes(key)) {
        params.delete(key);
      }
    });
    params.delete("page");
    setOptimisticParams({});
    const currentPath = pathname || (typeof window !== "undefined" ? window.location.pathname : "/products");
    const qs = params.toString();
    const newUrl = qs ? `${currentPath}?${qs}` : currentPath;
    updateQueryUrlShallow(newUrl, { replace: true });
    startTransition(() => {
      router.replace(newUrl, { scroll: false });
    });
  };

  // Build active pills list for "Now Shopping By"
  const activePills: { label: string; param: string; value: string; displayValue: string }[] = [];
  
  if (activePriceId !== "all") {
    let display = activePriceObj ? activePriceObj.label : `₹${currentMinPrice || 0} - ₹${currentMaxPrice || 'Above'}`;
    activePills.push({ label: "Price", param: "price", value: activePriceId, displayValue: display });
  }
  
  // Only show Brand in "Now Shopping By" if it's an applied secondary filter on a category or search page,
  // NEVER when the user is already on a dedicated Brand page or browsing by Brand.
  if (!isDedicatedBrandView) {
    activeBrands.forEach(b => activePills.push({ label: "Brand", param: "brand", value: b, displayValue: b }));
  }
  let currentSizeLabel = "Size";
  if (currentCategory?.toLowerCase().includes('boot') || currentCategory?.toLowerCase().includes('shoe')) {
    currentSizeLabel = "EU Size for Boots";
  } else if (currentCategory?.toLowerCase().includes('pant') || currentCategory?.toLowerCase().includes('jean')) {
    currentSizeLabel = "Size for Pants";
  }
  activeSizes.forEach(s => activePills.push({ label: currentSizeLabel, param: "size", value: s, displayValue: s }));
  activeColours.forEach(c => activePills.push({ label: "Color", param: "colour", value: c, displayValue: c }));
  
  DYNAMIC_FILTERS.forEach(df => {
    const paramValue = searchParams.get(df.code);
    if (paramValue) {
      paramValue.split(",").map(v => v.trim()).forEach(val => {
        activePills.push({ label: df.label, param: df.code, value: val, displayValue: val });
      });
    }
  });

  return (
    <div className="w-full flex flex-col font-sans">
      
      {/* SHOPPING OPTIONS Header */}
      <div className="mb-2">
        <h3 className="text-[20px] text-neutral-800 font-medium mb-3">Shop By</h3>
        <div className="border-t-2 border-neutral-900 w-10 mb-4"></div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h4 className="text-[13px] font-bold uppercase text-neutral-900 tracking-wide">SHOPPING OPTIONS</h4>
            {isUpdating && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600 text-[10px] font-bold">
                <span className="w-2.5 h-2.5 border-2 border-neutral-300 border-t-[#FF5429] rounded-full animate-spin" />
                <span>Updating...</span>
              </span>
            )}
          </div>
          {activePills.length > 0 && (
            <button 
              type="button"
              suppressHydrationWarning
              onClick={clearAllFilters}
              className="text-[11px] font-bold text-banner hover:text-red-700 uppercase tracking-wider cursor-pointer"
            >
              Clear All
            </button>
          )}
        </div>
        {sizeChart && (
          <button
            type="button"
            suppressHydrationWarning
            onClick={onOpenSizeChart}
            className="w-full mt-3 px-3 py-2 rounded-lg bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 flex items-center justify-between text-xs font-bold text-neutral-800 transition-all cursor-pointer group shadow-2xs"
          >
            <div className="flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-brand shrink-0">
                <rect x="2" y="8" width="20" height="8" rx="1" />
                <line x1="6" y1="16" x2="6" y2="12" />
                <line x1="10" y1="16" x2="10" y2="12" />
                <line x1="14" y1="16" x2="14" y2="12" />
                <line x1="18" y1="16" x2="18" y2="12" />
              </svg>
              <span>Size Guide</span>
            </div>
            <span className="text-[10px] text-brand uppercase font-extrabold group-hover:underline">View Chart</span>
          </button>
        )}
      </div>

      {/* NOW SHOPPING BY - Active Filters Summary */}
      <div className={`transition-all duration-300 ease-in-out overflow-hidden ${activePills.length > 0 ? "max-h-[500px] opacity-100 mb-4 mt-2" : "max-h-0 opacity-0 mb-0 mt-0"}`}>
        <div className="bg-neutral-50 border border-neutral-200 p-4">
          <h5 className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-2">Now Shopping By</h5>
          <div className="flex flex-col gap-2">
            {activePills.map((pill, idx) => (
              <div key={idx} className="flex items-start justify-between group">
                <div className="flex flex-col">
                  <span className="text-[11px] font-bold text-neutral-700 uppercase">{pill.label}:</span>
                  <span className="text-[13px] font-semibold text-neutral-900">{pill.displayValue}</span>
                </div>
                <button 
                  type="button"
                  suppressHydrationWarning
                  onClick={() => {
                    if (pill.param === 'price') handlePriceSelect({ id: 'all' });
                    else removeArrayParamItem(pill.param, pill.value);
                  }}
                  className="mt-1 p-1 rounded hover:bg-neutral-200 text-neutral-400 hover:text-red-600 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Dynamic Filter Sections powered by Backend filterConfig */}
      <div className="flex flex-col">
        {(() => {
          const catLower = (currentCategory || '').toLowerCase();
          const isProtectionCat = ['protector', 'armour', 'armor', 'guard', 'knee'].some(kw => catLower.includes(kw));
          const isNonApparelCat = ['helmet', 'visor', 'luggage', 'bag', 'spare', 'care', 'gadget', 'accessory', 'accessories', 'cover', 'mount', 'light', 'women'].some(kw => catLower.includes(kw));
          const isGenderForbidden = isProtectionCat || isNonApparelCat;
          const isPriceAndBrandOnlyCat = ['chain-care', 'chain-lube', 'oils-lube', 'cleaner', 'spare', 'sprocket', 'brake', 'gadget', 'phone', 'holder', 'cover', 'light', 'filter', 'clamp', 'mount', 'harness', 'flasher'].some(kw => catLower.includes(kw));

          const isBikeAccessoryCat = ['accessor', 'auxiliary', 'light', 'filter', 'clamp', 'mount', 'harness', 'switch', 'flasher', 'cover', 'off-beat', 'rally-tower', 'performance-part', 'chain-care'].some(kw => catLower.includes(kw));
          const isSpareCat = ['spare', 'sprocket', 'radiator', 'brake', 'air-filter', 'spark-plug', 'chain-sprocket'].some(kw => catLower.includes(kw));
          const isBikeSpecificCat = catLower.includes('exhaust') || isBikeAccessoryCat || isSpareCat;

          const baseConfig = aggregations?.filterConfig || (
            isBikeSpecificCat
              ? [
                  { code: "category", label: "Category" },
                  { code: "price", label: "Price" },
                  { code: "motorcycle_model", label: "Motorcycle Model" },
                  { code: "brand", label: "Brand" },
                  { code: "color", label: "Color" }
                ]
              : [
                  { code: "category", label: "Category" },
                  { code: "price", label: "Price" },
                  { code: "size", label: "Size" },
                  { code: "brand", label: "Brand" },
                  { code: "color", label: "Color" }
                ]
          );
          
          const fullConfig = [...baseConfig].filter(c => {
            if (c.code === 'category') return false; // Hide category entirely
            if (c.code === 'size' && (isProtectionCat || isPriceAndBrandOnlyCat)) return false;
            if (c.code === 'color' && isPriceAndBrandOnlyCat) return false;
            if (c.code === 'gender' && isGenderForbidden) return false;
            return true;
          });

          if (isBikeSpecificCat && !fullConfig.some(c => c.code === 'motorcycle_model')) {
            const priceIdx = fullConfig.findIndex(c => c.code === 'price');
            const insertIdx = priceIdx >= 0 ? priceIdx + 1 : 0;
            fullConfig.splice(insertIdx, 0, { code: 'motorcycle_model', label: 'Motorcycle Model' });
          }

          DYNAMIC_FILTERS.forEach((df: any) => {
            if (df.code === 'certification') return; // Hide certification filter
            if (df.code === 'gender' && isGenderForbidden) return; // Hide gender if category is not gender-eligible
            if (df.code === 'helmet_type' && !catLower.includes('helmet')) return; // Hide helmet type if not helmet
            if (isPriceAndBrandOnlyCat && df.code !== 'motorcycle_model') return; // Hide dynamic attrs for consumables/spares/gadgets except motorcycle_model
            if (isProtectionCat && (df.code === 'gender' || df.code === 'size' || df.code === 'material' || df.code === 'riding_style')) return;
            if (!fullConfig.find(c => c.code === df.code)) {
              fullConfig.push({ code: df.code, label: df.label });
            }
          });
          
          return fullConfig.map((config: any) => {
          
          // 1. Categories
          if (config.code === "category" && CATEGORIES.length > 0) {
            return (
              <AccordionSection key="category" title={config.label} defaultOpen={false}>
                <div className="flex flex-col gap-2.5 max-h-72 overflow-y-auto scrollbar-thin pl-1 pr-2 py-1">
                  {CATEGORIES.map((cat: any) => {
                    const active = isCategoryActive(cat.slug);
                    return (
                      <label 
                        key={cat.fullName} 
                        className="flex items-center justify-between cursor-pointer group py-0.5 select-none"
                        style={{ paddingLeft: `${cat.indent}px` }}
                        onMouseEnter={() => {
                          if (!isBrandPage) {
                            const path = cat.fullSlug ? `/${cat.fullSlug}` : `/${cat.slug}`;
                            router.prefetch(path);
                          }
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FilterCheckbox 
                            checked={active}
                            onChange={() => handleCategoryClick(active ? "" : cat.slug, cat.fullSlug)}
                            ariaLabel={cat.displayName}
                          />
                          <span className={`text-[14px] truncate transition-colors ${active ? "text-banner font-bold" : "text-neutral-700 group-hover:text-banner"}`}>
                            {cat.displayName}
                          </span>
                        </div>
                        <span className="text-[11px] text-neutral-400 shrink-0 ml-2">
                          ({cat.count})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </AccordionSection>
            );
          }

          // 2. Price
          if (config.code === "price") {
            const minPrice = aggregations?.priceStats?.min || 0;
            const maxPrice = aggregations?.priceStats?.max || Infinity;
            
            // Only show price ranges that overlap with the actual products on this page
            const applicableRanges = PRICE_RANGES.filter(range => {
              const rangeMin = range.min || 0;
              const rangeMax = range.max || Infinity;
              return rangeMax >= minPrice && rangeMin <= maxPrice;
            });
            
            if (applicableRanges.length === 0) return null;
            
            return (
              <AccordionSection key="price" title={config.label} defaultOpen={true}>
                <div className="flex flex-col gap-1.5">
                  {applicableRanges.map((range) => {
                    const active = activePriceId === range.id;
                    return (
                      <button
                        type="button"
                        suppressHydrationWarning
                        key={range.id}
                        onClick={() => handlePriceSelect(range)}
                        className="flex items-center gap-2 text-[14px] text-left cursor-pointer group py-1"
                      >
                        <ChevronRight className={`w-4 h-4 ${active ? "text-banner" : "text-neutral-400 group-hover:text-banner"}`} />
                        <span className={active ? "text-banner font-bold" : "text-neutral-700 group-hover:text-banner"}>
                          {range.short}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </AccordionSection>
            );
          }

          // 3. Size
          if (config.code === "size" && SIZES.length > 0) {
            let sizeLabel = config.label;
            if (currentCategory?.toLowerCase().includes('boot') || currentCategory?.toLowerCase().includes('shoe')) {
              sizeLabel = "EU SIZE FOR BOOTS";
            } else if (currentCategory?.toLowerCase().includes('pant') || currentCategory?.toLowerCase().includes('jean')) {
              sizeLabel = "SIZE FOR PANTS";
            }
            return (
              <AccordionSection key="size" title={sizeLabel} defaultOpen={false}>
                {sizeChart && (
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={onOpenSizeChart}
                    className="w-full text-left text-xs font-bold text-brand hover:underline flex items-center gap-1.5 pb-2 mb-1 border-b border-neutral-100 cursor-pointer"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-brand shrink-0">
                      <rect x="2" y="8" width="20" height="8" rx="1" />
                      <line x1="6" y1="16" x2="6" y2="12" />
                      <line x1="10" y1="16" x2="10" y2="12" />
                      <line x1="14" y1="16" x2="14" y2="12" />
                      <line x1="18" y1="16" x2="18" y2="12" />
                    </svg>
                    <span>View {sizeLabel} Size Chart</span>
                  </button>
                )}
                <div className="flex flex-col gap-2.5 max-h-72 overflow-y-auto scrollbar-thin pl-1 pr-2 py-1">
                  {SIZES.map((sz: any) => {
                    const active = isParamActive("size", sz.name, activeSizes);
                    return (
                      <label key={sz.name} className="flex items-center justify-between cursor-pointer group py-0.5 select-none">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FilterCheckbox 
                            checked={active}
                            onChange={() => handleSizeToggle(sz.name)}
                            ariaLabel={sz.name}
                          />
                          <span className={`text-[14px] truncate transition-colors ${active ? "text-banner font-bold" : "text-neutral-700 group-hover:text-banner"}`}>
                            {sz.name}
                          </span>
                        </div>
                        <span className="text-[11px] text-neutral-400 shrink-0 ml-2">
                          ({sz.count})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </AccordionSection>
            );
          }

          // 4. Brand
          if (config.code === "brand" && BRANDS.length > 0 && !isDedicatedBrandView) {
            return (
              <AccordionSection key="brand" title={config.label} defaultOpen={false}>
                <div className="flex flex-col gap-2.5 max-h-72 overflow-y-auto scrollbar-thin pl-1 pr-2 py-1">
                  {BRANDS.map((brand: any) => {
                    const active = isParamActive("brand", brand.name, activeBrands);
                    return (
                      <label key={brand.name} className="flex items-center justify-between cursor-pointer group py-0.5 select-none">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FilterCheckbox 
                            checked={active}
                            onChange={() => handleBrandToggle(brand.name)}
                            ariaLabel={brand.short}
                          />
                          <span className={`text-[14px] truncate transition-colors ${active ? "text-banner font-bold" : "text-neutral-700 group-hover:text-banner"}`}>
                            {brand.short}
                          </span>
                        </div>
                        <span className="text-[11px] text-neutral-400 shrink-0 ml-2">
                          ({brand.count})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </AccordionSection>
            );
          }

          // 5. Color
          if (config.code === "color" && COLOURS.length > 0) {
            return (
              <AccordionSection key="color" title={config.label} defaultOpen={false}>
                <div className="flex flex-col gap-2.5 max-h-72 overflow-y-auto scrollbar-thin pl-1 pr-2 py-1">
                  {COLOURS.map((color: any) => {
                    const active = isParamActive("colour", color.name, activeColours);
                    return (
                      <label key={color.name} className="flex items-center justify-between cursor-pointer group py-0.5 select-none">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FilterCheckbox 
                            checked={active}
                            onChange={() => handleColourToggle(color.name)}
                            ariaLabel={color.name}
                          />
                          <div className="w-3.5 h-3.5 rounded-sm border border-neutral-200 shrink-0" style={{ backgroundColor: color.hex }}></div>
                          <span className={`text-[14px] truncate transition-colors ${active ? "text-banner font-bold" : "text-neutral-700 group-hover:text-banner"}`}>
                            {color.name}
                          </span>
                        </div>
                        <span className="text-[11px] text-neutral-400 shrink-0 ml-2">
                          ({color.count})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </AccordionSection>
            );
          }

          // 6. Dynamic Filter Attributes (helmet_type, gender, material, motorcycle_model, etc)
          const dynamicFilter = DYNAMIC_FILTERS.find((df: any) => df.code === config.code);
          if (dynamicFilter && dynamicFilter.values.length > 0) {
            const isSingleSelect = dynamicFilter.code === 'motorcycle_model';
            const paramValue = searchParams.get(dynamicFilter.code) || "";
            const activeValues = Array.from(new Set(paramValue ? paramValue.split(",").map((v) => v.trim()) : []));
            
            return (
              <AccordionSection key={dynamicFilter.code} title={dynamicFilter.label} defaultOpen={activeValues.length > 0 || (isBikeSpecificCat && dynamicFilter.code === 'motorcycle_model')}>
                <div className="flex flex-col gap-2 max-h-72 overflow-y-auto scrollbar-thin pl-1 pr-2 py-1">
                  {dynamicFilter.values.map((val: any) => {
                    const active = isParamActive(dynamicFilter.code, val.name, activeValues);

                    if (isSingleSelect) {
                      return (
                        <button
                          key={val.name}
                          type="button"
                          onClick={() => handleSingleSelectFilter(dynamicFilter.code, val.name)}
                          className="flex items-center justify-between text-left group py-1 transition-colors w-full cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            {active && <span className="w-1.5 h-1.5 rounded-full bg-banner shrink-0" />}
                            <span className={`text-[14px] transition-colors ${active ? "text-banner font-bold" : "text-neutral-700 group-hover:text-banner"}`}>
                              {val.name}
                            </span>
                          </div>
                          <span className="text-[11px] text-neutral-400">
                            ({val.count})
                          </span>
                        </button>
                      );
                    }

                    return (
                      <label key={val.name} className="flex items-center justify-between cursor-pointer group py-0.5 select-none">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FilterCheckbox 
                            checked={active}
                            onChange={() => handleDynamicFilterToggle(dynamicFilter.code, val.name)}
                            ariaLabel={val.name}
                          />
                          <span className={`text-[14px] truncate transition-colors ${active ? "text-banner font-bold" : "text-neutral-700 group-hover:text-banner"}`}>
                            {val.name}
                          </span>
                        </div>
                        <span className="text-[11px] text-neutral-400 shrink-0 ml-2">
                          ({val.count})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </AccordionSection>
            );
          }

          return null;
        })})()}
      </div>
    </div>
  );
}
