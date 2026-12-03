import { describe, it, expect } from "vitest";
import { resolveActiveProductPricing } from "../../utils/variantPricing";

describe("resolveActiveProductPricing", () => {
  it("keeps parent price and discount badge when size/color selection is incomplete", () => {
    const result = resolveActiveProductPricing({
      isSelectionComplete: false,
      activeVariant: { price: 5000, specialPrice: 3899 },
      parentPriceFormatted: "₹4,500",
      parentOriginalPriceFormatted: "₹5,000",
      parentDiscountBadge: "10%",
    });

    expect(result.activePrice).toBe(4500);
    expect(result.activePriceFormatted).toBe("₹4,500");
    expect(result.activeOriginalPriceFormatted).toBe("₹5,000");
    expect(result.activeDiscountBadge).toBe("10%");
  });

  it("switches to variant specialPrice and recalculated discount once selection is complete", () => {
    const result = resolveActiveProductPricing({
      isSelectionComplete: true,
      activeVariant: { price: 5000, specialPrice: 3899 },
      parentPriceFormatted: "₹4,500",
      parentOriginalPriceFormatted: "₹5,000",
      parentDiscountBadge: "10%",
    });

    expect(result.activePrice).toBe(3899);
    expect(result.activePriceFormatted).toBe("₹3,899");
    expect(result.activeOriginalPriceFormatted).toBe("₹5,000");
    expect(result.activeDiscountBadge).toBe("22%");
  });

  it("clears strikethrough MRP and badge when selected variant has no active specialPrice", () => {
    const result = resolveActiveProductPricing({
      isSelectionComplete: true,
      activeVariant: { price: 4200, specialPrice: 0 },
      parentPriceFormatted: "₹4,500",
      parentOriginalPriceFormatted: "₹5,000",
      parentDiscountBadge: "10%",
    });

    expect(result.activePrice).toBe(4200);
    expect(result.activePriceFormatted).toBe("₹4,200");
    expect(result.activeOriginalPriceFormatted).toBeUndefined();
    expect(result.activeDiscountBadge).toBeUndefined();
  });

  it("falls back to parent price for simple products without variants", () => {
    const result = resolveActiveProductPricing({
      isSelectionComplete: true,
      activeVariant: undefined,
      parentPriceFormatted: "₹1,646",
      parentOriginalPriceFormatted: "₹1,999",
      parentDiscountBadge: "18%",
    });

    expect(result.activePrice).toBe(1646);
    expect(result.activePriceFormatted).toBe("₹1,646");
    expect(result.activeOriginalPriceFormatted).toBe("₹1,999");
    expect(result.activeDiscountBadge).toBe("18%");
  });
});
