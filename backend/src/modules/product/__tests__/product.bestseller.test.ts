import { describe, it, expect, vi, beforeEach } from "vitest";
import { ProductService } from "../product.service";
import { SettingService } from "../../settings/setting.service";

const mockGetSettings = vi.fn();
const mockUpdateSettings = vi.fn();
const mockGetAllBrands = vi.fn();
const mockOrderAggregate = vi.fn();
const mockProductFind = vi.fn();
const mockProductFindAll = vi.fn();
const mockProductCount = vi.fn();
const mockClearProductCaches = vi.fn();
const mockGetCache = vi.fn();
const mockSetCache = vi.fn();

vi.mock("../../settings/setting.repository", () => ({
  SettingRepository: {
    getSettings: () => mockGetSettings(),
    updateSettings: (data: any) => mockUpdateSettings(data),
  },
}));

vi.mock("../../brand/brand.service", () => ({
  BrandService: {
    getAllBrands: (includeInactive?: boolean) => mockGetAllBrands(includeInactive),
  },
}));

vi.mock("../../order/order.model", () => ({
  OrderModel: {
    aggregate: (pipeline: any) => mockOrderAggregate(pipeline),
  },
}));

vi.mock("../product.model", () => ({
  ProductModel: {
    find: (query: any) => mockProductFind(query),
  },
}));

vi.mock("../product.repository", () => ({
  ProductRepository: {
    findAll: (...args: any[]) => mockProductFindAll(...args),
    count: (...args: any[]) => mockProductCount(...args),
  },
}));

vi.mock("../../../core/cache/redis", () => ({
  getCache: (k: string) => mockGetCache(k),
  setCache: (k: string, v: any, ttl?: number) => mockSetCache(k, v, ttl),
  clearProductCaches: (preserve?: boolean) => mockClearProductCaches(preserve),
}));

describe("Regression: Auto-Bestsellers, Bestselling Filter & Brand Casing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCache.mockResolvedValue(null);
    mockSetCache.mockResolvedValue(undefined);
    mockUpdateSettings.mockResolvedValue({});
  });

  it("returns empty set when autoBestsellerEnabled is false", async () => {
    mockGetSettings.mockResolvedValue({ autoBestsellerEnabled: false });
    const ids = await ProductService.getAutoBestsellerProductIds();
    expect(ids.size).toBe(0);
    expect(mockOrderAggregate).not.toHaveBeenCalled();
  });

  it("queries strictly delivered orders, enforces minOrders, and picks Top N per category", async () => {
    mockGetSettings.mockResolvedValue({
      autoBestsellerEnabled: true,
      autoBestsellerMinOrders: 10,
      autoBestsellerTopN: 2,
    });

    mockOrderAggregate.mockResolvedValue([
      { _id: "p1", deliveredQty: 25 },
      { _id: "p2", deliveredQty: 18 },
      { _id: "p3", deliveredQty: 12 }, // 3rd in helmets -> excluded by topN=2
      { _id: "p4", deliveredQty: 15 }, // 1st in jackets -> included
    ]);

    mockProductFind.mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockReturnValue({
          exec: vi.fn().mockResolvedValue([
            { _id: "p1", categorySlug: "helmets" },
            { _id: "p2", categorySlug: "helmets" },
            { _id: "p3", categorySlug: "helmets" },
            { _id: "p4", categorySlug: "jackets" },
          ]),
        }),
      }),
    });

    const ids = await ProductService.getAutoBestsellerProductIds();

    // Verify aggregation strictly filters by status: "delivered"
    const pipeline = mockOrderAggregate.mock.calls[0][0];
    expect(pipeline[0]).toEqual({ $match: { status: "delivered" } });
    expect(pipeline[3]).toEqual({ $match: { deliveredQty: { $gte: 10 } } });

    expect(ids.has("p1")).toBe(true);
    expect(ids.has("p2")).toBe(true);
    expect(ids.has("p3")).toBe(false);
    expect(ids.has("p4")).toBe(true);
  });

  it("filters strictly to bestsellers when sort=bestselling (isBestSeller: -1)", async () => {
    mockGetSettings.mockResolvedValue({
      autoBestsellerEnabled: true,
      autoBestsellerMinOrders: 5,
      autoBestsellerTopN: 3,
    });
    mockGetCache.mockImplementation(async (key: string) =>
      key.startsWith("auto_bestseller_ids_") ? ["auto_prod_1"] : null
    );
    mockProductFindAll.mockResolvedValue([
      { _id: "manual_1", name: "Manual Bestseller", isBestSeller: true },
      { _id: "auto_prod_1", name: "Auto Bestseller", isBestSeller: false },
    ]);
    mockProductCount.mockResolvedValue(2);

    const res = await ProductService.getProducts(
      { status: "published" },
      1,
      20,
      { isBestSeller: -1, salesCount: -1, _id: -1 },
      { bypassCache: true }
    );

    const passedFilter = mockProductFindAll.mock.calls[0][0];
    expect(passedFilter.$and).toEqual([
      { $or: [{ isBestSeller: true }, { _id: { $in: ["auto_prod_1"] } }] },
    ]);
    expect(res.items.every((item: any) => item.isBestSeller === true)).toBe(true);
  });

  it("clears product caches immediately when bestseller settings are saved", async () => {
    await SettingService.updateSettings({
      autoBestsellerEnabled: true,
      autoBestsellerMinOrders: 5,
      autoBestsellerTopN: 3,
    });
    expect(mockClearProductCaches).toHaveBeenCalledWith(false);
  });

  it("preserves canonical Brand casing in getAggregations", async () => {
    mockGetAllBrands.mockResolvedValue([
      { _id: "b1", name: "SMK Helmets", slug: "smk-helmets" },
      { _id: "b2", name: "TVS Racing Performance Gear", slug: "tvs-racing-performance-gear" },
    ]);

    mockProductFind.mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockReturnValue({
          exec: vi.fn().mockResolvedValue([
            { name: "SMK Stellar", brand: "smk helmets", brandSlug: "smk-helmets", stockStatus: 1, qty: 5 },
            { name: "TVS Gloves", brand: "tvs racing performance gear", stockStatus: 1, qty: 3 },
          ]),
        }),
      }),
    });

    const aggs = await ProductService.getAggregations({}, undefined, {});
    const brandNames = aggs.brands.map((b: any) => b.name);
    expect(brandNames).toContain("SMK Helmets");
    expect(brandNames).toContain("TVS Racing Performance Gear");
    expect(brandNames).not.toContain("smk helmets");
  });
});
