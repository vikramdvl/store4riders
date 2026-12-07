import { describe, it, expect } from "vitest";
import { calculateCheckoutPricing } from "@store4riders/shared-utils";

describe("calculateCheckoutPricing", () => {
  it("evaluates free shipping threshold against discountedSubtotal after coupon", () => {
    const res = calculateCheckoutPricing({
      items: [{ lineTotal: 2100 }],
      couponDiscount: 200, // discountedSubtotal = 1900 < 2000 threshold
      baseShippingFee: 100,
      freeShippingThreshold: 2000,
      gstPricingMode: "inclusive",
      defaultTaxRate: 18,
    });

    expect(res.subtotal).toBe(2100);
    expect(res.discountedSubtotal).toBe(1900);
    expect(res.qualifiesForFreeShipping).toBe(false);
    expect(res.shippingCost).toBe(100);
    expect(res.totalAmount).toBe(2000);
  });

  it("grants free shipping when discountedSubtotal meets threshold, while preserving heavy item surcharge", () => {
    const withoutSurcharge = calculateCheckoutPricing({
      items: [{ lineTotal: 2500 }],
      couponDiscount: 500, // discountedSubtotal = 2000 >= 2000
      baseShippingFee: 100,
      freeShippingThreshold: 2000,
    });
    expect(withoutSurcharge.qualifiesForFreeShipping).toBe(true);
    expect(withoutSurcharge.shippingCost).toBe(0);

    const withSurcharge = calculateCheckoutPricing({
      items: [{ lineTotal: 2500, shippingFee: 350 }],
      couponDiscount: 0,
      baseShippingFee: 100,
      freeShippingThreshold: 2000,
    });
    expect(withSurcharge.qualifiesForFreeShipping).toBe(true);
    expect(withSurcharge.shippingCost).toBe(350);
  });

  it("computes per-item GST using taxClassName and pro-rates across coupon discount in exclusive mode", () => {
    const res = calculateCheckoutPricing({
      items: [
        { lineTotal: 1000, taxClassName: "GST 12%" },
        { lineTotal: 1000, taxClassName: "GST 18%" },
      ],
      couponDiscount: 200, // 10% off subtotal (2000 -> 1800)
      gstPricingMode: "exclusive",
      defaultTaxRate: 18,
      baseShippingFee: 100,
      freeShippingThreshold: 5000,
    });

    // Item 1 tax = 120, Item 2 tax = 180 -> raw = 300; pro-rated 90% = 270
    expect(res.taxAmount).toBe(270);
    expect(res.taxRateLabel).toBe("GST");
    expect(res.shippingCost).toBe(100);
    expect(res.totalAmount).toBe(1800 + 270 + 100);
  });

  it("displays single item tax rate label and 0% exempt label accurately", () => {
    const res12 = calculateCheckoutPricing({
      items: [{ lineTotal: 1000, taxClassName: "GST 12%" }],
      gstPricingMode: "exclusive",
      defaultTaxRate: 18,
    });
    expect(res12.taxAmount).toBe(120);
    expect(res12.taxRateLabel).toBe("12%");

    const res0 = calculateCheckoutPricing({
      items: [{ lineTotal: 1000, taxClassName: "0% Exempt" }],
      gstPricingMode: "exclusive",
      defaultTaxRate: 18,
    });
    expect(res0.taxAmount).toBe(0);
    expect(res0.taxRateLabel).toBe("0% - Exempt");
  });

  it("computes tiered COD handling fee from discountedSubtotal and exposes preview for prepaid", () => {
    const prepaidPreview = calculateCheckoutPricing({
      items: [{ lineTotal: 4950 }],
      baseShippingFee: 100,
      freeShippingThreshold: 5000,
      isCod: false,
      codHandlingFeeEnabled: true,
      codHandlingFeeThreshold: 5000,
      codHandlingFeeTier1Amount: 100,
      codHandlingFeeTier2Amount: 200,
    });
    // discountedSubtotal (4950) <= 5000 -> tier 1 (100), even though total > 5000
    expect(prepaidPreview.codHandlingFee).toBe(0);
    expect(prepaidPreview.codHandlingFeePreview).toBe(100);
    expect(prepaidPreview.totalAmount).toBe(5050);

    const codSelected = calculateCheckoutPricing({
      items: [{ lineTotal: 6000 }],
      baseShippingFee: 100,
      freeShippingThreshold: 5000,
      isCod: true,
      codHandlingFeeEnabled: true,
      codHandlingFeeThreshold: 5000,
      codHandlingFeeTier1Amount: 100,
      codHandlingFeeTier2Amount: 200,
    });
    expect(codSelected.codHandlingFee).toBe(200);
    expect(codSelected.totalAmount).toBe(6200);
  });

  it("handles inclusive GST mode without double-adding tax to totalAmount", () => {
    const res = calculateCheckoutPricing({
      items: [{ lineTotal: 1180, taxClassName: "GST 18%" }],
      couponDiscount: 180, // discountedSubtotal = 1000
      gstPricingMode: "inclusive",
      defaultTaxRate: 18,
      baseShippingFee: 100,
      freeShippingThreshold: 2000,
    });

    // 1180 inclusive 18% -> tax 180; pro-rated by (1000/1180) = 152.54
    expect(res.taxAmount).toBe(152.54);
    expect(res.shippingCost).toBe(100);
    expect(res.totalAmount).toBe(1100);
  });

  it("grants free shipping when all items have isFreeShipping even below threshold", () => {
    const res = calculateCheckoutPricing({
      items: [
        { lineTotal: 500, isFreeShipping: true },
        { lineTotal: 400, isFreeShipping: true },
      ],
      baseShippingFee: 120,
      freeShippingThreshold: 2000,
    });

    expect(res.qualifiesForFreeShipping).toBe(true);
    expect(res.shippingCost).toBe(0);
    expect(res.totalAmount).toBe(900);
  });

  it("returns zero COD handling fee when disabled and clamps over-sized coupon discounts", () => {
    const res = calculateCheckoutPricing({
      items: [{ lineTotal: 500 }],
      couponDiscount: 999,
      baseShippingFee: 100,
      freeShippingThreshold: 1000,
      isCod: true,
      codHandlingFeeEnabled: false,
    });

    expect(res.discountedSubtotal).toBe(0);
    expect(res.shippingCost).toBe(0);
    expect(res.codHandlingFee).toBe(0);
    expect(res.codHandlingFeePreview).toBe(0);
    expect(res.totalAmount).toBe(0);
  });

  it("sums item-specific shipping surcharges (per-unit * quantity) across all items", () => {
    const freeStd = calculateCheckoutPricing({
      items: [
        { lineTotal: 799, quantity: 1, shippingFee: 150 },
        { lineTotal: 13999, quantity: 1, shippingFee: 250 },
        { lineTotal: 9597, quantity: 3, shippingFee: 250 },
      ],
      baseShippingFee: 100,
      freeShippingThreshold: 3000,
    });

    expect(freeStd.qualifiesForFreeShipping).toBe(true);
    expect(freeStd.hasHeavyItemSurcharge).toBe(true);
    expect(freeStd.shippingCost).toBe(1150);
    expect(freeStd.totalAmount).toBe(799 + 13999 + 9597 + 1150);

    const belowThreshold = calculateCheckoutPricing({
      items: [
        { lineTotal: 799, quantity: 2, shippingFee: 150 },
        { lineTotal: 999, quantity: 1, shippingFee: 250 },
      ],
      baseShippingFee: 100,
      freeShippingThreshold: 3000,
    });

    expect(belowThreshold.qualifiesForFreeShipping).toBe(false);
    expect(belowThreshold.hasHeavyItemSurcharge).toBe(true);
    expect(belowThreshold.shippingCost).toBe(550);
    expect(belowThreshold.totalAmount).toBe(799 + 999 + 550);
  });
});
