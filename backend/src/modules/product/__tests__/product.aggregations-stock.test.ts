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
});
