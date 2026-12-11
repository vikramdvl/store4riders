"use client";

import React from "react";
import { X } from "lucide-react";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { normalizeColorCompareKey } from "@store4riders/shared-utils";
import {
  ActiveFilterPill,
  PRICE_RANGES,
  applyCatalogQueryParams,
  clearCatalogFilters,
  parseCsvParam,
} from "../utils/filterHelpers";

const DYNAMIC_PILL_LABELS: Array<{ code: string; label: string }> = [
  { code: "helmet_type", label: "HELMET TYPE" },
  { code: "riding_style", label: "RIDING STYLE" },
  { code: "motorcycle_model", label: "MOTORCYCLE MODEL" },
  { code: "gender", label: "GENDER" },
  { code: "material", label: "MATERIAL" },
  { code: "suitable_for_tank", label: "SUITABLE FOR TANK" },
  { code: "convertible_in_backpack", label: "CONVERTIBLE IN BACKPACK" },
  { code: "luggage_suitable_for_upswept_e", label: "LUGGAGE SUITABLE FOR UPSWEPT EXHAUST" },
  { code: "magnetic_non_magnetic", label: "MAGNETIC / NON MAGNETIC" },
];

interface ActiveFilterBarProps {
  pills?: ActiveFilterPill[];
  onRemovePill?: (pill: ActiveFilterPill) => void;
  onClearAll?: () => void;
  variant?: "desktop" | "inline" | "drawer";
}

export const ActiveFilterBar: React.FC<ActiveFilterBarProps> = ({
  pills: externalPills,
  onRemovePill,
  onClearAll,
  variant = "desktop",
}) => {
  const searchParams = useSearchParams();
  const params = useParams();
  const pathname = usePathname();

  const isBrandPage = !!params?.brandSlug;
  let currentCategory = searchParams.get("category") || "";
  if (!currentCategory && params?.categorySlug) {
    const slugArr = params.categorySlug as string[];
    currentCategory = slugArr[slugArr.length - 1];
  }
  const currentBrandParam = searchParams.get("brand") || "";
  const isDedicatedBrandView = isBrandPage;

  const pills = React.useMemo<ActiveFilterPill[]>(() => {
    if (externalPills) return externalPills;

    const list: ActiveFilterPill[] = [];
    const currentMinPrice = searchParams.get("minPrice") ? Number(searchParams.get("minPrice")) : undefined;
    const currentMaxPrice = searchParams.get("maxPrice") ? Number(searchParams.get("maxPrice")) : undefined;
    const activePriceObj = PRICE_RANGES.find(
      (p) => p.min === currentMinPrice && p.max === currentMaxPrice
    );
    if (activePriceObj || currentMinPrice || currentMaxPrice) {
      const display = activePriceObj
        ? activePriceObj.label
        : `₹${currentMinPrice || 0} - ₹${currentMaxPrice || "Above"}`;
      list.push({
        label: "Price",
        param: "price",
        value: activePriceObj?.id || "custom",
        displayValue: display,
      });
    }

    if ((isBrandPage || pathname === "/products") && searchParams.get("category")) {
      parseCsvParam(searchParams.get("category")).forEach((catSlug) => {
        const display = catSlug
          .replace(/-/g, " ")
          .replace(/\b\w/g, (c) => c.toUpperCase());
        list.push({
          label: "Category",
          param: "category",
          value: catSlug,
          displayValue: display,
        });
      });
    }

    if (!isDedicatedBrandView) {
      parseCsvParam(searchParams.get("brand")).forEach((b) =>
        list.push({ label: "Brand", param: "brand", value: b, displayValue: b })
      );
    }

    let sizeLabel = "Size";
    if (currentCategory?.toLowerCase().includes("boot") || currentCategory?.toLowerCase().includes("shoe")) {
      sizeLabel = "EU Size for Boots";
    } else if (currentCategory?.toLowerCase().includes("pant") || currentCategory?.toLowerCase().includes("jean")) {
      sizeLabel = "Size for Pants";
    }
    parseCsvParam(searchParams.get("size")).forEach((s) =>
      list.push({ label: sizeLabel, param: "size", value: s, displayValue: s })
    );

    parseCsvParam(searchParams.get("colour") || searchParams.get("color")).forEach((c) =>
      list.push({ label: "Color", param: "colour", value: c, displayValue: c })
    );

    DYNAMIC_PILL_LABELS.forEach(({ code, label }) => {
      parseCsvParam(searchParams.get(code)).forEach((val) =>
        list.push({ label, param: code, value: val, displayValue: val })
      );
    });

    return list;
  }, [externalPills, searchParams, isDedicatedBrandView, currentCategory]);

  if (pills.length === 0) return null;

  const handleRemove = (pill: ActiveFilterPill) => {
    if (onRemovePill) {
      onRemovePill(pill);
      return;
    }
    const next = new URLSearchParams(Array.from(searchParams.entries()));
    if (pill.param === "price") {
      next.delete("minPrice");
      next.delete("maxPrice");
    } else {
      const raw =
        pill.param === "colour"
          ? next.get("colour") || next.get("color")
          : next.get(pill.param);
      const updated = parseCsvParam(raw).filter((item) =>
        pill.param === "colour"
          ? normalizeColorCompareKey(item) !== normalizeColorCompareKey(pill.value)
          : item !== pill.value
      );
      if (pill.param === "colour") next.delete("color");
      if (updated.length > 0) next.set(pill.param, updated.join(","));
      else next.delete(pill.param);
    }
    applyCatalogQueryParams(next, pathname);
  };

  const handleClear = () => {
    if (onClearAll) {
      onClearAll();
      return;
    }
    clearCatalogFilters(
      new URLSearchParams(Array.from(searchParams.entries())),
      pathname,
      isDedicatedBrandView
    );
  };

  const isDrawer = variant === "drawer";
  const isInline = variant === "inline";

  return (
    <div
      className={
        isDrawer
          ? "mb-2.5 bg-neutral-50 border border-neutral-200 rounded-lg p-2.5"
          : isInline
            ? "flex flex-wrap items-center gap-1.5"
            : "bg-neutral-50 border border-neutral-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
      }
    >
      <div className={isDrawer ? "flex items-center justify-between mb-1.5" : isInline ? "contents" : "flex flex-wrap items-center gap-1.5 flex-1 min-w-0"}>
        {!isInline && (
          <span
            className={
              isDrawer
                ? "text-[10px] font-bold uppercase tracking-wider text-neutral-500"
                : "text-[10.5px] font-bold uppercase tracking-wider text-neutral-500 mr-1"
            }
          >
            {isDrawer ? `Active Filters (${pills.length})` : "Now Shopping By:"}
          </span>
        )}

        {!isDrawer &&
          pills.map((pill, idx) => (
            <button
              key={`${pill.param}-${pill.value}-${idx}`}
              type="button"
              suppressHydrationWarning
              aria-label={`Remove ${pill.label} ${pill.displayValue}`}
              onClick={() => handleRemove(pill)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-50 border border-neutral-200 text-[11px] font-semibold text-neutral-800 hover:border-red-300 hover:text-red-600 transition-colors cursor-pointer"
            >
              <span className="text-neutral-400 uppercase text-[9px] font-bold">{pill.label}:</span>
              <span>{pill.displayValue}</span>
              <X className="w-3 h-3 text-neutral-400" />
            </button>
          ))}

        {isDrawer && (
          <button
            type="button"
            suppressHydrationWarning
            onClick={handleClear}
            className="text-[10px] font-bold text-banner hover:text-red-700 uppercase tracking-wider cursor-pointer touch-manipulation"
          >
            Clear All
          </button>
        )}
      </div>

      {isDrawer ? (
        <div className="flex flex-wrap gap-1.5">
          {pills.map((pill, idx) => (
            <button
              key={`${pill.param}-${pill.value}-${idx}`}
              type="button"
              suppressHydrationWarning
              aria-label={`Remove ${pill.label} ${pill.displayValue}`}
              onClick={() => handleRemove(pill)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-neutral-200 text-[11px] font-semibold text-neutral-800 hover:border-red-300 hover:text-red-600 transition-colors touch-manipulation"
            >
              <span className="text-neutral-400 uppercase text-[9px] font-bold">{pill.label}:</span>
              <span>{pill.displayValue}</span>
              <X className="w-3 h-3 text-neutral-400" />
            </button>
          ))}
        </div>
      ) : (
        <button
          type="button"
          suppressHydrationWarning
          onClick={handleClear}
          className="text-[11px] font-bold text-banner hover:text-red-700 uppercase tracking-wider cursor-pointer shrink-0 ml-0.5"
        >
          Clear All
        </button>
      )}
    </div>
  );
};
