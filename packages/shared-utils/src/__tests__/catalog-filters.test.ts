import { describe, it, expect } from "vitest";
import {
  buildProductVariantHref,
  doesProductMatchPriceRange,
  extractNormalizedGenders,
  getGenderQueryTerms,
  getInStockProductColors,
  resolveMatchingColorOption,
  resolveProductPricingSummary,
  splitMultiValueAttribute,
} from "../catalog-filters";

describe("catalog-filters shared utilities", () => {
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
  });

  it("splits Magento multi-value attributes and normalizes gender tokens without duplicates", () => {
    expect(splitMultiValueAttribute('Male"|"Unisex')).toEqual(["Male", "Unisex"]);
    expect(splitMultiValueAttribute('"Touring"|"City"|touring')).toEqual(["Touring", "City"]);
    expect(splitMultiValueAttribute("N/A, -")).toEqual([]);

    expect(extractNormalizedGenders('Male"|"Unisex')).toEqual(["Men", "Unisex"]);
    expect(extractNormalizedGenders("male|unisex|")).toEqual(["Men", "Unisex"]);
    expect(extractNormalizedGenders("MALE|Unisex|Female ")).toEqual(["Men", "Unisex", "Women"]);
    expect(extractNormalizedGenders("Male/Unisex")).toEqual(["Men", "Unisex"]);
    expect(extractNormalizedGenders("Male, Men, male, MENS")).toEqual(["Men"]);
    expect(extractNormalizedGenders('Female"|"Women"|"Ladies')).toEqual(["Women"]);

    expect(getGenderQueryTerms("Men")).toContain("male");
    expect(getGenderQueryTerms("Men")).toContain("men");
    expect(getGenderQueryTerms("Women")).toContain("female");
    expect(getGenderQueryTerms("Women")).toContain("women");
  });
});
