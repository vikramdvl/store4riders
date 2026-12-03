export interface VariantPricingInput {
  isSelectionComplete: boolean;
  activeVariant?: {
    price?: number;
    specialPrice?: number;
  } | null;
  parentPriceFormatted: string;
  parentOriginalPriceFormatted?: string;
  parentDiscountBadge?: string;
}

export interface ResolvedProductPricing {
  activePrice: number;
  activePriceFormatted: string;
  activeOriginalPriceFormatted?: string;
  activeDiscountBadge?: string;
}

const formatInrWhole = (amount: number): string =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);

/**
 * Resolves the displayed PDP price, strikethrough MRP, and discount badge.
 * Keeps parent pricing active until all required variant options (color/size)
 * are selected, matching the catalog card on initial load.
 */
export const resolveActiveProductPricing = ({
  isSelectionComplete,
  activeVariant,
  parentPriceFormatted,
  parentOriginalPriceFormatted,
  parentDiscountBadge,
}: VariantPricingInput): ResolvedProductPricing => {
  const baseNumericPrice = parseFloat(parentPriceFormatted.replace(/[^0-9.]/g, "")) || 0;

  let activePrice = baseNumericPrice;
  let activeOriginalPriceFormatted = parentOriginalPriceFormatted;
  let activeDiscountBadge = parentDiscountBadge;

  if (isSelectionComplete && activeVariant && (activeVariant.price || 0) > 0) {
    const vBase = Number(activeVariant.price);
    const vSpecial = Number(activeVariant.specialPrice || 0);
    if (vSpecial > 0 && vSpecial < vBase) {
      activePrice = vSpecial;
      activeOriginalPriceFormatted = formatInrWhole(vBase);
      activeDiscountBadge = `${Math.round(((vBase - vSpecial) / vBase) * 100)}%`;
    } else {
      activePrice = vBase;
      activeOriginalPriceFormatted = undefined;
      activeDiscountBadge = undefined;
    }
  }

  const activePriceFormatted =
    activePrice > 0 ? formatInrWhole(activePrice) : parentPriceFormatted;

  return {
    activePrice,
    activePriceFormatted,
    activeOriginalPriceFormatted,
    activeDiscountBadge,
  };
};
