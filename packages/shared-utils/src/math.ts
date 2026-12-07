/**
 * Calculates the tax amount for a given base amount and tax rate.
 * @param amount - The base amount
 * @param rate - The tax rate percentage (e.g., 18 for 18%)
 * @returns The calculated tax amount
 */
export const calculateTax = (amount: number, rate: number): number => {
  return (amount * rate) / 100;
};

/**
 * Extracts tax rate from tax class name string (e.g. "GST 28%" -> 28).
 * @param taxClassName - The tax class name string from DB
 * @param defaultRate - Fallback rate if not found
 * @returns The parsed tax rate
 */
export const getTaxRateFromClass = (taxClassName?: string, defaultRate: number = 18): number => {
  if (!taxClassName) return defaultRate;
  const match = taxClassName.match(/(\d+(?:\.\d+)?)/);
  if (match) {
    const parsed = parseFloat(match[1]);
    return isNaN(parsed) ? defaultRate : parsed;
  }
  return defaultRate;
};

/**
 * Calculates taxable amount and tax amount when price is GST-inclusive.
 * Example: ₹1180 with 18% GST -> taxableAmount: ₹1000, taxAmount: ₹180.
 *
 * @param totalAmount - The gross inclusive amount
 * @param rate - The tax rate percentage (e.g. 18 for 18%)
 * @returns Object with taxableAmount and taxAmount
 */
export const calculateInclusiveTax = (totalAmount: number, rate: number): { taxableAmount: number; taxAmount: number } => {
  if (rate <= 0 || totalAmount <= 0) {
    return { taxableAmount: totalAmount, taxAmount: 0 };
  }
  const taxableAmount = Math.round((totalAmount / (1 + rate / 100)) * 100) / 100;
  const taxAmount = Math.round((totalAmount - taxableAmount) * 100) / 100;
  return { taxableAmount, taxAmount };
};

export interface CheckoutPricingItemInput {
  lineTotal: number;
  quantity?: number;
  taxClassName?: string;
  isFreeShipping?: boolean;
  shippingFee?: number;
}

export interface CheckoutPricingInput {
  items: CheckoutPricingItemInput[];
  couponDiscount?: number;
  gstPricingMode?: "inclusive" | "exclusive";
  defaultTaxRate?: number;
  baseShippingFee?: number;
  freeShippingThreshold?: number;
  isCod?: boolean;
  codHandlingFeeEnabled?: boolean;
  codHandlingFeeThreshold?: number;
  codHandlingFeeTier1Amount?: number;
  codHandlingFeeTier2Amount?: number;
}

export interface CheckoutPricingResult {
  subtotal: number;
  discountedSubtotal: number;
  qualifiesForFreeShipping: boolean;
  hasHeavyItemSurcharge: boolean;
  shippingCost: number;
  taxAmount: number;
  taxRateLabel: string;
  codHandlingFee: number;
  codHandlingFeePreview: number;
  totalAmount: number;
}

/**
 * Computes checkout shipping, GST tax (with per-item taxClassName + coupon pro-rating),
 * COD handling fee, and total payable using the exact same rules as OrderService.
 */
export const calculateCheckoutPricing = (input: CheckoutPricingInput): CheckoutPricingResult => {
  const {
    items,
    couponDiscount = 0,
    gstPricingMode = "inclusive",
    defaultTaxRate = 18,
    baseShippingFee = 0,
    freeShippingThreshold = 0,
    isCod = false,
    codHandlingFeeEnabled = true,
    codHandlingFeeThreshold = 5000,
    codHandlingFeeTier1Amount = 100,
    codHandlingFeeTier2Amount = 200,
  } = input;

  const isInclusive = gstPricingMode !== "exclusive";
  let subtotal = 0;
  let totalTax = 0;
  let totalItemShippingSurcharge = 0;
  const uniqueTaxRates = new Set<number>();

  for (const item of items) {
    const lineTotal = Math.max(0, Number(item.lineTotal) || 0);
    subtotal += lineTotal;

    const itemTaxRate = getTaxRateFromClass(item.taxClassName, defaultTaxRate);
    uniqueTaxRates.add(itemTaxRate);

    const itemTax = isInclusive
      ? calculateInclusiveTax(lineTotal, itemTaxRate).taxAmount
      : calculateTax(lineTotal, itemTaxRate);
    totalTax += itemTax;

    const itemQty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const itemShipCost = Math.max(0, Number(item.shippingFee) || 0) * itemQty;
    totalItemShippingSurcharge += itemShipCost;
  }

  const safeCouponDiscount = Math.min(subtotal, Math.max(0, Number(couponDiscount) || 0));
  const discountedSubtotal = Math.max(0, subtotal - safeCouponDiscount);

  if (subtotal > 0 && safeCouponDiscount > 0) {
    totalTax = totalTax * (1 - safeCouponDiscount / subtotal);
  }
  const taxAmount = Math.round(totalTax * 100) / 100;

  const allFreeShipping = items.length > 0 && items.every((item) => {
    const itemShipCost = Math.max(0, Number(item.shippingFee) || 0);
    return itemShipCost > 0 ? false : Boolean(item.isFreeShipping);
  });
  const qualifiesForFreeShipping =
    allFreeShipping || (freeShippingThreshold > 0 && discountedSubtotal >= freeShippingThreshold);

  const applicableStandardFee = Math.max(baseShippingFee, totalItemShippingSurcharge);
  const shippingCost = qualifiesForFreeShipping
    ? (totalItemShippingSurcharge > 0 ? totalItemShippingSurcharge : 0)
    : (discountedSubtotal > 0 ? applicableStandardFee : 0);

  const codHandlingFeePreview = codHandlingFeeEnabled
    ? (discountedSubtotal <= codHandlingFeeThreshold ? codHandlingFeeTier1Amount : codHandlingFeeTier2Amount)
    : 0;
  const codHandlingFee = isCod ? codHandlingFeePreview : 0;

  const totalAmount =
    Math.round(
      (isInclusive
        ? discountedSubtotal + shippingCost + codHandlingFee
        : discountedSubtotal + taxAmount + shippingCost + codHandlingFee) * 100
    ) / 100;

  let taxRateLabel = defaultTaxRate === 0 ? "0% - Exempt" : `${defaultTaxRate}%`;
  if (uniqueTaxRates.size === 1) {
    const [onlyRate] = Array.from(uniqueTaxRates);
    taxRateLabel = onlyRate === 0 ? "0% - Exempt" : `${onlyRate}%`;
  } else if (uniqueTaxRates.size > 1) {
    taxRateLabel = "GST";
  }

  return {
    subtotal,
    discountedSubtotal,
    qualifiesForFreeShipping,
    hasHeavyItemSurcharge: totalItemShippingSurcharge > 0 && shippingCost === totalItemShippingSurcharge,
    shippingCost,
    taxAmount,
    taxRateLabel,
    codHandlingFee,
    codHandlingFeePreview,
    totalAmount,
  };
};
