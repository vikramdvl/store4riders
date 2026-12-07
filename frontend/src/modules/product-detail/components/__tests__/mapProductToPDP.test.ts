import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "test-nov88-jacket" }),
}));

vi.mock("@/core/hooks/useProducts", () => ({
  useProductBySlug: () => ({ data: null, isLoading: false, error: null }),
  useProductKit: () => ({ data: [] }),
  useProductUpsell: () => ({ data: [] }),
  useProductCrossSell: () => ({ data: [] }),
  useProductReviews: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useStoreReviews", () => ({
  useStoreReviews: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({ data: {} }),
}));

vi.mock("@/stores/useRecentViewsStore", () => ({
  useRecentViewsStore: () => [],
}));

vi.mock("@/stores/useUIStore", () => ({
  useUIStore: () => [],
}));

import { mapProductToPDP } from "../ProductDetailPageModule";

describe("mapProductToPDP — variant attribute filtering", () => {
  it("ignores legacy Magento columns and non-option product specs inside variant attributes", () => {
    const product: any = {
      _id: "prod-nov88",
      name: "Test Nov88 All-Column Touring Jacket",
      slug: "test-nov88-all-column-touring-jacket",
      sku: "TEST-NOV88-PARENT",
      description: "<p>All-weather touring jacket</p>",
      basePrice: 6999,
      specialPrice: 5999,
      stockStatus: 1,
      configurableVariationLabels: "size=Size,color=Color",
      images: [{ url: "https://cdn.example.com/jacket.jpg", altText: "Jacket" }],
      variants: [
        {
          sku: "TEST-NOV88-YLW-M",
          price: 6999,
          specialPrice: 5999,
          stock: 7,
          status: "enabled",
          attributes: {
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
          },
        },
        {
          sku: "TEST-NOV88-BLU-L",
          price: 7299,
          stock: 4,
          status: "enabled",
          attributes: {
            color: "Blue",
            size: "L",
            product_websites: "base",
            msrp_display_actual_price_type: "Use config",
            small_image_label: "Blue L Jacket",
            brand: "Rynox Gear",
            material: "Cordura 600D",
            gender: "Male",
          },
        },
      ],
    };

    const pdp = mapProductToPDP(product, [], [], [], [], [], {});

    expect(pdp.sizeLabel).toBe("SIZE");
    expect(pdp.sizes).toEqual(["M", "L"]);
    expect(pdp.colors.map((c) => c.name)).toEqual(["Yellow", "Blue"]);
    expect(pdp.sizes).not.toContain("base");
    expect(pdp.sizes).not.toContain("Cordura 600D");
    expect(pdp.sizes).not.toContain("2 columns with right bar");
  });

  it("extracts EU Size for boots cleanly using configurableVariationLabels", () => {
    const product: any = {
      _id: "prod-boots",
      name: "Adv Riding Boots",
      slug: "adv-riding-boots",
      sku: "BOOT-PARENT",
      description: "<p>Boots</p>",
      basePrice: 12000,
      stockStatus: 1,
      configurableVariationLabels: "eu_size_for_boots=EU Size for boots,color=Color",
      images: [{ url: "https://cdn.example.com/boot.jpg", altText: "Boot" }],
      variants: [
        {
          sku: "BOOT-BLK-42",
          price: 12000,
          stock: 3,
          attributes: {
            color: "Black",
            eu_size_for_boots: "42",
            brand: "Forma",
            material: "Full Grain Leather",
          },
        },
      ],
    };

    const pdp = mapProductToPDP(product, [], [], [], [], [], {});

    expect(pdp.sizeLabel).toBe("EU SIZE FOR BOOTS");
    expect(pdp.sizes).toEqual(["42"]);
    expect(pdp.colors.map((c) => c.name)).toEqual(["Black"]);
  });
});
