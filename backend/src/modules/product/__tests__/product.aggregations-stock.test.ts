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
});
