import { describe, it, expect } from "vitest";
import {
  slimCategoryNodeForClient,
  slimCatalogProductForClient,
  slimCatalogProductsPayload,
} from "../catalogPayload";

describe("catalogPayload — SSR slimming & category hierarchy safety", () => {
  it("inherits ancestor sizeChart from both raw DB hierarchy and storefront navbar taxonomy fallback", () => {
    const tree = [
      {
        _id: "root_gear",
        name: "Riding Gear",
        slug: "riding-gear",
        sizeChart: "<table><tr><th>Chest</th></tr></table>",
        children: [],
      },
    ];

    // Simulated template node resolved via includeNavbarFallback when DB lacks a child doc
    const templateSubcategory = {
      id: "riding-jackets",
      _id: "riding-jackets",
      name: "Riding Jackets",
      slug: "riding-jackets",
      parentId: "root_gear",
      sizeChart: "",
    };

    const slimmed = slimCategoryNodeForClient(templateSubcategory, tree);
    expect(slimmed.sizeChart).toBe("<table><tr><th>Chest</th></tr></table>");
  });

  it("prefers exact slug/id ancestor match over singular/plural false positives", () => {
    const tree = [
      {
        _id: "alias_boot_stem",
        name: "Riding Boot Stem",
        slug: "riding-boot",
        sizeChart: "WRONG-CHART",
        children: [],
      },
      {
        _id: "gear_parent",
        name: "Riding Gear",
        slug: "riding-gear",
        sizeChart: "EXACT-PARENT-CHART",
        children: [
          {
            _id: "exact_boots",
            name: "Riding Boots",
            slug: "riding-boots",
            parentId: "gear_parent",
          },
        ],
      },
    ];

    const targetNode = {
      _id: "exact_boots",
      name: "Riding Boots",
      slug: "riding-boots",
      parentId: "gear_parent",
    };

    const slimmed = slimCategoryNodeForClient(targetNode, tree);
    expect(slimmed.sizeChart).toBe("EXACT-PARENT-CHART");
  });

  it("preserves QuickAdd / Cart / MOQ / Shipping fields while stripping heavy PDP-only HTML fields", () => {
    const rawProduct = {
      _id: "prod_1",
      name: "Rynox Tornado Pro 4 Jacket",
      slug: "rynox-tornado-pro-4",
      sku: "RYN-TP4",
      brand: "Rynox",
      categorySlug: "riding-jackets",
      categorySlugs: ["riding-jackets", "riding-gear"],
      basePrice: 8950,
      specialPrice: 7999,
      stockStatus: 1,
      qty: 12,
      minCartQty: 2,
      maxCartQty: 4,
      allowBackorders: false,
      isFreeShipping: true,
      shippingFee: 150,
      taxClassName: "GST 18%",
      weight: 2.1,
      productType: "configurable",
      isBestSeller: true,
      configurableVariationLabels: "color=Colour,jacket_size=Jacket Size",
      description: "<p>Huge HTML description</p>",
      shortDescription: "Short summary",
      faqs: [{ question: "Washable?", answer: "Yes" }],
      images: [
        { url: "https://cdn.example.com/1.jpg", altText: "Red" },
        { url: "https://cdn.example.com/2.jpg", altText: "Blue" },
        { url: "https://cdn.example.com/3.jpg", altText: "Black" },
        { url: "https://cdn.example.com/4.jpg", altText: "Grey" },
        { url: "https://cdn.example.com/5.jpg", altText: "Flu Green" },
      ],
      variants: [
        {
          sku: "RYN-TP4-RED-M",
          price: 8950,
          stock: 3,
          imageUrl: "https://cdn.example.com/1.jpg",
          attributes: { color: "Red", jacket_size: "M" },
        },
        {
          sku: "RYN-TP4-RED-L",
          price: 8950,
          stock: 2,
          imageUrl: "https://cdn.example.com/1.jpg",
          attributes: { color: "Red", jacket_size: "L" },
        },
      ],
    };

    const slimmed = slimCatalogProductForClient(rawProduct);
    expect(slimmed.minCartQty).toBe(2);
    expect(slimmed.maxCartQty).toBe(4);
    expect(slimmed.shippingFee).toBe(150);
    expect(slimmed.isFreeShipping).toBe(true);
    expect(slimmed.taxClassName).toBe("GST 18%");
    expect(slimmed.weight).toBe(2.1);
    expect(slimmed.productType).toBe("configurable");
    expect(slimmed.configurableVariationLabels).toBe("color=Colour,jacket_size=Jacket Size");
    expect(slimmed.images).toHaveLength(5);
    expect(slimmed.description).toBeUndefined();
    expect(slimmed.shortDescription).toBeUndefined();
    expect(slimmed.faqs).toBeUndefined();

    // Still deduplicates duplicate color imageUrls across size variants
    expect(slimmed.variants[0].imageUrl).toBe("https://cdn.example.com/1.jpg");
    expect(slimmed.variants[1].imageUrl).toBeUndefined();

    const payload = slimCatalogProductsPayload({ items: [rawProduct], totalCount: 1 });
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0].minCartQty).toBe(2);
  });
});
