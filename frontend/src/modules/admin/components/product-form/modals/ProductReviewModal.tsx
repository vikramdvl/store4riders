"use client";

import React from "react";
import { Eye, Save, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { getIstTodayUtcMidnight } from "@store4riders/shared-utils";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { StorefrontCardPreview } from "@/modules/admin/components/StorefrontCardPreview";
import { useProductFormContext } from "../ProductFormContext";

export function ProductReviewModal() {
  const {
    isReviewModalOpen,
    setIsReviewModalOpen,
    isFormValid,
    missingFields,
    mode,
    name,
    sku,
    brand,
    basePrice,
    specialPrice,
    specialPriceToDate,
    images,
    variants,
    setVariants,
    setPrimaryImage,
    setVariantImageModalIndex,
    categoryId,
    weight,
    weightUnit,
    qty,
    status,
    createProduct,
    updateProduct,
    executeSave,
  } = useProductFormContext();

  const hasParentSpecial = specialPrice !== "" && specialPrice !== null && Number(specialPrice) > 0;
  const todayStr = getIstTodayUtcMidnight().toISOString().slice(0, 10);
  const variantsWithSpecialCount = Array.isArray(variants)
    ? variants.filter(
        (v) => v.specialPrice !== "" && v.specialPrice !== undefined && v.specialPrice !== null && Number(v.specialPrice) > 0
      ).length
    : 0;
  const undatedVariantsWithSpecialCount = Array.isArray(variants)
    ? variants.filter(
        (v) =>
          v.specialPrice !== "" &&
          v.specialPrice !== undefined &&
          v.specialPrice !== null &&
          Number(v.specialPrice) > 0 &&
          !v.specialPriceToDate
      ).length
    : 0;
  const hasOrphanVariantSpecialRisk =
    undatedVariantsWithSpecialCount > 0 &&
    (!hasParentSpecial || !specialPriceToDate || specialPriceToDate < todayStr);

  const handleClearAllVariantSpecialPrices = () => {
    if (!setVariants || variantsWithSpecialCount === 0) return;
    setVariants((prev) =>
      prev.map((v) => ({
        ...v,
        specialPrice: "",
        specialPriceFromDate: "",
        specialPriceToDate: "",
      }))
    );
    toast.success(`Cleared Special Price on ${variantsWithSpecialCount} variant(s).`);
  };

  return (
    <Modal
      isOpen={isReviewModalOpen}
      onClose={() => setIsReviewModalOpen(false)}
      title="Final Review & Confirm Save"
      maxWidth="max-w-5xl"
    >
      <div className="space-y-5">
        {/* Top Summary Header */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            <span className="font-semibold text-slate-800 truncate">
              {mode === "create"
                ? "Reviewing new product before publishing:"
                : "Reviewing product changes before saving:"}{" "}
              <strong className="text-slate-950">{name || "Untitled"}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-600 font-mono font-semibold">
              SKU: {sku || "—"}
            </span>
            <span className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700 font-semibold capitalize">
              {status}
            </span>
          </div>
        </div>

        {/* Key Metrics Strip (Visible Immediately Above Preview) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 text-xs">
          <div className="min-w-0">
            <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">Category</span>
            <span className="font-semibold text-slate-800 truncate block mt-0.5">
              {categoryId || "Default Catalog"}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">Pricing</span>
            <span className="font-semibold text-slate-800 block mt-0.5">
              ₹{basePrice || 0} {specialPrice ? `(Sale: ₹${specialPrice})` : ""}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">Weight</span>
            <span className="font-semibold text-slate-800 block mt-0.5">
              {weight !== "" && weight !== undefined ? `${weight} ${weightUnit}` : "Not set"}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">Stock Qty</span>
            <span className="font-semibold text-slate-800 block mt-0.5">
              {qty !== "" && qty !== undefined ? `${qty} units` : "0 units"}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">Media &amp; Variants</span>
            <span className="font-semibold text-slate-800 block mt-0.5">
              {images.length} photos · {variants.length} variants
            </span>
          </div>
        </div>

        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
            <Eye size={14} className="text-brand" />
            Customer Storefront Card Appearance
          </h4>
          <StorefrontCardPreview
            name={name}
            brand={brand}
            basePrice={basePrice}
            specialPrice={specialPrice}
            images={images}
            variants={variants}
            onSetPrimaryImage={(idx) => setPrimaryImage(idx)}
            onSelectColorPhoto={(targetColor) => {
              const idx = variants.findIndex(
                (v) => (v.color || "Standard").toLowerCase() === targetColor.toLowerCase()
              );
              if (idx !== -1) {
                setVariantImageModalIndex(idx);
              }
            }}
          />
        </div>

        {hasOrphanVariantSpecialRisk && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900">
            <span className="flex items-start gap-2">
              <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <span>
                <strong>
                  {undatedVariantsWithSpecialCount} variant
                  {undatedVariantsWithSpecialCount === 1 ? "" : "s"} still have a Special Price set.
                </strong>{" "}
                {!hasParentSpecial && !specialPriceToDate
                  ? "With parent Special Price and To Date empty, these variants will be live-discounted immediately."
                  : "Make sure these variant discounts are intentional before saving."}
              </span>
            </span>
            <button
              type="button"
              onClick={handleClearAllVariantSpecialPrices}
              className="px-2.5 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold transition-colors cursor-pointer shrink-0"
            >
              Clear All ({variantsWithSpecialCount}) Variant Special Prices
            </button>
          </div>
        )}

        {!isFormValid && (
          <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">
            <AlertCircle size={16} className="text-amber-600 shrink-0" />
            <span>
              Cannot save yet. Please fill in the following required fields:{" "}
              <strong>{missingFields.join(", ")}</strong>
            </span>
          </div>
        )}

        {/* Sticky Footer Actions */}
        <div className="sticky -bottom-4 sm:-bottom-6 bg-white/95 backdrop-blur-sm flex items-center justify-end gap-3 py-3.5 px-1 border-t border-slate-200">
          <Button
            type="button"
            variant="outline"
            onClick={() => setIsReviewModalOpen(false)}
            className="text-xs"
          >
            Back to Editing
          </Button>
          <Button
            type="button"
            disabled={!isFormValid || createProduct.isPending || updateProduct.isPending}
            onClick={executeSave}
            title={
              !isFormValid
                ? `Required fields missing: ${missingFields.join(", ")}`
                : "Confirm and save product"
            }
            className={`font-semibold px-6 text-xs flex items-center gap-2 shadow-md transition-all ${
              createProduct.isPending || updateProduct.isPending
                ? "bg-brand text-white opacity-95 cursor-wait shadow-sm"
                : isFormValid
                ? "bg-brand hover:bg-brand/90 text-white cursor-pointer"
                : "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed shadow-none"
            }`}
          >
            {createProduct.isPending || updateProduct.isPending ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin shrink-0" />
                <span className="font-bold text-white">
                  {mode === "create" ? "Publishing Product..." : "Updating Product..."}
                </span>
              </>
            ) : (
              <>
                <Save size={14} />
                <span>
                  {mode === "create"
                    ? "Confirm & Publish Product"
                    : "Confirm & Save Changes"}
                </span>
              </>
            )}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
