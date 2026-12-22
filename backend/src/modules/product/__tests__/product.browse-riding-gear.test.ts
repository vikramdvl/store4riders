import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  buildBrowseGearCategoryDescriptors,
  buildEligibleBrowseGearFilter,
  isExcludedBrowseProduct,
  isExcludedHotCategory,
  pickRandomPerCategory,
} from "../../../core/utils/browseRidingGear";
import { ProductValidator } from "../product.validator";
import { ProductService } from "../product.service";
import { ProductController } from "../product.controller";
import { ProductRepository } from "../product.repository";
import { CategoryRepository } from "../../category/category.repository";
import { clearProductCaches } from "../../../core/cache/redis";

const makeProduct = (overrides: Record<string, any>) =>
  ({
    _id: overrides._id || "p-1",
    name: overrides.name || "Sample Gear",
    slug: overrides.slug || "sample-gear",
    sku: overrides.sku || "SKU-1",
    basePrice: overrides.basePrice ?? 4999,
    stockStatus: overrides.stockStatus ?? 1,
    status: "published",
    visibility: "4",
    categorySlugs: overrides.categorySlugs || ["motorcycle-riding-boots"],
    magentoCategories: overrides.magentoCategories || "Default Category/Riding Gear/Riding Boots",
    images: overrides.images ?? [{ url: "https://example.com/item.jpg" }],
    variants: overrides.variants || [],
  }) as any;

describe("Browse Riding Gear — Hot Categories Random Selection & Exclusions", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearProductCaches();
  });

  it("strictly excludes helmets, gloves, jackets, and spare consumables from both categories and products", () => {
    expect(isExcludedHotCategory("motorcycle-helmets", "Helmets")).toBe(true);
    expect(isExcludedHotCategory("riding-jackets", "Riding Jackets")).toBe(true);
    expect(isExcludedHotCategory("riding-gloves", "Riding Gloves")).toBe(true);
    expect(isExcludedHotCategory("motorcycle-riding-boots", "Riding Boots")).toBe(false);
    expect(isExcludedHotCategory("tank-bags-bikes", "Tank Bags")).toBe(false);

    expect(
      isExcludedBrowseProduct(
        makeProduct({
          name: "Axor Apex Full Face Helmet",
          slug: "axor-apex-helmet",
          categorySlugs: ["full-face-helmets"],
          magentoCategories: "Helmets/Full Face Helmets",
        })
      )
    ).toBe(true);
    expect(
      isExcludedBrowseProduct(
        makeProduct({
          name: "Rynox Air GT Jacket",
          slug: "rynox-air-gt-jacket",
          categorySlugs: ["riding-jackets"],
          magentoCategories: "Riding Gear/Riding Jackets",
        })
      )
    ).toBe(true);
    expect(
      isExcludedBrowseProduct(
        makeProduct({
          name: "Alpinestars SP-8 Riding Gloves",
          slug: "alpinestars-sp8-gloves",
          categorySlugs: ["riding-gloves"],
          magentoCategories: "Riding Gear/Riding Gloves",
        })
      )
    ).toBe(true);
    expect(
      isExcludedBrowseProduct(
        makeProduct({
          name: "Forma Viper Riding Boots",
          slug: "forma-viper-riding-boots",
          categorySlugs: ["motorcycle-riding-boots"],
          magentoCategories: "Riding Gear/Riding Boots",
        })
      )
    ).toBe(false);
  });

  it("includes any category explicitly badged HOT by Admin (even Jackets/Helmets/Gloves) while keeping default fallback non-helmet/jacket/glove only", () => {
    const descriptors = buildBrowseGearCategoryDescriptors([
      {
        _id: "cat_hot_jackets",
        name: "Riding Jackets",
        slug: "riding-jackets",
        badge: "HOT",
        includeInMenu: true,
      },
      {
        _id: "cat_hot_pants",
        name: "Touring Pants",
        slug: "touring-pants",
        badge: "HOT",
        includeInMenu: true,
      },
      {
        _id: "cat_regular_helmets",
        name: "Full Face Helmets",
        slug: "full-face-helmets",
        badge: "",
        includeInMenu: true,
      },
    ] as any);

    const labels = descriptors.map((d) => d.label);
    expect(labels[0]).toBe("RIDING JACKETS");
    expect(labels[1]).toBe("TOURING PANTS");
    expect(descriptors[0].explicitAdminHot).toBe(true);
    expect(descriptors[1].explicitAdminHot).toBe(true);
    expect(labels).not.toContain("FULL FACE HELMETS");

    const fallbackDescriptors = descriptors.filter((d) => !d.explicitAdminHot);
    expect(fallbackDescriptors.every((d) => !/helmet|glove|jacket/i.test(d.label))).toBe(true);

    // Explicit Admin HOT pool allows picking products from that category even if product is a jacket
    const hotJacketPools = [
      {
        id: "db-hot-riding-jackets",
        label: "RIDING JACKETS",
        explicitAdminHot: true,
        candidates: [
          makeProduct({
            _id: "jkt-1",
            name: "Rynox Air GT Jacket",
            slug: "rynox-air-gt-jacket",
            categorySlugs: ["riding-jackets"],
            magentoCategories: "Riding Gear/Riding Jackets",
          }),
        ],
      },
    ];
    const pickedFromAdminHot = pickRandomPerCategory(hotJacketPools, 4);
    expect(pickedFromAdminHot.map((p) => p._id)).toEqual(["jkt-1"]);
  });

  it("picks one random product per hot category, varies picks across RNG seeds, and respects pinned exclusions", () => {
    const pools = [
      {
        id: "boots",
        label: "RIDING BOOTS",
        candidates: [
          makeProduct({ _id: "boot-1", name: "Forma Boot 1", slug: "forma-boot-1" }),
          makeProduct({ _id: "boot-2", name: "Clan Shoe 2", slug: "clan-boot-2" }),
        ],
      },
      {
        id: "pants",
        label: "RIDING PANTS",
        candidates: [
          makeProduct({ _id: "pant-1", name: "Rynox Pant 1", slug: "rynox-pant-1", categorySlugs: ["riding-pants"] }),
          makeProduct({ _id: "pant-2", name: "Viaterra Pant 2", slug: "viaterra-pant-2", categorySlugs: ["riding-pants"] }),
        ],
      },
    ];

    const firstPass = pickRandomPerCategory(pools, 2, [], [], () => 0);
    const secondPass = pickRandomPerCategory(pools, 2, [], [], () => 0.99);

    expect(firstPass.map((p) => p._id)).toEqual(["boot-1", "pant-1"]);
    expect(secondPass.map((p) => p._id)).toEqual(["boot-2", "pant-2"]);
    expect(firstPass.map((p) => p.displayCategory)).toEqual(["RIDING BOOTS", "RIDING PANTS"]);

    // Backfills remaining slots up to limit without duplicates when fewer categories exist
    const backfilled = pickRandomPerCategory(pools, 8, [], [], () => 0);
    expect(backfilled.map((p) => p._id)).toEqual(["boot-1", "pant-1", "boot-2", "pant-2"]);

    // Excludes manually pinned slot IDs and slugs
    const withPinnedExclusion = pickRandomPerCategory(pools, 8, ["boot-1"], ["rynox-pant-1"], () => 0);
    expect(withPinnedExclusion.map((p) => p._id)).toEqual(["boot-2", "pant-2"]);
  });

  it("validates query params via ProductValidator and serves no-store randomized response via ProductService & Controller", async () => {
    expect(() =>
      ProductValidator.validateBrowseRidingGearQuery({
        nextUrl: new URL("http://localhost/api/v1/products/browse-riding-gear?limit=0"),
      } as NextRequest)
    ).toThrow();

    vi.spyOn(CategoryRepository, "findAll").mockResolvedValue([
      { _id: "cat-boots", name: "Riding Boots", slug: "motorcycle-riding-boots", badge: "HOT", includeInMenu: true },
    ] as any);

    const findAllSpy = vi.spyOn(ProductRepository, "findAll").mockImplementation(async (filter: any) => {
      const json = JSON.stringify(filter);
      if (json.includes("motorcycle-riding-boots")) {
        return [
          makeProduct({ _id: "b1", name: "Boot Alpha", slug: "boot-alpha", categorySlugs: ["motorcycle-riding-boots"] }),
          makeProduct({ _id: "b2", name: "Boot Beta", slug: "boot-beta", categorySlugs: ["motorcycle-riding-boots"] }),
        ];
      }
      if (json.includes("riding-pants")) {
        return [
          makeProduct({ _id: "p1", name: "Pant Alpha", slug: "pant-alpha", categorySlugs: ["riding-pants"], magentoCategories: "Riding Pants" }),
        ];
      }
      return [];
    });

    const req = {
      nextUrl: new URL("http://localhost/api/v1/products/browse-riding-gear?limit=4&excludeIds=b1"),
    } as NextRequest;

    const res = await ProductController.getBrowseRidingGear(req);
    const body = await res.json();

    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.some((item: any) => item._id === "b2")).toBe(true);
    expect(body.data.some((item: any) => item._id === "b1")).toBe(false);
    expect(body.data.some((item: any) => item._id === "p1")).toBe(true);

    // Second request reuses cached pools without re-querying ProductRepository
    const callsAfterFirst = findAllSpy.mock.calls.length;
    await ProductService.getBrowseRidingGear({ limit: 4 });
    expect(findAllSpy.mock.calls.length).toBe(callsAfterFirst);
  });

  it("includes helmets/gloves/jackets in ProductService.getBrowseRidingGear when Admin explicitly sets badge HOT on that category", async () => {
    vi.spyOn(CategoryRepository, "findAll").mockResolvedValue([
      { _id: "cat-jackets", name: "Riding Jackets", slug: "riding-jackets", badge: "HOT", includeInMenu: true },
    ] as any);

    vi.spyOn(ProductRepository, "findAll").mockImplementation(async (filter: any) => {
      const json = JSON.stringify(filter);
      if (json.includes("riding-jackets")) {
        return [
          makeProduct({
            _id: "jkt-hot-1",
            name: "Rynox Tornado Pro Jacket",
            slug: "rynox-tornado-pro-jacket",
            categorySlugs: ["riding-jackets"],
            magentoCategories: "Riding Gear/Riding Jackets",
          }),
        ];
      }
      return [];
    });

    const items = await ProductService.getBrowseRidingGear({ limit: 4 });
    expect(items.map((p) => p._id)).toEqual(["jkt-hot-1"]);
    expect(items[0].displayCategory).toBe("RIDING JACKETS");
  });

  it("uses Mongoose schema-valid images.$elemMatch filter and preserves core RIDING SHOES alongside RIDING BOOTS", () => {
    const filter = buildEligibleBrowseGearFilter(true);
    const serialized = JSON.stringify(filter);
    expect(serialized).toContain("$elemMatch");
    expect(serialized).not.toContain("images.0.url");
    expect(serialized).toContain('"qty":{"$gt":0}');
    expect(serialized).toContain('"variants.0":{"$exists":false}');
    expect(serialized).not.toContain('"stockStatus":{"$gt":0}');

    const descriptors = buildBrowseGearCategoryDescriptors([]);
    const labels = descriptors.map((d) => d.label);
    expect(labels).toContain("RIDING BOOTS");
    expect(labels).toContain("RIDING SHOES");
    expect(labels).toContain("ACCESSORIES");
  });
});
