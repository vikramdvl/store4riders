import { describe, expect, it } from "vitest";
import {
  extractVariantColorFromAttributes,
  extractVariantSecondaryOption,
  filterVariantOptionAttributes,
  formatOrderLimitLabel,
  parseConfigurableVariationLabels,
} from "../index";

describe("variant-options helpers", () => {
  it("strips Magento system flags and non-option product specs from variant attributes", () => {
    const raw = {
      sku: "TEST-NOV88-YLW-M",
      color: "Yellow",
      size: "M",
      product_websites: "base",
      page_layout: "2 columns with right bar",
      display_product_options_in: "Product Info Column",
      use_config_min_qty: "1",
      small_image_label: "Yellow M Jacket",
      brand: "Rynox Gear",
      material: "Cordura 600D",
      gender: "Male",
      ship_cost: "0.000000",
    };

    expect(filterVariantOptionAttributes(raw, "size=Size,color=Color")).toEqual({
      color: "Yellow",
      size: "M",
    });
  });

  it("supports custom secondary variation axes declared via configurableVariationLabels", () => {
    const labels = parseConfigurableVariationLabels(
      "hydration_pack_option=Hydration pack option,color=Color"
    );
    expect(labels).toEqual({
      hydration_pack_option: "Hydration pack option",
      color: "Color",
    });

    const attrs = {
      color: "Black",
      hydration_pack_option: "With 2L Bladder",
      brand: "Viaterra",
      material: "Ripstop Nylon",
    };

    expect(extractVariantColorFromAttributes(attrs)).toBe("Black");
    expect(
      extractVariantSecondaryOption(
        attrs,
        "hydration_pack_option=Hydration pack option,color=Color"
      )
    ).toEqual({
      key: "hydration_pack_option",
      value: "With 2L Bladder",
      label: "HYDRATION PACK OPTION",
    });
  });

  it("never falls back to brand, material, gender, or product_websites when variant has only color", () => {
    const colorOnlyPollutedAttrs = {
      color: "Blue",
      product_websites: "base",
      brand: "Rynox Gear",
      material: "Cordura 600D",
      gender: "Male",
      page_layout: "2 columns with right bar",
    };

    expect(extractVariantSecondaryOption(colorOnlyPollutedAttrs)).toBeNull();
  });

  it("ignores Magento 10000 sentinel in formatOrderLimitLabel while keeping real per-order caps", () => {
    expect(formatOrderLimitLabel(1, 10000)).toBeNull();
    expect(formatOrderLimitLabel(1, 5)).toBe("Max 5 / order");
    expect(formatOrderLimitLabel(2, 10000)).toBe("Min 2 / order");
    expect(formatOrderLimitLabel(2, 6)).toBe("Order 2–6 / order");
  });
});
