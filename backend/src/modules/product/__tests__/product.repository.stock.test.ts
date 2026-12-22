import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  productStore,
  deletedCacheKeys,
  clearProductCachesCalls,
  indexedProducts,
  simulateRaceZeroModified,
  mockFindOne,
  mockUpdateOne,
  mockFindOneAndUpdate,
} = vi.hoisted(() => {
  const productStore: any[] = [];
  const deletedCacheKeys: string[] = [];
  const clearProductCachesCalls: boolean[] = [];
  const indexedProducts: any[] = [];
  const simulateRaceZeroModified = { value: false };

  const matchesSimpleFilter = (doc: any, filter: Record<string, any>): boolean => {
    for (const [key, val] of Object.entries(filter || {})) {
      if (key === "variants" && val && typeof val === "object" && val.$elemMatch) {
        const em = val.$elemMatch;
        const found = (doc.variants || []).some((v: any) => {
          for (const [ek, ev] of Object.entries(em)) {
            if (ek === "stock" && ev && typeof ev === "object" && "$gte" in (ev as any)) {
              if (Number(v.stock || 0) < Number((ev as any).$gte)) return false;
            } else if (v[ek] !== ev) {
              return false;
            }
          }
          return true;
        });
        if (!found) return false;
        continue;
      }
      if (key === "qty" && val && typeof val === "object" && "$gte" in val) {
        if (typeof doc.qty !== "number" || doc.qty < Number(val.$gte)) return false;
        continue;
      }
      if (val instanceof RegExp) {
        if (!val.test(String(doc[key] || ""))) return false;
        continue;
      }
      if (String(doc[key]) !== String(val)) return false;
    }
    return true;
  };

  const makeFindOneChain = (query: any) => {
    const chain: any = {
      session: vi.fn(() => chain),
      select: vi.fn(() => chain),
      lean: vi.fn(() => chain),
      exec: vi.fn(async () => {
        const found = productStore.find((doc) => matchesSimpleFilter(doc, query));
        return found ? structuredClone(found) : null;
      }),
    };
    return chain;
  };

  const applyUpdate = (doc: any, filter: any, update: any) => {
    if (update.$inc) {
      for (const [k, delta] of Object.entries(update.$inc)) {
        if (k === "variants.$.stock" && filter?.variants?.$elemMatch) {
          const em = filter.variants.$elemMatch;
          const v = (doc.variants || []).find((item: any) => {
            for (const [ek, ev] of Object.entries(em)) {
              if (ek === "stock" && ev && typeof ev === "object" && "$gte" in (ev as any)) {
                if (Number(item.stock || 0) < Number((ev as any).$gte)) return false;
              } else if (item[ek] !== ev) {
                return false;
              }
            }
            return true;
          });
          if (v) {
            v.stock = (Number(v.stock) || 0) + Number(delta);
          }
        } else {
          doc[k] = (typeof doc[k] === "number" ? doc[k] : 0) + Number(delta);
        }
      }
    }
    if (update.$set) {
      Object.assign(doc, update.$set);
    }
  };

  const mockFindOne = vi.fn((query: any) => makeFindOneChain(query));

  const mockUpdateOne = vi.fn((filter: any, update: any) => {
    const chain: any = {
      session: vi.fn(() => chain),
      exec: vi.fn(async () => {
        if (simulateRaceZeroModified.value) {
          simulateRaceZeroModified.value = false;
          return { modifiedCount: 0 };
        }
        const doc = productStore.find((d) => matchesSimpleFilter(d, filter));
        if (!doc) return { modifiedCount: 0 };
        applyUpdate(doc, filter, update);
        return { modifiedCount: 1 };
      }),
    };
    return chain;
  });

  const mockFindOneAndUpdate = vi.fn((filter: any, update: any, options?: any) => {
    const chain: any = {
      select: vi.fn(() => chain),
      lean: vi.fn(() => chain),
      exec: vi.fn(async () => {
        const doc = productStore.find((d) => matchesSimpleFilter(d, filter));
        if (!doc) return null;
        const snapshotBefore = structuredClone(doc);
        applyUpdate(doc, filter, update);
        return options?.new === false ? snapshotBefore : structuredClone(doc);
      }),
    };
    return chain;
  });

  return {
    productStore,
    deletedCacheKeys,
    clearProductCachesCalls,
    indexedProducts,
    simulateRaceZeroModified,
    mockFindOne,
    mockUpdateOne,
    mockFindOneAndUpdate,
  };
});

vi.mock("../product.model", () => ({
  ProductModel: {
    findOne: mockFindOne,
    updateOne: mockUpdateOne,
    findOneAndUpdate: mockFindOneAndUpdate,
  },
}));

vi.mock("../../../core/cache/redis", () => ({
  deleteCache: vi.fn(async (key: string) => {
    deletedCacheKeys.push(key);
  }),
  clearProductCaches: vi.fn(async (preserveDetails: boolean = false) => {
    clearProductCachesCalls.push(preserveDetails);
  }),
}));

vi.mock("../../../core/search/meilisearch", () => ({
  indexProduct: vi.fn(async (doc: any) => {
    indexedProducts.push(doc);
  }),
}));

import { ProductRepository } from "../product.repository";

describe("ProductRepository.decrementStock & incrementStock (Live Stock Edge Cases)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    productStore.length = 0;
    deletedCacheKeys.length = 0;
    clearProductCachesCalls.length = 0;
    indexedProducts.length = 0;
    simulateRaceZeroModified.value = false;
    delete process.env.MEILISEARCH_HOST;
    delete process.env.MEILISEARCH_KEY;
  });

  it("matches embedded variant case-insensitively with whitespace trimming and uses exact DB key for atomic update", async () => {
    productStore.push({
      _id: "prod_var_1",
      slug: "axor-helmet",
      sku: "AXOR-PARENT",
      qty: 0,
      stockStatus: 1,
      allowBackorders: false,
      variants: [
        { id: "v_1", sku: "AXOR-BLK-XL ", price: 4999, stock: 48 },
      ],
    });

    const ok = await ProductRepository.decrementStock("prod_var_1", " axor-blk-xl ", 1);
    expect(ok).toBe(true);
    expect(productStore[0].variants[0].stock).toBe(47);
    expect(productStore[0].stockStatus).toBe(1);

    await ProductRepository.incrementStock("prod_var_1", "axor-blk-xl", 1);
    expect(productStore[0].variants[0].stock).toBe(48);
  });

  it("returns false for 0-stock or invalid variant when product has embedded variants (never falls back to parent qty)", async () => {
    productStore.push({
      _id: "prod_var_2",
      slug: "riding-gloves",
      sku: "GLV-PARENT",
      qty: 48,
      stockStatus: 1,
      allowBackorders: false,
      variants: [
        { id: "v_m", sku: "GLV-BLK-M", price: 1500, stock: 0 },
        { id: "v_l", sku: "GLV-BLK-L", price: 1500, stock: 48 },
      ],
    });

    expect(await ProductRepository.decrementStock("prod_var_2", "GLV-BLK-M", 1)).toBe(false);
    expect(await ProductRepository.decrementStock("prod_var_2", "NON-EXISTENT", 1)).toBe(false);
    expect(productStore[0].qty).toBe(48);
    expect(productStore[0].variants[1].stock).toBe(48);
  });

  it("supports legacy cart items where variantId equals parent product._id on simple products with no variants", async () => {
    productStore.push({
      _id: "67a1b2c3d4e5f60718293a4b",
      slug: "simple-tank-pad",
      sku: "TANK-PAD-01",
      productType: "simple",
      qty: 48,
      stockStatus: 1,
      allowBackorders: false,
      variants: [],
    });

    const ok = await ProductRepository.decrementStock(
      "67a1b2c3d4e5f60718293a4b",
      "67a1b2c3d4e5f60718293a4b",
      2
    );
    expect(ok).toBe(true);
    expect(productStore[0].qty).toBe(46);

    await ProductRepository.incrementStock(
      "67a1b2c3d4e5f60718293a4b",
      "67a1b2c3d4e5f60718293a4b",
      2
    );
    expect(productStore[0].qty).toBe(48);
  });

  it("decrements and restores linked child product doc when configurable parent has empty variants array", async () => {
    productStore.push(
      {
        _id: "parent_conf_1",
        slug: "touring-jacket",
        sku: "JKT-PARENT",
        productType: "configurable",
        configurableVariations: "sku=JKT-RED-L,color=Red,size=L|sku=JKT-BLK-M,color=Black,size=M",
        qty: 0,
        stockStatus: 1,
        allowBackorders: false,
        variants: [],
      },
      {
        _id: "child_red_l",
        slug: "jkt-red-l",
        sku: "JKT-RED-L",
        productType: "simple",
        qty: 48,
        stockStatus: 1,
        allowBackorders: false,
        variants: [],
      }
    );

    const ok = await ProductRepository.decrementStock("parent_conf_1", "jkt-red-l", 1);
    expect(ok).toBe(true);
    expect(productStore[1].qty).toBe(47);
    expect(productStore[0].qty).toBe(0);
    expect(deletedCacheKeys).toContain("product_slug_v7_touring-jacket");
    expect(deletedCacheKeys).toContain("product_slug_v7_jkt-red-l");

    await ProductRepository.incrementStock("parent_conf_1", "JKT-RED-L", 1);
    expect(productStore[1].qty).toBe(48);
  });

  it("does not match unrelated product SKUs as child documents", async () => {
    productStore.push(
      {
        _id: "parent_simple_1",
        slug: "neck-tube",
        sku: "NECK-01",
        productType: "simple",
        qty: 10,
        stockStatus: 1,
        allowBackorders: false,
        variants: [],
      },
      {
        _id: "unrelated_prod",
        slug: "unrelated-helmet",
        sku: "UNRELATED-SKU",
        productType: "simple",
        qty: 5,
        stockStatus: 1,
        allowBackorders: false,
        variants: [],
      }
    );

    const child = await ProductRepository.findLinkedChildProduct(productStore[0], "UNRELATED-SKU");
    expect(child).toBeNull();
  });

  it("prevents oversell if atomic numeric qty update returns modifiedCount=0 during concurrent race", async () => {
    productStore.push({
      _id: "simple_race_1",
      slug: "last-helmet",
      sku: "LAST-1",
      productType: "simple",
      qty: 1,
      stockStatus: 1,
      allowBackorders: false,
      variants: [],
    });

    simulateRaceZeroModified.value = true;
    const ok = await ProductRepository.decrementStock("simple_race_1", undefined, 1);
    expect(ok).toBe(false);
  });

  it("restores parent stockStatus=1 when incrementStock restocks a linked child product", async () => {
    productStore.push(
      {
        _id: "parent_conf_oos",
        slug: "sprocket-kit-parent",
        sku: "SPK-PARENT",
        productType: "configurable",
        configurableVariations: "sku=SPK-CHILD-1,size=Standard",
        qty: 0,
        stockStatus: 0,
        allowBackorders: false,
        variants: [],
      },
      {
        _id: "child_oos",
        slug: "spk-child-1",
        sku: "SPK-CHILD-1",
        productType: "simple",
        qty: 0,
        stockStatus: 0,
        allowBackorders: false,
        variants: [],
      }
    );

    await ProductRepository.incrementStock("parent_conf_oos", "SPK-CHILD-1", 3);
    expect(productStore[1].qty).toBe(3);
    expect(productStore[1].stockStatus).toBe(1);
    expect(productStore[0].stockStatus).toBe(1);
  });

  it("invalidates listing caches on parent updateBySku only when stock/status fields change", async () => {
    productStore.push({
      _id: "parent_sku_1",
      slug: "chain-kit-sku-1",
      sku: "KIT-100",
      qty: 5,
      stockStatus: 1,
      status: "published",
      variants: [],
    });

    await ProductRepository.updateBySku("KIT-100", { metaTitle: "Updated SEO" });
    expect(deletedCacheKeys).not.toContain("products_out_of_stock_legacy_cfg_ids_v1");

    await ProductRepository.updateBySku("kit-100", { qty: 0, stockStatus: 0 });
    expect(deletedCacheKeys).toContain("products_out_of_stock_legacy_cfg_ids_v1");
  });

  it("triggers fire-and-forget Meilisearch indexProduct on stock 1->0 and 0->1 flips without failing checkout", async () => {
    process.env.MEILISEARCH_HOST = "http://localhost:7700";
    process.env.MEILISEARCH_KEY = "test-key";

    productStore.push({
      _id: "simple_sync_1",
      slug: "chain-lube-sync",
      sku: "LUBE-SYNC-1",
      productType: "simple",
      qty: 1,
      stockStatus: 1,
      allowBackorders: false,
      variants: [],
    });

    const ok = await ProductRepository.decrementStock("simple_sync_1", undefined, 1);
    expect(ok).toBe(true);
    expect(productStore[0].stockStatus).toBe(0);

    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(indexedProducts.some((p) => p._id === "simple_sync_1" && p.stockStatus === 0)).toBe(true);

    indexedProducts.length = 0;
    await ProductRepository.incrementStock("simple_sync_1", undefined, 2);
    expect(productStore[0].stockStatus).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(indexedProducts.some((p) => p._id === "simple_sync_1" && p.stockStatus === 1)).toBe(true);
  });
});
