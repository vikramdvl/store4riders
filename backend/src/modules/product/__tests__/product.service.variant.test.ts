import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  memCache,
  productStore,
  mockProductFind,
  mockProductFindOne,
  mockCategoryFind,
  mockCategoryFindOne,
  mockBrandFindOne,
  mockIndexProduct,
  mockRemoveProductFromIndex,
} = vi.hoisted(() => {
  const memCache = new Map<string, any>();
  const productStore: any[] = [];

  const matchesQuery = (doc: any, query: any): boolean => {
    if (!query || typeof query !== "object") return true;
    return Object.entries(query).every(([key, cond]) => {
      if (key === "$or" && Array.isArray(cond)) {
        return cond.some((sub) => matchesQuery(doc, sub));
      }
      if (key === "$and" && Array.isArray(cond)) {
        return cond.every((sub) => matchesQuery(doc, sub));
      }
      if (key === "variants.sku") {
        const skus = (doc.variants || []).map((v: any) => String(v.sku || ""));
        if (cond && typeof cond === "object" && Array.isArray((cond as any).$in)) {
          return skus.some((s: string) =>
            (cond as any).$in.some((c: any) => (c instanceof RegExp ? c.test(s) : c === s))
          );
        }
        return cond instanceof RegExp ? skus.some((s: string) => cond.test(s)) : skus.includes(String(cond));
      }
      if (key === "variants.stock" && cond && typeof cond === "object" && "$gt" in cond) {
        return (doc.variants || []).some((v: any) => Number(v.stock || 0) > Number((cond as any).$gt));
      }
      if (key === "variants.0" && cond && typeof cond === "object" && "$exists" in cond) {
        return Boolean(doc.variants && doc.variants.length > 0) === Boolean((cond as any).$exists);
      }
      const val = doc[key];
      if (cond instanceof RegExp) return cond.test(String(val || ""));
      if (cond && typeof cond === "object" && !Array.isArray(cond)) {
        if ("$in" in cond) {
          return (cond as any).$in.some((c: any) => (c instanceof RegExp ? c.test(String(val || "")) : c === val));
        }
        if ("$nin" in cond) {
          return !(cond as any).$nin.includes(val);
        }
        if ("$ne" in cond) {
          return String(val) !== String((cond as any).$ne);
        }
        if ("$gt" in cond) {
          return Number(val || 0) > Number((cond as any).$gt);
        }
      }
      return String(val) === String(cond);
    });
  };

  const makeChain = (rowsFn: () => any) => {
    const chain: any = {
      select: vi.fn(() => chain),
      sort: vi.fn(() => chain),
      lean: vi.fn(() => chain),
      exec: vi.fn(async () => structuredClone(rowsFn())),
    };
    return chain;
  };

  const mockProductFind = vi.fn((query: any = {}) =>
    makeChain(() => productStore.filter((doc) => matchesQuery(doc, query)))
  );
  const mockProductFindOne = vi.fn((query: any = {}) =>
    makeChain(() => productStore.find((doc) => matchesQuery(doc, query)) || null)
  );
  const mockCategoryFind = vi.fn(() => makeChain(() => []));
  const mockCategoryFindOne = vi.fn(() => makeChain(() => null));
  const mockBrandFindOne = vi.fn(() => makeChain(() => null));
  const mockIndexProduct = vi.fn().mockResolvedValue(undefined);
  const mockRemoveProductFromIndex = vi.fn().mockResolvedValue(undefined);

  return {
    memCache,
    productStore,
    mockProductFind,
    mockProductFindOne,
    mockCategoryFind,
    mockCategoryFindOne,
    mockBrandFindOne,
    mockIndexProduct,
    mockRemoveProductFromIndex,
  };
});

vi.mock("../../../core/cache/redis", () => ({
  getCache: vi.fn(async (key: string) => (memCache.has(key) ? structuredClone(memCache.get(key)) : null)),
  setCache: vi.fn(async (key: string, val: any) => {
    memCache.set(key, structuredClone(val));
  }),
  deleteCache: vi.fn(async (key: string) => {
    memCache.delete(key);
  }),
  clearProductCaches: vi.fn(async (preserveDetails: boolean = false) => {
    for (const k of Array.from(memCache.keys())) {
      if (k.startsWith("products_") || k.startsWith("aggs_") || (!preserveDetails && k.startsWith("product_"))) {
        memCache.delete(k);
      }
    }
  }),
}));

vi.mock("../../../core/search/meilisearch", () => ({
  indexProduct: mockIndexProduct,
  removeProductFromIndex: mockRemoveProductFromIndex,
}));

vi.mock("../../category/category.model", () => ({
  CategoryModel: {
    find: mockCategoryFind,
    findOne: mockCategoryFindOne,
  },
}));

vi.mock("../../category/category.repository", () => ({
  CategoryRepository: {
    findById: vi.fn().mockResolvedValue(null),
    findBySlug: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock("../../brand/brand.service", () => ({
  BrandService: {
    getAllBrands: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../../brand/brand.model", () => ({
  BrandModel: {
    findById: vi.fn(() => ({ lean: () => ({ exec: vi.fn().mockResolvedValue(null) }) })),
    findOne: mockBrandFindOne,
  },
}));

vi.mock("../product.model", () => ({
  ProductModel: {
    find: mockProductFind,
    findOne: mockProductFindOne,
  },
}));

import { ProductService } from "../product.service";
import { ProductRepository } from "../product.repository";

describe("ProductService Variant SpecialPrice, Cache & Relations (Isolated)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memCache.clear();
    productStore.length = 0;

    productStore.push(
      {
        _id: "6af1816d8ce2a255f3ce7101",
        name: "Test Helmet",
        slug: "test-helmet",
        sku: "TEST-HELMET-FIXTURE",
        description: "Test Helmet Description",
        basePrice: 2499,
        specialPrice: 1999,
        productType: "configurable",
        status: "published",
        visibility: "Catalog, Search",
        qty: 10,
        stockStatus: 1,
        variants: [
          {
            id: "var-helmet-1",
            sku: "TEST-HELMET-M",
            price: 2499,
            specialPrice: 1899,
            stock: 10,
            attributes: { size: "M", color: "Gloss Black" },
          },
        ],
      },
      {
        _id: "6af1816d8ce2a255f3ce7102",
        name: "Jacket Fixture",
        slug: "fixture-jacket",
        sku: "FIXTURE-JACKET",
        basePrice: 9000,
        specialPrice: 8000,
        productType: "configurable",
        status: "published",
        visibility: "Catalog, Search",
        qty: 5,
        stockStatus: 1,
        variants: [
          {
            id: "v-jkt-1",
            sku: "FIXTURE-JACKET-S-Black",
            price: 9000,
            specialPrice: 8000,
            stock: 5,
            attributes: { size: "S", color: "Black" },
          },
        ],
      },
      {
        _id: "6af1816d8ce2a255f3ce7103",
        name: "Gloves Fixture",
        slug: "fixture-gloves",
        sku: "FIXTURE-GLOVES",
        basePrice: 1646,
        productType: "configurable",
        status: "published",
        visibility: "Catalog, Search",
        qty: 5,
        stockStatus: 1,
        variants: [
          {
            id: "v-glv-1",
            sku: "FIXTURE-GLOVES-XL-Green",
            price: 1646,
            stock: 5,
            attributes: { size: "XL", color: "Green" },
          },
        ],
      },
      {
        _id: "6af1816d8ce2a255f3ce7104",
        name: "Upload Fixture Product",
        slug: "fixture-upload-prod",
        sku: "FIXTURE-UPLOAD-763",
        basePrice: 1000,
        productType: "simple",
        status: "published",
        visibility: "Catalog, Search",
        qty: 10,
        stockStatus: 1,
        variants: [],
      },
      {
        _id: "6af1816d8ce2a255f3ce7105",
        name: "Standalone Child Variant",
        slug: "fixture-standalone-child",
        sku: "FIXTURE-STANDALONE-CHILD",
        basePrice: 1000,
        productType: "simple",
        status: "published",
        visibility: "Catalog, Search",
        qty: 10,
        stockStatus: 1,
        variants: [],
      }
    );

    vi.spyOn(ProductRepository, "findBySlug").mockImplementation(async (slug: string) => {
      const doc = productStore.find((p) => p.slug === slug);
      return doc ? structuredClone(doc) : null;
    });

    vi.spyOn(ProductRepository, "findById").mockImplementation(async (id: string) => {
      const doc = productStore.find((p) => p._id === id || p.sku === id || p.slug === id);
      return doc ? structuredClone(doc) : null;
    });

    vi.spyOn(ProductRepository, "create").mockImplementation(async (data: any) => {
      const created = {
        ...structuredClone(data),
        _id: `6af1816d8ce2a255f3ce${String(productStore.length + 100)}`,
      };
      productStore.push(created);
      return structuredClone(created);
    });

    vi.spyOn(ProductRepository, "update").mockImplementation(async (id: string, data: any) => {
      const idx = productStore.findIndex((p) => p._id === id);
      if (idx === -1) return null;
      productStore[idx] = { ...productStore[idx], ...structuredClone(data) };
      return structuredClone(productStore[idx]);
    });

    vi.spyOn(ProductRepository, "delete").mockImplementation(async (id: string) => {
      const idx = productStore.findIndex((p) => p._id === id);
      if (idx !== -1) productStore.splice(idx, 1);
    });
  });

  it("fetches configurable product by slug with variant specialPrice intact", async () => {
    const product = await ProductService.getProductBySlug("test-helmet");

    expect(product).toBeDefined();
    expect(product.variants).toHaveLength(1);
    expect(product.variants![0].specialPrice).toBe(1899);
    expect(product.variants![0].attributes).toEqual({ size: "M", color: "Gloss Black" });
  });

  it("resolves both child variant SKUs (via parent) and standalone SKUs in findBySkus without dropping items", async () => {
    const skus = [
      "FIXTURE-STANDALONE-CHILD",
      "FIXTURE-JACKET-S-Black",
      "FIXTURE-UPLOAD-763",
      "FIXTURE-GLOVES-XL-Green",
    ];
    const resolved = await ProductRepository.findBySkus(skus);

    expect(resolved).toHaveLength(4);
    const resolvedSkus = resolved.map((p) => p.sku);
    expect(resolvedSkus).toContain("FIXTURE-JACKET");
    expect(resolvedSkus).toContain("FIXTURE-GLOVES");
    expect(resolvedSkus).toContain("FIXTURE-UPLOAD-763");
    expect(resolvedSkus).toContain("FIXTURE-STANDALONE-CHILD");
  });

  it("creates product with variant specialPrice, updates it, invalidates slug cache, and resolves kit/upsell recommendations", async () => {
    const testSku = "TEST-UNIT-VAR-1";
    const testSlug = "test-unit-var-1";

    const created = await ProductService.createProduct({
      name: "Test Unit Product",
      sku: testSku,
      slug: testSlug,
      description: "Test Unit Product Description",
      basePrice: 5000,
      specialPrice: 4500,
      productType: "configurable",
      status: "published",
      visibility: "Catalog, Search",
      countryOfManufacture: "India",
      variants: [
        {
          id: "var-unit-1",
          sku: `${testSku}-M`,
          price: 5000,
          specialPrice: 4200,
          stock: 15,
          attributes: { size: "M", color: "Matte Black" },
        },
        {
          id: "var-unit-2",
          sku: `${testSku}-L`,
          price: 5000,
          specialPrice: 4100,
          stock: 20,
          attributes: { size: "L", color: "Matte Black" },
        },
      ],
      relatedSkus: ["FIXTURE-GLOVES-XL-Green"],
      upsellSkus: ["FIXTURE-STANDALONE-CHILD"],
    } as any);

    expect(created.variants![0].specialPrice).toBe(4200);
    expect(created.variants![1].specialPrice).toBe(4100);

    const fetched1 = await ProductService.getProductBySlug(testSlug);
    expect(fetched1.variants![0].specialPrice).toBe(4200);

    const updated = await ProductService.updateProduct(String((created as any)._id), {
      variants: [
        {
          id: "var-unit-1",
          sku: `${testSku}-M`,
          price: 5000,
          specialPrice: 3899,
          stock: 15,
          attributes: { size: "M", color: "Matte Black" },
        },
        {
          id: "var-unit-2",
          sku: `${testSku}-L`,
          price: 5000,
          specialPrice: 3799,
          stock: 20,
          attributes: { size: "L", color: "Matte Black" },
        },
      ],
    });

    expect(updated.variants![0].specialPrice).toBe(3899);

    const fetched2 = await ProductService.getProductBySlug(testSlug);
    expect(fetched2.variants![0].specialPrice).toBe(3899);
    expect(fetched2.variants![1].specialPrice).toBe(3799);

    const kit = await ProductService.getKitRecommendations(testSlug);
    expect(kit).toHaveLength(1);
    expect(kit[0].sku).toBe("FIXTURE-GLOVES");

    const upsells = await ProductService.getUpsellRecommendations(testSlug);
    expect(upsells).toHaveLength(1);
    expect(upsells[0].sku).toBe("FIXTURE-STANDALONE-CHILD");

    await ProductService.deleteProduct(String((created as any)._id));
    expect(productStore.some((p) => p.slug === testSlug)).toBe(false);
  });

  it("masks expired specialPrice on storefront getProductBySlug while preserving raw values for admin", async () => {
    const expiredSlug = "expired-2023-jacket";
    const created = await ProductService.createProduct({
      name: "Expired 2023 Jacket",
      sku: "EXP-2023-JKT",
      slug: expiredSlug,
      description: "Test jacket",
      basePrice: 7750,
      specialPrice: 6122.5,
      specialPriceFromDate: "2023-06-19T00:00:00.000Z" as any,
      specialPriceToDate: "2023-06-21T00:00:00.000Z" as any,
      productType: "configurable",
      status: "published",
      variants: [
        {
          id: "exp-var-m",
          sku: "EXP-2023-JKT-M",
          price: 7750,
          specialPrice: 6122.5,
          stock: 4,
          attributes: { size: "M", color: "Black" },
        },
      ],
    });

    const storefrontView = await ProductService.getProductBySlug(expiredSlug);
    expect(storefrontView.specialPrice).toBeUndefined();
    expect(storefrontView.variants![0].specialPrice).toBeUndefined();

    const adminView = await ProductService.getProductBySlug(expiredSlug, { isAdmin: true });
    expect(adminView.specialPrice).toBe(6122.5);
    expect(adminView.variants![0].specialPrice).toBe(6122.5);

    await ProductService.deleteProduct(String((created as any)._id));
  });

  it("clears unchanged stale undated variant specialPrices and strips configurableVariations tokens when clearing an expired parent window", async () => {
    const product = await ProductService.createProduct({
      name: "Trap Jacket",
      sku: "TRAP-JKT",
      slug: "trap-jacket",
      description: "Test trap jacket",
      basePrice: 6450,
      specialPrice: 4700.5,
      specialPriceFromDate: "2023-06-19T00:00:00.000Z" as any,
      specialPriceToDate: "2023-06-21T00:00:00.000Z" as any,
      productType: "configurable",
      status: "published",
      configurableVariations:
        "sku=TRAP-JKT-M,price=6250,special_price=4700.5,qty=5,size=M|sku=TRAP-JKT-L,price=6250,special_price=4700.5,qty=5,size=L",
      variants: [
        {
          id: "trap-m",
          sku: "TRAP-JKT-M",
          price: 6250,
          specialPrice: 4700.5,
          stock: 5,
          attributes: { size: "M" },
        },
        {
          id: "trap-l",
          sku: "TRAP-JKT-L",
          price: 6250,
          specialPrice: 4700.5,
          stock: 5,
          attributes: { size: "L" },
        },
      ],
    });

    // Admin clears parent specialPrice + dates while forgetting to clear variant M, and clears variant L
    const updated = await ProductService.updateProduct(String((product as any)._id), {
      specialPrice: null as any,
      specialPriceFromDate: null as any,
      specialPriceToDate: null as any,
      variants: [
        {
          id: "trap-m",
          sku: "TRAP-JKT-M",
          price: 6250,
          specialPrice: 4700.5,
          stock: 5,
          attributes: { size: "M" },
        },
        {
          id: "trap-l",
          sku: "TRAP-JKT-L",
          price: 6250,
          specialPrice: null as any,
          stock: 5,
          attributes: { size: "L" },
        },
      ],
    });

    // Both stale variants are cleared cleanly with NO hidden variant end date stamped
    expect(updated.variants![0].specialPrice).toBeNull();
    expect(updated.variants![0].specialPriceToDate).toBeUndefined();
    expect(updated.variants![1].specialPrice).toBeNull();
    expect(updated.configurableVariations).not.toContain("special_price=");

    const storefrontAfter = await ProductService.getProductBySlug("trap-jacket");
    expect(storefrontAfter.variants![0].specialPrice).toBeUndefined();
    expect(storefrontAfter.variants![1].specialPrice).toBeUndefined();

    // Future sale works cleanly on the parent date window (variant inherits from parent)
    const futureSale = await ProductService.updateProduct(String((product as any)._id), {
      specialPrice: 5499,
      specialPriceFromDate: "2026-12-20T00:00:00.000Z" as any,
      specialPriceToDate: "2027-01-31T00:00:00.000Z" as any,
      variants: [
        {
          id: "trap-m",
          sku: "TRAP-JKT-M",
          price: 6250,
          specialPrice: 5499,
          stock: 5,
          attributes: { size: "M" },
        },
        {
          id: "trap-l",
          sku: "TRAP-JKT-L",
          price: 6250,
          specialPrice: null as any,
          stock: 5,
          attributes: { size: "L" },
        },
      ],
    });
    expect(futureSale.variants![0].specialPriceToDate).toBeUndefined();

    const storefrontFuture = await ProductService.getProductBySlug("trap-jacket");
    expect(storefrontFuture.variants![0].specialPrice).toBe(5499);

    await ProductService.deleteProduct(String((product as any)._id));
  });

  it("clears stale undated variant specialPrices during partial API updates omitting variants", async () => {
    const product = await ProductService.createProduct({
      name: "Partial Update Jacket",
      sku: "PARTIAL-JKT",
      slug: "partial-update-jacket",
      description: "Test partial update",
      basePrice: 6450,
      specialPrice: 4700.5,
      specialPriceFromDate: "2023-06-19T00:00:00.000Z" as any,
      specialPriceToDate: "2023-06-21T00:00:00.000Z" as any,
      productType: "configurable",
      status: "published",
      configurableVariations: "sku=PARTIAL-JKT-M,price=6250,special_price=4700.5,qty=5,size=M",
      variants: [
        {
          id: "part-m",
          sku: "PARTIAL-JKT-M",
          price: 6250,
          specialPrice: 4700.5,
          stock: 5,
          attributes: { size: "M" },
        },
      ],
    });

    const updated = await ProductService.updateProduct(String((product as any)._id), {
      specialPrice: null as any,
      specialPriceFromDate: null as any,
      specialPriceToDate: null as any,
    });

    expect(updated.variants![0].specialPrice).toBeNull();
    expect(updated.variants![0].specialPriceToDate).toBeUndefined();
    expect(updated.configurableVariations).not.toContain("special_price=");
    const storefrontView = await ProductService.getProductBySlug("partial-update-jacket");
    expect(storefrontView.variants![0].specialPrice).toBeUndefined();

    await ProductService.deleteProduct(String((product as any)._id));
  });

  it("auto-flips stockStatus 0->1 when restocking from zero, while preserving manual stockStatus=0 overrides", async () => {
    // 1. Simple product restock: qty 0 -> 5 while form still sends stockStatus: 0
    const simpleProd = await ProductService.createProduct({
      name: "Simple Sprocket Kit",
      sku: "SPK-SIMPLE-1",
      slug: "simple-sprocket-kit",
      description: "Simple kit",
      basePrice: 2500,
      productType: "simple",
      status: "published",
      qty: 0,
      stockStatus: 0,
    });
    expect(simpleProd.stockStatus).toBe(0);

    const restockedSimple = await ProductService.updateProduct(String((simpleProd as any)._id), {
      qty: 5,
      stockStatus: 0,
    });
    expect(restockedSimple.stockStatus).toBe(1);

    // 2. Manual OOS override: qty stays 5, admin deliberately switches stockStatus 1 -> 0
    const manuallyOos = await ProductService.updateProduct(String((simpleProd as any)._id), {
      qty: 5,
      stockStatus: 0,
    });
    expect(manuallyOos.stockStatus).toBe(0);

    // 3. Variant product restock: all variants 0 -> one variant > 0 while form sends stockStatus: 0
    const varProd = await ProductService.createProduct({
      name: "Configurable Chain Kit",
      sku: "SPK-CONF-1",
      slug: "configurable-chain-kit",
      description: "Configurable kit",
      basePrice: 3000,
      productType: "configurable",
      status: "published",
      stockStatus: 0,
      variants: [
        { id: "v1", sku: "SPK-CONF-1-A", price: 3000, stock: 0, attributes: { size: "Standard" } },
      ],
    });
    expect(varProd.stockStatus).toBe(0);

    const restockedVar = await ProductService.updateProduct(String((varProd as any)._id), {
      stockStatus: 0,
      variants: [
        { id: "v1", sku: "SPK-CONF-1-A", price: 3000, stock: 4, attributes: { size: "Standard" } },
      ],
    });
    expect(restockedVar.stockStatus).toBe(1);

    // 4. Manual OOS override on variant product that already has in-stock variant
    const manualVarOos = await ProductService.updateProduct(String((varProd as any)._id), {
      stockStatus: 0,
      variants: [
        { id: "v1", sku: "SPK-CONF-1-A", price: 3000, stock: 4, attributes: { size: "Standard" } },
      ],
    });
    expect(manualVarOos.stockStatus).toBe(0);

    // 5. Backorder-enabled product keeps explicit stockStatus unchanged
    const backorderProd = await ProductService.updateProduct(String((simpleProd as any)._id), {
      allowBackorders: true,
      qty: 0,
      stockStatus: 1,
    });
    expect(backorderProd.stockStatus).toBe(1);

    await ProductService.deleteProduct(String((simpleProd as any)._id));
    await ProductService.deleteProduct(String((varProd as any)._id));
  });
});
