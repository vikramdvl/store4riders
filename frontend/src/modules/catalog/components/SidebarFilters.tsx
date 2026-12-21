"use client";

import React, { useMemo } from "react";
import {
  ChevronDown,
  ChevronRight,
  Check
} from "lucide-react";
import { useParams, useRouter, useSearchParams, usePathname } from "next/navigation";
import { useProductAggregations } from "@/core/hooks/useProducts";
import {
  extractNormalizedGenders,
  isJunkColorValue,
  normalizeColorCompareKey,
  slugify,
  sortSizeEntities,
} from "@store4riders/shared-utils";
import { ActiveFilterBar } from "./ActiveFilterBar";
import {
  PRICE_RANGES,
  applyCatalogQueryParams,
  clearCatalogFilters,
  parseCsvParam,
  resolveCatalogAggregationParams,
} from "../utils/filterHelpers";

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

const AccordionCollapseContext = React.createContext<(() => void) | null>(null);

function FilterOptionRow({
  label,
  count,
  checked,
  onChange,
  swatchHex,
  indentPx = 0,
  compact = false,
  onMouseEnter,
}: {
  label: string;
  count: number;
  checked: boolean;
  onChange: () => void;
  swatchHex?: string;
  indentPx?: number;
  compact?: boolean;
  onMouseEnter?: () => void;
}) {
  return (
    <label
      className="flex items-center justify-between cursor-pointer group py-0.5 select-none touch-manipulation"
      style={indentPx ? { paddingLeft: `${indentPx}px` } : undefined}
      onMouseEnter={onMouseEnter}
    >
      <div className="flex items-center gap-2 min-w-0">
        <FilterCheckbox checked={checked} onChange={onChange} ariaLabel={label} />
        {swatchHex && (
          <div
            className="w-3 h-3 rounded-sm border border-neutral-200 shrink-0"
            style={{ backgroundColor: swatchHex }}
          />
        )}
        <span
          className={`${compact ? "text-[12.5px]" : "text-[14px]"} truncate transition-colors ${
            checked ? "text-banner font-bold" : "text-neutral-700 group-hover:text-banner"
          }`}
        >
          {label}
        </span>
      </div>
      <span className={`${compact ? "text-[10px]" : "text-[11px]"} text-neutral-400 shrink-0 ml-1.5`}>({count})</span>
    </label>
  );
}

function FilterSingleOptionButton({
  active,
  onClick,
  children,
  className = "",
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const collapseSection = React.useContext(AccordionCollapseContext);

  const handleClick = () => {
    onClick();
    collapseSection?.();
  };

  return (
    <button
      type="button"
      suppressHydrationWarning
      onClick={handleClick}
      className={className}
    >
      {children}
    </button>
  );
}

function AccordionSection({
  title,
  children,
  defaultOpen = true,
  compact = false,
  collapseOnSelect = false,
  hasActiveSelection = false,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  compact?: boolean;
  collapseOnSelect?: boolean;
  hasActiveSelection?: boolean;
}) {
  const [isOpen, setIsOpen] = React.useState(defaultOpen);
  const sectionRef = React.useRef<HTMLDivElement>(null);
  const prevActiveRef = React.useRef(hasActiveSelection);

  React.useEffect(() => {
    if (prevActiveRef.current && !hasActiveSelection) {
      setIsOpen(false);
    }
    prevActiveRef.current = hasActiveSelection;
  }, [hasActiveSelection]);

  const handleToggle = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      setTimeout(() => {
        sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 160);
    }
  };

  const collapse = React.useCallback(() => {
    setIsOpen(false);
  }, []);

  return (
    <div ref={sectionRef} className={`border-b border-solid border-neutral-200 ${compact ? "py-2.5" : "py-3.5"}`}>
      <button 
        type="button"
        suppressHydrationWarning
        onClick={handleToggle} 
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between text-left cursor-pointer group outline-none touch-manipulation"
      >
        <span className={`font-bold ${compact ? "text-[11.5px]" : "text-[13px]"} uppercase tracking-wide text-neutral-900 group-hover:text-banner transition-colors`}>
          {title}
        </span>
        <ChevronDown className={`${compact ? "w-3.5 h-3.5" : "w-4 h-4"} text-neutral-400 transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`} />
      </button>
      <div className={`grid transition-all duration-300 ease-in-out ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className="overflow-hidden">
          <div className={`flex flex-col ${compact ? "gap-2 pt-2.5" : "gap-2.5 pt-3.5"}`}>
            <AccordionCollapseContext.Provider value={collapseOnSelect ? collapse : null}>
              {children}
            </AccordionCollapseContext.Provider>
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
  variant?: "sidebar" | "drawer";
  initialAggregations?: any;
}

export function SidebarFilters({ 
  isFetching = false, 
  sizeChart, 
  onOpenSizeChart,
  variant = "sidebar",
  initialAggregations,
}: SidebarFiltersProps) {
  const isDrawer = variant === "drawer";
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const pathname = usePathname();
  const [isPending, startTransition] = React.useTransition();
  const isUpdating = isFetching || isPending;
  
  const aggregationParams = useMemo(
    () => resolveCatalogAggregationParams(searchParams, params as Record<string, string | string[] | undefined>),
    [searchParams, params]
  );
  const currentCategory = aggregationParams.category || "";
  const isBrandPage = !!params?.brandSlug;
  const isAllProductsPage = pathname === "/products";
  const showCategoryFilter = isBrandPage || isAllProductsPage;
  const currentBrandParam = aggregationParams.brand || "";

  // Pass active facet filters so backend cross-filters Color/Size/Brand counts
  // (React Query keeps previousData to prevent sidebar flicker while updating)
  const useInitialAggs = Boolean(initialAggregations && !searchParams.toString());
  const { data: aggregations } = useProductAggregations(
    aggregationParams,
    useInitialAggs ? { initialData: initialAggregations } : undefined
  );
  const brandCategoryAggParams = useMemo(() => {
    if (!showCategoryFilter) return undefined;
    const rest = { ...aggregationParams };
    delete rest.category;
    return rest;
  }, [showCategoryFilter, aggregationParams]);
  const hasNonCategoryFilter = Boolean(
    brandCategoryAggParams &&
      Object.keys(brandCategoryAggParams).some((k) => k !== "brand")
  );
  const { data: brandBaseAggregations } = useProductAggregations(
    brandCategoryAggParams,
    {
      enabled: Boolean(showCategoryFilter && currentCategory),
      ...(initialAggregations && !hasNonCategoryFilter
        ? { initialData: initialAggregations }
        : {}),
    }
  );

  const rawCategoriesList =
    showCategoryFilter && currentCategory && brandBaseAggregations?.categories?.length
      ? brandBaseAggregations.categories
      : aggregations?.categories;

  const CATEGORIES = useMemo(() => {
    if (!rawCategoriesList || rawCategoriesList.length === 0) return [];

    const toCatSlug = (val: string) => slugify(val.replace(/\//g, " "));
    type CategoryNode = {
      fullName: string;
      displayName: string;
      slug: string;
      fullSlug: string;
      count: number;
      indent: number;
      pathKey: string;
      pathParts: string[];
      children: CategoryNode[];
    };

    const nodeByKey = new Map<string, CategoryNode>();
    const allNodes: CategoryNode[] = [];

    for (const c of rawCategoriesList.slice(0, 30)) {
      const rawParts = String(c?.name || "").split(">");
      const parts = rawParts
        .map((p: string) => p.trim())
        .filter((p: string) => p && !p.toLowerCase().includes("root") && !p.toLowerCase().includes("default category"));
      const displayName = parts.length > 0 ? parts[parts.length - 1] : rawParts[rawParts.length - 1].trim();
      const pathParts = parts.length > 0 ? parts.map((p: string) => p.toLowerCase()) : [displayName.toLowerCase()];
      const pathKey = pathParts.join(" > ");
      const fullSlug = parts.length > 0 ? parts.map((p: string) => toCatSlug(p)).join("/") : toCatSlug(displayName);

      if (nodeByKey.has(pathKey)) continue;

      const node: CategoryNode = {
        fullName: c.name,
        displayName,
        slug: toCatSlug(displayName),
        fullSlug,
        count: Number(c.count) || 0,
        indent: 0,
        pathKey,
        pathParts,
        children: [],
      };
      nodeByKey.set(pathKey, node);
      allNodes.push(node);
    }

    const roots: CategoryNode[] = [];
    for (const node of allNodes) {
      let parentNode: CategoryNode | undefined;
      for (let len = node.pathParts.length - 1; len >= 1; len--) {
        const candidateKey = node.pathParts.slice(0, len).join(" > ");
        const found = nodeByKey.get(candidateKey);
        if (found) {
          parentNode = found;
          break;
        }
      }
      if (parentNode) {
        parentNode.children.push(node);
      } else {
        roots.push(node);
      }
    }

    const compareNodes = (a: CategoryNode, b: CategoryNode) =>
      b.count !== a.count ? b.count - a.count : a.displayName.localeCompare(b.displayName);

    const flattened: Omit<CategoryNode, "children" | "pathKey" | "pathParts">[] = [];
    const visit = (nodes: CategoryNode[], depth: number) => {
      nodes.sort(compareNodes);
      for (const n of nodes) {
        flattened.push({
          fullName: n.fullName,
          displayName: n.displayName,
          slug: n.slug,
          fullSlug: n.fullSlug,
          count: n.count,
          indent: depth * 12,
        });
        if (n.children.length > 0) {
          visit(n.children, depth + 1);
        }
      }
    };

    visit(roots, 0);
    return flattened;
  }, [rawCategoriesList]);
    
  const activeCategories = parseCsvParam(currentCategory || null);
  const activeBrands = parseCsvParam(currentBrandParam || null);
  const activeSizes = parseCsvParam(searchParams.get("size"));
  const activeColours = parseCsvParam(searchParams.get("colour") || searchParams.get("color"));

  const BRANDS = useMemo(() => {
    if (!aggregations?.brands) return [];
    const list = aggregations.brands
      .slice(0, 15)
      .map((b: any) => ({ name: b.name, short: b.name, count: b.count }));
    for (const activeBrand of activeBrands) {
      const targetSlug = slugify(activeBrand.trim().toLowerCase());
      const alreadyShown = list.some(
        (b: any) => b.name.trim().toLowerCase() === activeBrand.trim().toLowerCase() || slugify(b.name.trim().toLowerCase()) === targetSlug
      );
      if (!alreadyShown) {
        const fromFull = aggregations.brands.find(
          (b: any) => b.name.trim().toLowerCase() === activeBrand.trim().toLowerCase() || slugify(b.name.trim().toLowerCase()) === targetSlug
        );
        list.push(
          fromFull
            ? { name: fromFull.name, short: fromFull.name, count: fromFull.count }
            : { name: activeBrand, short: activeBrand, count: 0 }
        );
      }
    }
    return list;
  }, [aggregations?.brands, activeBrands]);
    
  const SIZES = useMemo(() => {
    if (!aggregations?.sizes) return [];
    const list = aggregations.sizes.map((s: any) => ({ name: s.name, count: s.count }));
    for (const activeSize of activeSizes) {
      if (!list.some((s: any) => s.name.trim().toLowerCase() === activeSize.trim().toLowerCase())) {
        list.push({ name: activeSize, count: 0 });
      }
    }
    return sortSizeEntities(list, (s: any) => s.name);
  }, [aggregations?.sizes, activeSizes]);
    
  const COLOURS = useMemo(() => {
    if (!aggregations?.colors) return [];
    
    const rawColors = aggregations.colors
      .filter((c: any) => !isJunkColorValue(c?.name))
      .map((c: any) => ({ name: c.name, count: c.count }));
    for (const activeColour of activeColours) {
      const key = normalizeColorCompareKey(activeColour);
      if (key && !rawColors.some((c: any) => normalizeColorCompareKey(c.name) === key)) {
        rawColors.push({ name: activeColour, count: 0 });
      }
    }

    return rawColors.map((c: any) => {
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
  }, [aggregations?.colors, activeColours]);

  const DYNAMIC_FILTERS = useMemo(() => {
    if (!aggregations?.dynamicAttributes) return [];
    return Object.entries(aggregations.dynamicAttributes).map(([code, values]: [string, any]) => {
      let label = code.replace(/_/g, " ").toUpperCase();
      if (code === 'helmet_type') label = 'HELMET TYPE';
      if (code === 'riding_style') label = 'RIDING STYLE';
      if (code === 'motorcycle_model') label = 'MOTORCYCLE MODEL';
      if (code === 'luggage_suitable_for_upswept_e') label = 'LUGGAGE SUITABLE FOR UPSWEPT EXHAUST';
      if (code === 'magnetic_non_magnetic') label = 'MAGNETIC / NON MAGNETIC';

      const safeValues = Array.isArray(values) ? values : [];
      if (code === 'gender') {
        const merged = new Map<string, { name: string; count: number }>();
        for (const item of safeValues) {
          const normalizedList = extractNormalizedGenders(item?.name);
          for (const cleanGender of normalizedList) {
            const key = cleanGender.toLowerCase();
            const existing = merged.get(key);
            const itemCount = Number(item?.count) || 0;
            if (!existing) {
              merged.set(key, { name: cleanGender, count: itemCount });
            } else {
              existing.count = Math.max(existing.count, itemCount);
            }
          }
        }
        return { code, label, values: Array.from(merged.values()) };
      }

      if (code === 'motorcycle_model') {
        const sortedValues = [...safeValues].sort((a: any, b: any) =>
          String(a?.name || "").trim().localeCompare(String(b?.name || "").trim(), undefined, {
            sensitivity: "base",
            numeric: true,
          })
        );
        return { code, label, values: sortedValues };
      }

      return { code, label, values: safeValues };
    });
  }, [aggregations?.dynamicAttributes]);

  // Local optimistic state for instant (0ms) visual checkbox ticking
  const [optimisticParams, setOptimisticParams] = React.useState<Record<string, string[]>>({});

  const dynamicFilterCodesKey = DYNAMIC_FILTERS.map((df: any) => df.code).join(",");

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentBrandParam, dynamicFilterCodesKey]);

  const matchesParamValue = (paramName: string, item: string, value: string): boolean => {
    if (paramName === "gender") {
      const itemGenders = extractNormalizedGenders(item).map((g) => g.toLowerCase());
      const valueGenders = extractNormalizedGenders(value).map((g) => g.toLowerCase());
      return valueGenders.some((vg) => itemGenders.includes(vg));
    }
    if (paramName === "colour") {
      return normalizeColorCompareKey(item) === normalizeColorCompareKey(value);
    }
    if (paramName === "brand") {
      const a = item.trim().toLowerCase();
      const b = value.trim().toLowerCase();
      return a === b || slugify(a) === slugify(b);
    }
    return item.trim().toLowerCase() === value.trim().toLowerCase();
  };

  const isParamActive = (paramName: string, value: string, fallback: string[]): boolean => {
    const list = optimisticParams[paramName] !== undefined ? optimisticParams[paramName] : fallback;
    return list.some((item) => matchesParamValue(paramName, item, value));
  };
  const currentMinPrice = searchParams.get("minPrice") ? Number(searchParams.get("minPrice")) : undefined;
  const currentMaxPrice = searchParams.get("maxPrice") ? Number(searchParams.get("maxPrice")) : undefined;

  const activePriceObj = PRICE_RANGES.find(p => p.min === currentMinPrice && p.max === currentMaxPrice);
  const activePriceId = activePriceObj?.id || (currentMinPrice || currentMaxPrice ? "custom" : "all");

  const isCategoryActive = (slug: string) => {
    if (activeCategories.length === 0 && !slug) return true;
    if (activeCategories.length === 0 || !slug) return false;
    return activeCategories.some((c) => c.toLowerCase() === slug.toLowerCase());
  };

  const handleCategoryClick = (slug: string, fullSlug?: string) => {
    const queryParams = new URLSearchParams(Array.from(searchParams.entries()));
    queryParams.set("page", "1");
    
    if (showCategoryFilter) {
      if (!slug) {
        queryParams.delete("category");
      } else {
        const exists = activeCategories.some((c) => c.toLowerCase() === slug.toLowerCase());
        const updated = exists
          ? activeCategories.filter((c) => c.toLowerCase() !== slug.toLowerCase())
          : [...activeCategories, slug];
        if (updated.length > 0) {
          queryParams.set("category", updated.join(","));
        } else {
          queryParams.delete("category");
        }
      }
      applyQueryParams(queryParams);
      return;
    }

    queryParams.delete("category"); // Clean it up from search params just in case
    // If they uncheck the category, they go back to all products
    if (!slug) {
      startTransition(() => {
        router.push(`/products?${queryParams.toString()}`);
      });
    } else {
      // Use the beautiful nested URL
      const path = fullSlug ? `/${fullSlug}` : `/${slug}`;
      const qs = queryParams.toString() ? `?${queryParams.toString()}` : '';
      startTransition(() => {
        router.push(`${path}${qs}`);
      });
    }
  };

  const applyQueryParams = (params: URLSearchParams) => {
    applyCatalogQueryParams(params, pathname);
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

    applyQueryParams(params);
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
        parseCsvParam(searchParams.get(paramName))
      );
      const isAlreadyActive = current.some(item => matchesParamValue(paramName, item, value));
      const updated = isAlreadyActive
        ? current.filter(item => !matchesParamValue(paramName, item, value))
        : [...current, value];
      return { ...prev, [paramName]: updated };
    });

    const params = new URLSearchParams(Array.from(searchParams.entries()));
    const rawCurrent = paramName === "colour"
      ? params.get("colour") || params.get("color")
      : params.get(paramName);
    const current = parseCsvParam(rawCurrent);
    if (paramName === "colour") {
      params.delete("color");
    }

    if (current.some(item => matchesParamValue(paramName, item, value))) {
      const updated = current.filter(item => !matchesParamValue(paramName, item, value));
      if (updated.length > 0) params.set(paramName, updated.join(","));
      else params.delete(paramName);
    } else {
      current.push(value);
      params.set(paramName, current.join(","));
    }

    applyQueryParams(params);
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
    applyQueryParams(params);
  };

  const removeArrayParamItem = (paramName: string, value: string) => {
    toggleArrayParam(paramName, value);
  };

  const isDedicatedBrandView = isBrandPage;

  const clearAllFilters = () => {
    setOptimisticParams({});
    clearCatalogFilters(
      new URLSearchParams(Array.from(searchParams.entries())),
      pathname,
      isDedicatedBrandView
    );
  };

  // Build active pills list for "Now Shopping By"
  const activePills: { label: string; param: string; value: string; displayValue: string }[] = [];
  
  if (activePriceId !== "all") {
    let display = activePriceObj ? activePriceObj.label : `₹${currentMinPrice || 0} - ₹${currentMaxPrice || 'Above'}`;
    activePills.push({ label: "Price", param: "price", value: activePriceId, displayValue: display });
  }
  
  if (showCategoryFilter && activeCategories.length > 0) {
    activeCategories.forEach((catSlug) => {
      const matchedCat = CATEGORIES.find((c: any) => c.slug.toLowerCase() === catSlug.toLowerCase());
      activePills.push({
        label: "Category",
        param: "category",
        value: catSlug,
        displayValue: matchedCat ? matchedCat.displayName : catSlug.replace(/-/g, " "),
      });
    });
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
      
      {/* SHOPPING OPTIONS Header (Desktop Sidebar) / Compact Active Pills (Mobile Drawer) */}
      {isDrawer ? (
        <ActiveFilterBar
          variant="drawer"
          pills={activePills}
          onRemovePill={(pill) => {
            if (pill.param === "price") handlePriceSelect({ id: "all" });
            else removeArrayParamItem(pill.param, pill.value);
          }}
          onClearAll={clearAllFilters}
        />
      ) : (
        <div className="mb-2">
          <div className="flex items-center justify-between pb-2.5 border-b border-neutral-200">
            <h3 className="text-[16px] text-neutral-900 font-bold tracking-tight">Shop By</h3>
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
      )}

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
            if (c.code === 'category' && !showCategoryFilter) return false; // Keep Category filter on Brand & /products pages
            if (c.code === 'size' && (isProtectionCat || isPriceAndBrandOnlyCat)) return false;
            if (c.code === 'color' && isPriceAndBrandOnlyCat) return false;
            if (c.code === 'gender' && isGenderForbidden) return false;
            return true;
          });

          if (showCategoryFilter && !fullConfig.some(c => c.code === 'category')) {
            fullConfig.unshift({ code: 'category', label: 'Category' });
          }

          if (isBikeSpecificCat && !fullConfig.some(c => c.code === 'motorcycle_model')) {
            const priceIdx = fullConfig.findIndex(c => c.code === 'price');
            const insertIdx = priceIdx >= 0 ? priceIdx + 1 : 0;
            fullConfig.splice(insertIdx, 0, { code: 'motorcycle_model', label: 'Motorcycle Model' });
          }

          DYNAMIC_FILTERS.forEach((df: any) => {
            if (df.code === 'certification') return; // Hide certification filter
            if (df.code === 'gender' && isGenderForbidden) return; // Hide gender if category is not gender-eligible
            if (df.code === 'helmet_type' && !catLower.includes('helmet')) return; // Hide helmet type if not helmet
            if (df.code === 'motorcycle_model' && isAllProductsPage && !isBikeSpecificCat) return; // Keep Motorcycle Model for bike-specific categories only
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
              <AccordionSection key="category" title={config.label} defaultOpen={false} hasActiveSelection={Boolean(currentCategory)}>
                <div className="flex flex-col gap-2.5 max-h-72 overflow-y-auto scrollbar-thin pl-1 pr-2 py-1">
                  {CATEGORIES.map((cat: any) => {
                    const active = isCategoryActive(cat.slug);
                    return (
                      <label 
                        key={cat.fullName} 
                        className="flex items-center justify-between cursor-pointer group py-0.5 select-none"
                        style={{ paddingLeft: `${cat.indent}px` }}
                        onMouseEnter={() => {
                          if (!showCategoryFilter) {
                            const path = cat.fullSlug ? `/${cat.fullSlug}` : `/${cat.slug}`;
                            router.prefetch(path);
                          }
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FilterCheckbox 
                            checked={active}
                            onChange={() => handleCategoryClick(showCategoryFilter ? cat.slug : (active ? "" : cat.slug), cat.fullSlug)}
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
            const priceCounts = aggregations?.priceCounts as Record<string, number> | undefined;
            
            // Show price ranges that actually contain products (when priceCounts is returned)
            // or fall back to min/max overlap when counts are unavailable
            const applicableRanges = PRICE_RANGES.filter(range => {
              if (priceCounts && typeof priceCounts[range.id] === "number") {
                return priceCounts[range.id] > 0 || activePriceId === range.id;
              }
              const rangeMin = range.min || 0;
              const rangeMax = range.max || Infinity;
              return rangeMax >= minPrice && rangeMin <= maxPrice;
            });
            
            if (applicableRanges.length === 0 || (applicableRanges.length <= 1 && activePriceId === "all")) {
              return null;
            }
            
            return (
              <AccordionSection key="price" title={config.label} defaultOpen={false} compact={isDrawer} collapseOnSelect={isDrawer} hasActiveSelection={activePriceId !== "all"}>
                <div className="flex flex-col gap-1">
                  {applicableRanges.map((range) => {
                    const active = activePriceId === range.id;
                    const rangeCount = priceCounts?.[range.id];
                    return (
                      <FilterSingleOptionButton
                        key={range.id}
                        active={active}
                        onClick={() => handlePriceSelect(active ? { id: "all" } : range)}
                        className={`flex items-center justify-between gap-2 w-full ${isDrawer ? "text-[12.5px] py-0.5" : "text-[14px] py-1"} text-left cursor-pointer group touch-manipulation`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <ChevronRight className={`${isDrawer ? "w-3.5 h-3.5" : "w-4 h-4"} shrink-0 ${active ? "text-banner" : "text-neutral-400 group-hover:text-banner"}`} />
                          <span className={`truncate ${active ? "text-banner font-bold" : "text-neutral-700 group-hover:text-banner"}`}>
                            {range.short}
                          </span>
                        </div>
                        {typeof rangeCount === "number" && (
                          <span className={`${isDrawer ? "text-[10px]" : "text-[11px]"} text-neutral-400 shrink-0 ml-1.5`}>
                            ({rangeCount})
                          </span>
                        )}
                      </FilterSingleOptionButton>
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
              <AccordionSection key="size" title={sizeLabel} defaultOpen={activeSizes.length > 0} compact={isDrawer} collapseOnSelect={isDrawer} hasActiveSelection={activeSizes.length > 0}>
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
                <div className={`flex flex-col ${isDrawer ? "gap-1.5 max-h-48" : "gap-2.5 max-h-72"} overflow-y-auto scrollbar-thin pl-1 pr-2 py-1`}>
                  {SIZES.map((sz: any) => (
                    <FilterOptionRow
                      key={sz.name}
                      label={sz.name}
                      count={sz.count}
                      compact={isDrawer}
                      checked={isParamActive("size", sz.name, activeSizes)}
                      onChange={() => handleSizeToggle(sz.name)}
                    />
                  ))}
                </div>
              </AccordionSection>
            );
          }

          // 4. Brand
          if (config.code === "brand" && BRANDS.length > 0 && !isDedicatedBrandView) {
            return (
              <AccordionSection key="brand" title={config.label} defaultOpen={activeBrands.length > 0} compact={isDrawer} collapseOnSelect={isDrawer} hasActiveSelection={activeBrands.length > 0}>
                <div className={`flex flex-col ${isDrawer ? "gap-1.5 max-h-48" : "gap-2.5 max-h-72"} overflow-y-auto scrollbar-thin pl-1 pr-2 py-1`}>
                  {BRANDS.map((brand: any) => (
                    <FilterOptionRow
                      key={brand.name}
                      label={brand.short}
                      count={brand.count}
                      compact={isDrawer}
                      checked={isParamActive("brand", brand.name, activeBrands)}
                      onChange={() => handleBrandToggle(brand.name)}
                    />
                  ))}
                </div>
              </AccordionSection>
            );
          }

          // 5. Color
          if (config.code === "color" && COLOURS.length > 0) {
            return (
              <AccordionSection key="color" title={config.label} defaultOpen={activeColours.length > 0} compact={isDrawer} collapseOnSelect={isDrawer} hasActiveSelection={activeColours.length > 0}>
                <div className={`flex flex-col ${isDrawer ? "gap-1.5 max-h-48" : "gap-2.5 max-h-72"} overflow-y-auto scrollbar-thin pl-1 pr-2 py-1`}>
                  {COLOURS.map((color: any) => (
                    <FilterOptionRow
                      key={color.name}
                      label={color.name}
                      count={color.count}
                      swatchHex={color.hex}
                      compact={isDrawer}
                      checked={isParamActive("colour", color.name, activeColours)}
                      onChange={() => handleColourToggle(color.name)}
                    />
                  ))}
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
              <AccordionSection key={dynamicFilter.code} title={dynamicFilter.label} defaultOpen={false} compact={isDrawer} collapseOnSelect={isDrawer} hasActiveSelection={activeValues.length > 0}>
                <div className={`flex flex-col ${isDrawer ? "gap-1.5 max-h-52" : "gap-2 max-h-72"} overflow-y-auto scrollbar-thin pl-1 pr-2 py-1`}>
                  {dynamicFilter.values.map((val: any) => {
                    const active = isParamActive(dynamicFilter.code, val.name, activeValues);

                    if (isSingleSelect) {
                      return (
                        <FilterSingleOptionButton
                          key={val.name}
                          active={active}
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
                        </FilterSingleOptionButton>
                      );
                    }

                    return (
                      <FilterOptionRow
                        key={val.name}
                        label={val.name}
                        count={val.count}
                        compact={isDrawer}
                        checked={active}
                        onChange={() => handleDynamicFilterToggle(dynamicFilter.code, val.name)}
                      />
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
