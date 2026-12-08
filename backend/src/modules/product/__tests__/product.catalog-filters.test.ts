import { describe, it, expect } from "vitest";
import {
  buildProductVariantHref,
  doesProductMatchPriceRange,
  extractVariantAttrValue,
  getInStockProductColors,
  resolveAllMatchingColorOptions,
  resolveMatchingColorOption,
  resolveProductPricingSummary,
} from "@store4riders/shared-utils";

describe("Catalog Filter Shared Helpers (@store4riders/shared-utils)", () => {
  it("resolves product effective pricing preferring in-stock variants and lower specialPrice", () => {
    const product = {
      basePrice: 0,
      variants: [
        { price: 2500, specialPrice: 0, stock: 0 },
        { price: 5500, specialPrice: 4800, stock: 3 },
      ],
    };
    const pricing = resolveProductPricingSummary(product);
    expect(pricing.basePrice).toBe(5500);
    expect(pricing.specialPrice).toBe(4800);
    expect(pricing.effectivePrice).toBe(4800);
    expect(pricing.hasDiscount).toBe(true);
    expect(pricing.discountPercent).toBe(13);

    expect(doesProductMatchPriceRange(product, 3000, 6000)).toBe(true);
    expect(doesProductMatchPriceRange(product, undefined, 3000)).toBe(false);
  });

  it("extracts strictly in-stock colors and excludes out-of-stock variant colors from colorImages fallback", () => {
    const product = {
      stockStatus: 1,
      allowBackorders: false,
      variants: [
        { stock: 0, attributes: { color: "Green", size: "M" } },
        { stock: 4, attributes: { color: "Black", size: "M" } },
        { stock: 2, attributes: { color: "black", size: "L" } },
      ],
      colorImages: {
        Green: "https://example.com/green.jpg",
        Black: "https://example.com/black.jpg",
      },
    };

    const { colors, outOfStockVariantColors } = getInStockProductColors(product);
    expect(colors).toEqual(["Black"]);
    expect(outOfStockVariantColors.has("green")).toBe(true);
  });

  it("matches requested filter colors and builds canonical PDP hrefs with color & size", () => {
    const matched = resolveMatchingColorOption(["Matte Black", "Racing Red"], "Black,Blue");
    expect(matched).toBe("Matte Black");

    expect(
      buildProductVariantHref("/axor-apex-helmet", { color: "Matte Black", size: "M" })
    ).toBe("/axor-apex-helmet?color=Matte+Black&size=M");

    expect(
      extractVariantAttrValue({ color_code: "GL186", color: "Black", size_unit: "EU", size: "42" }, ["color", "colour"])
    ).toBe("Black");
    expect(
      extractVariantAttrValue({ size_unit: "EU", size: "42" }, ["size", "eu_size"])
    ).toBe("42");
  });

  it("uses active root specialPrice for variants lacking their own specialPrice in price-range matching", () => {
    const discountedHelmet = {
      basePrice: 3499,
      specialPrice: 2624,
      stockStatus: 1,
      allowBackorders: false,
      variants: [
        { sku: "TVS-XPOD-M", price: 3499, stock: 5 },
        { sku: "TVS-XPOD-L", price: 3499, stock: 3 },
      ],
    };

    expect(doesProductMatchPriceRange(discountedHelmet, undefined, 3000)).toBe(true);
    expect(doesProductMatchPriceRange(discountedHelmet, 3000, 6000)).toBe(false);

    // Invalid specialPrice >= basePrice must NOT override basePrice
    const nonDiscountedHelmet = {
      basePrice: 2500,
      specialPrice: 3500,
      stockStatus: 1,
      allowBackorders: false,
      variants: [{ sku: "TEST-M", price: 2500, stock: 2 }],
    };
    expect(doesProductMatchPriceRange(nonDiscountedHelmet, undefined, 3000)).toBe(true);
    expect(doesProductMatchPriceRange(nonDiscountedHelmet, 3000, 6000)).toBe(false);
  });

  it("prefers the most recently selected color when multiple color filters are active", () => {
    // User selected Black/Red first, then added Black/Blue -> "Black/Red,Black/Blue"
    const smkColors = ["Black/Red", "Black/Blue"];
    const ls2Colors = ["Black/Red"];

    expect(resolveMatchingColorOption(smkColors, "Black/Red,Black/Blue")).toBe("Black/Blue");
    expect(resolveMatchingColorOption(ls2Colors, "Black/Red,Black/Blue")).toBe("Black/Red");

    expect(resolveAllMatchingColorOptions(smkColors, "Black/Red,Black/Blue")).toEqual([
      "Black/Red",
      "Black/Blue",
    ]);
    expect(resolveAllMatchingColorOptions(ls2Colors, "Black/Red,Black/Blue")).toEqual(["Black/Red"]);
  });

  it("treats variants with positive stock or allowBackorders as in stock even when legacy variant status is disabled", () => {
    const product = {
      stockStatus: 1,
      allowBackorders: false,
      basePrice: 184,
      variants: [
        { sku: "L013CHCLEAN-200ML", price: 184, stock: 5, status: "disabled", attributes: { color: "Blue", weight_in_ml: "200 ml" } },
        { sku: "L013CHCLEAN-500ML", price: 299, stock: 0, status: "enabled", attributes: { color: "Red", weight_in_ml: "500 ml" } },
      ],
    };

    const { colors } = getInStockProductColors(product);
    expect(colors).toEqual(["Blue"]);

    const backorderProduct = {
      ...product,
      allowBackorders: true,
      variants: [
        { sku: "L013CHCLEAN-200ML", price: 184, stock: 0, status: "disabled", attributes: { color: "Blue" } },
      ],
    };
    expect(getInStockProductColors(backorderProduct).colors).toEqual(["Blue"]);
  });
});
