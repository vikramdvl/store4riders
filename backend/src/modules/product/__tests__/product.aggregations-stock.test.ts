import { describe, it, expect, vi, beforeEach } from "vitest";
import { ProductService } from "../product.service";

const { mockFind, mockExec, mockLean, mockSelect } = vi.hoisted(() => {
  const mockExec = vi.fn();
  const mockLean = vi.fn(() => ({ exec: mockExec }));
  const mockSelect = vi.fn(() => ({ lean: mockLean }));
  const mockFind = vi.fn(() => ({ select: mockSelect }));
  return { mockFind, mockExec, mockLean, mockSelect };
});

vi.mock("../product.model", () => ({
  ProductModel: {
    find: mockFind,
  },
}));

vi.mock("../../category/category.model", () => ({
  CategoryModel: {
    findOne: vi.fn(() => ({
      lean: () => ({ exec: vi.fn().mockResolvedValue(null) }),
    })),
  },
}));

vi.mock("../../brand/brand.service", () => ({
  BrandService: {
    getAllBrands: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../../../core/cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
  clearProductCaches: vi.fn().mockResolvedValue(undefined),
}));

describe("ProductService.getAggregations — Out-of-stock variant color/size exclusion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("excludes out-of-stock variant colors even when present in colorImages or top-level attributes", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-1",
        name: "Raida TrailCraft Goggles",
        brand: "Raida Gears",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 2750,
        specialPrice: 2173,
        variants: [
          { attributes: { color: "Clear" }, stock: 4 },
          { attributes: { color: "Silver" }, stock: 2 },
          { attributes: { color: "Orange" }, stock: 0 },
        ],
        colorImages: {
          Clear: "https://example.com/clear.jpg",
          Silver: "https://example.com/silver.jpg",
          Orange: "https://example.com/orange.jpg",
        },
        attributes: {
          color: "Orange",
        },
      },
    ]);

    const result = await ProductService.getAggregations({}, "off-road-helmets");
    const colorNames = result.colors.map((c: any) => c.name);

    expect(colorNames).toContain("Clear");
    expect(colorNames).toContain("Silver");
    expect(colorNames).not.toContain("Orange");
  });

  it("keeps a color when at least one variant of that color is in stock", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-2",
        name: "Test Helmet",
        brand: "Axor",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 4999,
        variants: [
          { attributes: { color: "Orange", size: "M" }, stock: 0 },
          { attributes: { color: "Orange", size: "L" }, stock: 3 },
        ],
        colorImages: {
          Orange: "https://example.com/orange.jpg",
        },
      },
    ]);

    const result = await ProductService.getAggregations({}, "helmets");
    const colorNames = result.colors.map((c: any) => c.name);
    const sizeNames = result.sizes.map((s: any) => s.name);

    expect(colorNames).toContain("Orange");
    expect(sizeNames).toContain("L");
    expect(sizeNames).not.toContain("M");
  });

  it("preserves colorImages fallback when variants lack color attributes and stockStatus is 1", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-3",
        name: "Legacy Migrated Jacket",
        brand: "Rynox",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 7999,
        variants: [{ attributes: { size: "M" }, stock: 5 }],
        colorImages: {
          Black: "https://example.com/black.jpg",
          HiViz: "https://example.com/hiviz.jpg",
        },
      },
    ]);

    const result = await ProductService.getAggregations({}, "riding-jackets");
    const colorNames = result.colors.map((c: any) => c.name);

    expect(colorNames).toContain("Black");
    expect(colorNames).toContain("HiViz");
  });

  it("includes out-of-stock variant colors when allowBackorders is true", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-4",
        name: "Backorder Goggles",
        brand: "Raida Gears",
        stockStatus: 0,
        allowBackorders: true,
        basePrice: 2500,
        variants: [{ attributes: { color: "Orange" }, stock: 0 }],
        colorImages: {
          Orange: "https://example.com/orange.jpg",
        },
      },
    ]);

    const result = await ProductService.getAggregations({}, "off-road-helmets");
    const colorNames = result.colors.map((c: any) => c.name);

    expect(colorNames).toContain("Orange");
  });

  it("calculates priceStats and systematic priceCounts using in-stock variant prices and respects active minPrice/maxPrice", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-price-1",
        name: "Budget Black Helmet",
        brand: "Axor",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 8000,
        specialPrice: 5500, // On sale for ₹5,500 -> belongs in 3k-6k, NOT 6k-10k
        variants: [{ attributes: { color: "Black", size: "M" }, stock: 4, price: 8000, specialPrice: 5500 }],
      },
      {
        _id: "prod-price-2",
        name: "Premium Green Helmet",
        brand: "SMK",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 0,
        variants: [
          { attributes: { color: "Red", size: "L" }, stock: 0, price: 2500 }, // OOS cheap variant must NOT pull product under 3k
          { attributes: { color: "Green", size: "L" }, stock: 3, price: 11500 },
          { attributes: { color: "green", size: "XL" }, stock: 2, price: 11500 },
        ],
      },
    ]);

    const result = await ProductService.getAggregations({}, "helmets", {
      category: "helmets",
      minPrice: 3000,
      maxPrice: 6000,
    });

    // Price buckets computed across both helmets before applying active price filter
    expect(result.priceCounts).toEqual({
      "under-3k": 0,
      "3k-6k": 1,
      "6k-10k": 0,
      "above-10k": 1,
    });
    expect(result.priceStats).toEqual({ min: 5500, max: 11500 });

    // Active price filter (3k-6k) shrinks colors, sizes, and brands to only Budget Black Helmet
    expect(result.colors).toEqual([{ name: "Black", count: 1 }]);
    expect(result.sizes).toEqual([{ name: "M", count: 1 }]);
    expect(result.brands).toEqual([{ name: "Axor", count: 1 }]);

    // Without price filter, case-insensitive colors merge ("Green" + "green")
    const unfiltered = await ProductService.getAggregations({}, "helmets", { category: "helmets" });
    expect(unfiltered.colors.find((c: any) => c.name.toLowerCase() === "green")).toEqual({
      name: "Green",
      count: 1,
    });
  });

  it("excludes out-of-stock configurableVariations entries (qty=0)", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-cfg-1",
        name: "Legacy Glove",
        brand: "Rynox",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 3500,
        configurableVariations: "sku=GL-BLK-M,color=Black,size=M,qty=0|sku=GL-RED-L,color=Red,size=L,qty=5",
      },
    ]);

    const result = await ProductService.getAggregations({}, "riding-gloves");
    expect(result.colors.map((c: any) => c.name)).toEqual(["Red"]);
    expect(result.sizes.map((s: any) => s.name)).toEqual(["L"]);
  });

  it('splits Male"|"Unisex, deduplicates Male/male/Men, and accurately cross-filters gender=Men', async () => {
    mockExec.mockResolvedValue([
      {
        _id: "j-1",
        name: "Men Jacket 1",
        brand: "Rynox",
        gender: 'Male"|"Unisex',
        stockStatus: 1,
        basePrice: 6500,
        variants: [{ attributes: { size: "L", color: "Black" }, stock: 2 }],
      },
      {
        _id: "j-2",
        name: "Men Jacket 2",
        brand: "Viaterra",
        gender: "male",
        stockStatus: 1,
        basePrice: 7000,
        variants: [{ attributes: { size: "M", color: "Blue" }, stock: 3 }],
      },
      {
        _id: "j-3",
        name: "Men Jacket 3",
        brand: "Axor",
        attributes: { gender: "Men" },
        stockStatus: 1,
        basePrice: 5500,
        variants: [{ attributes: { size: "XL", color: "Grey" }, stock: 1 }],
      },
      {
        _id: "j-4",
        name: "Women Jacket 1",
        brand: "DSG",
        gender: "Female",
        stockStatus: 1,
        basePrice: 6000,
        variants: [{ attributes: { size: "S", color: "Red" }, stock: 4 }],
      },
    ]);

    const allAggs = await ProductService.getAggregations({}, "riding-jackets", {
      category: "riding-jackets",
    });
    expect(allAggs.dynamicAttributes.gender).toEqual([
      { name: "Men", count: 3 },
      { name: "Unisex", count: 1 },
      { name: "Women", count: 1 },
    ]);

    const menFilteredAggs = await ProductService.getAggregations({}, "riding-jackets", {
      category: "riding-jackets",
      gender: ["Men"],
    });
    expect(menFilteredAggs.brands.map((b: any) => b.name).sort()).toEqual(["Axor", "Rynox", "Viaterra"]);
    expect(menFilteredAggs.brands.map((b: any) => b.name)).not.toContain("DSG");
    expect(menFilteredAggs.colors.map((c: any) => c.name)).not.toContain("Red");
  });

  it("filters out pure numeric Magento option IDs like 5588 from colors while keeping numeric boot sizes like 42", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "p-num-1",
        name: "SHAD Left Side Case Terra 36 Silver",
        brand: "SHAD",
        stockStatus: 1,
        basePrice: 32999,
        attributes: { color: "5588", size: "42" },
        colorImages: { "5588": "https://cdn.example.com/5588.jpg" },
        variants: [],
      },
      {
        _id: "p-num-2",
        name: "TCX Touring Boots",
        brand: "TCX",
        stockStatus: 1,
        basePrice: 18999,
        configurableVariations: "sku=TCX-42,size=42,color=5588,stock=3|sku=TCX-43,size=43,color=Black,stock=2",
        variants: [
          { stock: 3, attributes: { color: "5588", size: "42" } },
          { stock: 2, attributes: { color: "Black", size: "43" } },
          { stock: 1, attributes: { color: "Hi-Viz 360", size: "44" } },
        ],
      },
    ]);

    const aggs = await ProductService.getAggregations({}, "touring-gear", {});
    const colorNames = aggs.colors.map((c: any) => c.name);
    const sizeNames = aggs.sizes.map((s: any) => s.name);

    expect(colorNames).not.toContain("5588");
    expect(colorNames).toContain("Black");
    expect(colorNames).toContain("Hi-Viz 360");
    expect(sizeNames).toContain("42");
    expect(sizeNames).toContain("43");
    expect(sizeNames).toContain("44");
  });

  it("does not count stray colorImages keys when product has structured color variants and allowBackorders is false", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-stray-ci-1",
        name: "SMK Titan Carbon Fiber Nero Gloss Helmet",
        brand: "SMK Helmets",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 15000,
        variants: [
          { attributes: { color: "Black/Blue", size: "L" }, stock: 3 },
        ],
        colorImages: {
          "Black/Blue": "https://example.com/black-blue.jpg",
          "Black/Red": "https://example.com/black-red.jpg",
        },
      },
    ]);

    const aggs = await ProductService.getAggregations({}, "full-face-helmets", {});
    expect(aggs.colors).toEqual([{ name: "Black/Blue", count: 1 }]);
  });

  it("does not count a color under an active size filter when that color is only in stock in a different size", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-size-color-1",
        name: "Multi-Variant Helmet",
        brand: "SMK Helmets",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 12000,
        variants: [
          { attributes: { color: "Black/Red", size: "S" }, stock: 2 },
          { attributes: { color: "Black/Grey", size: "L" }, stock: 3 },
        ],
        colorImages: {
          "Black/Red": "https://example.com/black-red.jpg",
          "Black/Grey": "https://example.com/black-grey.jpg",
        },
      },
    ]);

    const aggs = await ProductService.getAggregations({}, "full-face-helmets", {
      size: ["S"],
    });

    // Only Black/Red is available in size S; Black/Grey is only in size L and must NOT appear as (1)
    expect(aggs.colors).toEqual([{ name: "Black/Red", count: 1 }]);
  });

  it("enforces same-variant (color + size) match for brands, priceCounts, and gender when both color and size are active, and reads top-level attributes fallback", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-mismatch-pair",
        name: "Mismatched Color-Size Jacket",
        brand: "Rynox",
        gender: "Men",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 12000,
        variants: [
          { attributes: { color: "Black/Red", size: "S" }, stock: 2 },
          { attributes: { color: "Black/Orange", size: "L" }, stock: 2 },
        ],
      },
      {
        _id: "prod-simple-attr",
        name: "Simple Attribute Jacket",
        brand: "Viaterra",
        gender: "Men",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 14000,
        attributes: { size: "44", color: "Black/Orange" },
        variants: [],
      },
    ]);

    const mismatchAggs = await ProductService.getAggregations({}, "riding-jackets", {
      size: ["S"],
      colour: ["Black/Orange"],
    });
    // prod-mismatch-pair has S only in Black/Red and Black/Orange only in L -> must NOT count
    expect(mismatchAggs.brands).toEqual([]);
    expect(mismatchAggs.priceCounts["above-10k"]).toBe(0);

    const simpleAttrAggs = await ProductService.getAggregations({}, "riding-jackets", {
      size: ["44"],
      gender: ["Men"],
    });
    expect(simpleAttrAggs.brands).toEqual([{ name: "Viaterra", count: 1 }]);
    expect(simpleAttrAggs.priceCounts["above-10k"]).toBe(1);
  });

  it("includes products with in-stock variants (even legacy disabled status) and excludes all-zero stock products from aggregations", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-legacy-variant-instock",
        name: "Legacy Variant Helmet",
        brand: "Axor",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 4999,
        variants: [
          { sku: "AX-BLK-M", stock: 5, status: "disabled", attributes: { size: "M" } },
          { sku: "AX-BLK-L", stock: 0, status: "disabled", attributes: { size: "L" } },
        ],
      },
      {
        _id: "prod-all-zero-vars",
        name: "Zero Stock Chain Clean",
        brand: "Rolon",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 184,
        variants: [
          { sku: "L013-200ML", stock: 0, status: "enabled", attributes: { size: "200 ml" } },
        ],
      },
      {
        _id: "prod-legacy-oos",
        name: "Legacy Zero Qty Chain Clean",
        brand: "Rolon",
        stockStatus: 1,
        allowBackorders: false,
        basePrice: 184,
        configurableVariations: "sku=L013-200,size=200 ml,qty=0|sku=L013-500,size=500 ml,qty=0",
      },
    ]);

    const aggs = await ProductService.getAggregations({}, "motorcycle-helmets", {});
    expect(aggs.brands).toEqual([{ name: "Axor", count: 1 }]);
    expect(aggs.sizes).toEqual([{ name: "M", count: 1 }]);
    expect(aggs.priceCounts["3k-6k"]).toBe(1);
    expect(aggs.priceCounts["under-3k"]).toBe(0);
  });

  it("detects legacy configurableVariations parents whose child products are all out of stock", async () => {
    mockExec
      .mockResolvedValueOnce([
        {
          _id: "legacy-parent-oos",
          sku: "L013CHCLEAN",
          configurableVariations: "sku=L013-200ML,weight_in_ml=200 ml|sku=L013-500ML,weight_in_ml=500 ml",
        },
        {
          _id: "legacy-parent-instock",
          sku: "L014CHCLEAN",
          configurableVariations: "sku=L014-200ML,weight_in_ml=200 ml",
        },
      ])
      .mockResolvedValueOnce([
        { sku: "L013-200ML", stockStatus: 0, qty: 0, status: "draft" },
        { sku: "L013-500ML", stockStatus: 1, qty: 0, status: "draft" },
        { sku: "L014-200ML", stockStatus: 1, qty: 6, status: "draft" },
      ]);

    const oosIds = await ProductService.getOutOfStockLegacyConfigurableIds(true);
    expect(oosIds).toEqual(["legacy-parent-oos"]);
  });

  it("retains colorImages and attributes when at least one variant has stock even if parent stockStatus is 0", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "prod-parent-zero-variant-instock",
        name: "Axor Agera Rush Full Face Helmet",
        brand: "Axor",
        stockStatus: 0,
        allowBackorders: false,
        basePrice: 9251,
        colorImages: {
          "White/Red": "https://cdn.example.com/agera-wr.jpg",
        },
        variants: [
          { sku: "AARFFH-S-WR", stock: 0, status: "disabled", attributes: { color: "White/Red", size: "S" } },
          { sku: "AARFFH-M-WR", stock: 50, status: "disabled", attributes: { color: "White/Red", size: "M" } },
        ],
      },
    ]);

    const aggs = await ProductService.getAggregations({}, "motorcycle-helmets", {});
    expect(aggs.brands).toEqual([{ name: "Axor", count: 1 }]);
    expect(aggs.colors.map((c: any) => c.name)).toEqual(["White/Red"]);
    expect(aggs.sizes.map((s: any) => s.name)).toEqual(["M"]);
  });

  it("includes hiddenCategorySlugs $nin condition in facet aggregation queries", async () => {
    mockExec.mockResolvedValue([]);

    await ProductService.getAggregations({}, "touring-gear", { category: "touring-gear" });

    const queryArg = mockFind.mock.calls[0][0] as { $and: any[] };
    const hiddenCond = queryArg.$and.find((c: any) => c.hiddenCategorySlugs?.$nin);
    expect(hiddenCond).toBeDefined();
    expect(hiddenCond.hiddenCategorySlugs.$nin).toContain("touring-gear");
    expect(hiddenCond.hiddenCategorySlugs.$nin).toContain("motorcycle-touring-gear");
  });

  it("excludes category facet counts when product lacks matching categorySlugs, is hidden via hiddenCategorySlugs, or fails category exclusion rules", async () => {
    mockExec.mockResolvedValue([
      {
        _id: "blu-1",
        name: "BluArmor C30 Intercom",
        brand: "BluArmor",
        stockStatus: 1,
        qty: 5,
        basePrice: 10999,
        categorySlugs: ["gadgets", "communicators", "bluetooth-intercoms"],
        hiddenCategorySlugs: [],
        magentoCategories: "Default Category/Gadgets/Communicators,Default Category/Motorcycle Touring Gear",
      },
      {
        _id: "blu-2",
        name: "BluArmor C50 Pro Intercom",
        brand: "BluArmor",
        stockStatus: 1,
        qty: 3,
        basePrice: 24999,
        categorySlugs: ["gadgets", "communicators", "touring-gear"],
        hiddenCategorySlugs: ["touring-gear"],
        magentoCategories: "Default Category/Gadgets/Communicators,Default Category/Motorcycle Touring Gear",
      },
      {
        _id: "blu-3",
        name: "BluArmor HS1 Bluetooth Headset",
        brand: "BluArmor",
        stockStatus: 1,
        qty: 4,
        basePrice: 3999,
        categorySlugs: ["gadgets", "communicators", "bike-accessories"],
        hiddenCategorySlugs: [],
        magentoCategories: "Default Category/Gadgets/Communicators,Default Category/Bike Accessories",
      },
    ]);

    const aggs = await ProductService.getAggregations({}, undefined, { brand: ["bluarmor"] });
    const categoryNames = aggs.categories.map((c: any) => c.name);

    expect(categoryNames).toContain("Default Category > Gadgets > Communicators");
    expect(aggs.categories.find((c: any) => c.name === "Default Category > Gadgets > Communicators")?.count).toBe(3);
    expect(categoryNames).not.toContain("Default Category > Motorcycle Touring Gear");
    expect(categoryNames).not.toContain("Default Category > Bike Accessories");
  });
});
