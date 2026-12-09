import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  createMock,
  updateMock,
  findByIdMock,
  findBySlugMock,
  findBySkuMock,
  categoryFindMock,
  categoryFindOneMock,
} = vi.hoisted(() => ({
  createMock: vi.fn(),
  updateMock: vi.fn(),
  findByIdMock: vi.fn(),
  findBySlugMock: vi.fn(),
  findBySkuMock: vi.fn(),
  categoryFindMock: vi.fn(),
  categoryFindOneMock: vi.fn(),
}));

vi.mock("../product.repository", () => ({
  ProductRepository: {
    create: createMock,
    update: updateMock,
    findById: findByIdMock,
    findBySlug: findBySlugMock,
    findBySku: findBySkuMock,
  },
}));

vi.mock("../../category/category.model", () => ({
  CategoryModel: {
    find: categoryFindMock,
    findOne: categoryFindOneMock,
  },
}));

vi.mock("../../../core/search/meilisearch", () => ({
  indexProduct: vi.fn().mockResolvedValue(undefined),
  removeProductFromIndex: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../../core/cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
  deleteCacheByPattern: vi.fn().mockResolvedValue(undefined),
  clearProductCaches: vi.fn().mockResolvedValue(undefined),
}));

import { ProductService } from "../product.service";
import { ProductValidator } from "../product.validator";
import { NextRequest } from "next/server";

const SMART_DISPLAY_ID = "6afff12e7b74138444ecf9b5";
const GADGETS_ID = "6af1852d8ce2a255f3ce79f7";

function makeExecChain(result: unknown) {
  return {
    select: () => ({
      lean: () => ({
        exec: vi.fn().mockResolvedValue(result),
      }),
    }),
    lean: () => ({
      exec: vi.fn().mockResolvedValue(result),
    }),
  };
}

describe("ProductService Strict Admin Category Assignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findBySkuMock.mockResolvedValue(null);
    findBySlugMock.mockResolvedValue(null);
    vi.spyOn(ProductService, "checkSkuAvailability").mockResolvedValue({ available: true });
    vi.spyOn(ProductService, "checkSlugAvailability").mockResolvedValue({ available: true });
    createMock.mockImplementation(async (payload) => ({
      _id: "6b1111111111111111111111",
      ...payload,
    }));
    updateMock.mockImplementation(async (_id, payload) => ({
      _id,
      ...payload,
    }));
  });

  it("preserves exact admin category without guessing extra categories from product name or adding parent categories", async () => {
    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: SMART_DISPLAY_ID,
          slug: "motorcycle-smart-display",
          parentId: GADGETS_ID,
        },
      ])
    );

    await ProductService.createProduct({
      name: "Chigee Handlebar Mount Kit Bluetooth Smart Display",
      sku: "CHIGEE-MOUNT-01",
      basePrice: 39999,
      categoryId: "motorcycle-smart-display",
      categorySlugs: ["motorcycle-smart-display"],
      description: "Motorcycle smart display",
      qty: 5,
      stockStatus: 1,
    });

    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.categorySlugs).toEqual(["motorcycle-smart-display"]);
    expect(savedPayload.categorySlugs).not.toContain("gadgets");
    expect(savedPayload.categorySlugs).not.toContain("bike-phone-holders");
    expect(savedPayload.categorySlugs).not.toContain("communicators");
    expect(savedPayload.categorySlugs).not.toContain("motorcycle-accessories-online");
  });

  it("resolves a raw category ObjectId to its own slug without adding parent categories", async () => {
    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: SMART_DISPLAY_ID,
          slug: "motorcycle-smart-display",
          parentId: GADGETS_ID,
        },
      ])
    );

    const created = await ProductService.createProduct({
      name: "Carpuride W603B",
      sku: "CARP-W603B",
      basePrice: 29999,
      categoryId: SMART_DISPLAY_ID,
      categorySlugs: [SMART_DISPLAY_ID],
      description: "Motorcycle smart display",
      qty: 5,
      stockStatus: 1,
    });

    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.categorySlugs).toEqual(["motorcycle-smart-display"]);
    expect(savedPayload.categorySlugs).not.toContain("gadgets");
    expect(savedPayload.categorySlugs).not.toContain(SMART_DISPLAY_ID);
    expect(created.categoryId).toBe(SMART_DISPLAY_ID);
  });

  it("updates to exact admin-selected category without preserving stale old categories or re-adding magento tags", async () => {
    findByIdMock.mockResolvedValue({
      _id: "6b2222222222222222222222",
      name: "Beast T-Shirt",
      slug: "beast-t-shirt",
      sku: "AS-T-BEAS",
      magentoCategories: "Root Test 01/Gadgets/Action Cameras/Camera Accessories",
      categoryId: "old-cat",
      categorySlugs: ["action-cameras", "merchandise"],
    });
    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: "6b3333333333333333333333",
          slug: "merchandise",
        },
      ])
    );

    await ProductService.updateProduct("6b2222222222222222222222", {
      categorySlugs: ["merchandise"],
    });

    const updatedPayload = updateMock.mock.calls[0][1];
    expect(updatedPayload.categorySlugs).toEqual(["merchandise"]);
    expect(updatedPayload.categorySlugs).not.toContain("action-cameras");
    expect(updatedPayload.categorySlugs).not.toContain("old-cat");
  });

  it("does not overwrite existing categories when updating only product name", async () => {
    findByIdMock.mockResolvedValue({
      _id: "6b2222222222222222222222",
      name: "Carpuride W603B",
      slug: "carpuride-w603b",
      sku: "CARP-W603B",
      categoryId: "motorcycle-smart-display",
      categorySlugs: ["motorcycle-smart-display"],
    });

    await ProductService.updateProduct("6b2222222222222222222222", {
      name: "Carpuride W603B Handlebar Mount Edition",
    });

    const updatedPayload = updateMock.mock.calls[0][1];
    expect(updatedPayload.categorySlugs).toBeUndefined();
  });

  it("keeps all 2-3 admin-selected categories intact on create and update", async () => {
    categoryFindMock.mockReturnValue(
      makeExecChain([
        { _id: SMART_DISPLAY_ID, slug: "motorcycle-smart-display" },
        { _id: GADGETS_ID, slug: "gadgets" },
      ])
    );

    const selected = ["motorcycle-smart-display", "gadgets", "touring-gear"];
    await ProductService.createProduct({
      name: "Multi-Category Smart Display",
      sku: "MULTI-CAT-01",
      basePrice: 15000,
      categoryId: "motorcycle-smart-display",
      categorySlugs: selected,
      description: "Multi category item",
      qty: 10,
      stockStatus: 1,
    });

    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.categorySlugs).toEqual(selected);
  });

  it("preserves legacy magentoCategories mapping when no explicit admin category is provided", async () => {
    categoryFindMock.mockReturnValue(
      makeExecChain([{ _id: "6af1852c8ce2a255f3ce79f3", slug: "rally-tower-navigation-tower" }])
    );

    await ProductService.createProduct({
      name: "K3G Adventure Tower",
      sku: "K3G-LEGACY-01",
      basePrice: 14999,
      magentoCategories: "Root Test 01/Motorcycle Accessories | Bike Accessories/Rally Tower \\/ Navigation Tower",
      description: "Legacy import item",
      qty: 5,
      stockStatus: 1,
    });

    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.categorySlugs).toContain("rally-tower");
    expect(savedPayload.categorySlugs).toContain("motorcycle-accessories-online");
  });
});

describe("ProductValidator Category Query Isolation & Rally Tower Alias", () => {
  const createMockReq = (url: string) =>
    ({
      nextUrl: new URL(url),
    }) as NextRequest;

  it("matches rally-tower-navigation-tower DB products when querying rally-tower", () => {
    const req = createMockReq("http://localhost/api/products?category=rally-tower");
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and;
    const catCond = andConditions.find(
      (cond: any) =>
        cond.$or &&
        cond.$or.some(
          (sub: any) =>
            sub.categorySlugs?.$in?.includes("rally-tower") &&
            sub.categorySlugs?.$in?.includes("rally-tower-navigation-tower")
        )
    );
    expect(catCond).toBeDefined();
  });

  it("does not cross-include motorcycle-smart-display or action-cameras under gadgets, or camera-accessories under action-cameras", () => {
    const gadgetsReq = createMockReq("http://localhost/api/products?category=gadgets");
    const gadgetsResult = ProductValidator.validateListQuery(gadgetsReq);
    const gadgetsCatCond = (gadgetsResult.filters as any).$and.find(
      (cond: any) => cond.$or && cond.$or.some((sub: any) => sub.categorySlugs?.$in)
    );
    const gadgetsSearchSlugs: string[] = gadgetsCatCond.$or[0].categorySlugs.$in;
    expect(gadgetsSearchSlugs).not.toContain("motorcycle-smart-display");
    expect(gadgetsSearchSlugs).not.toContain("action-cameras");
    expect(gadgetsSearchSlugs).not.toContain("camera-accessories");

    const actionCamReq = createMockReq("http://localhost/api/products?category=action-cameras");
    const actionCamResult = ProductValidator.validateListQuery(actionCamReq);
    const actionCamCatCond = (actionCamResult.filters as any).$and.find(
      (cond: any) => cond.$or && cond.$or.some((sub: any) => sub.categorySlugs?.$in)
    );
    const actionCamSearchSlugs: string[] = actionCamCatCond.$or[0].categorySlugs.$in;
    expect(actionCamSearchSlugs).toContain("action-cameras");
    expect(actionCamSearchSlugs).not.toContain("camera-accessories");
  });

  it("excludes exhausts from performance-parts/spares, intercoms from bike-phone-holders, and T-shirts from action-cameras", () => {
    const perfReq = createMockReq("http://localhost/api/products?category=performance-parts");
    const perfAnd = (ProductValidator.validateListQuery(perfReq).filters as any).$and;
    const perfExcludes = perfAnd.filter((c: any) => c.name?.$not || c.magentoCategories?.$not);
    expect(perfExcludes.length).toBeGreaterThanOrEqual(2);
    expect(perfExcludes.some((c: any) => c.name?.$not?.test("Red Rooster Stellar Exhaust"))).toBe(true);
    expect(perfExcludes.some((c: any) => c.name?.$not?.test("FuelX Pro+"))).toBe(false);

    const holderReq = createMockReq("http://localhost/api/products?category=bike-phone-holders");
    const holderAnd = (ProductValidator.validateListQuery(holderReq).filters as any).$and;
    const holderExcludes = holderAnd.filter((c: any) => c.name?.$not || c.magentoCategories?.$not);
    expect(holderExcludes.some((c: any) => c.name?.$not?.test("BluArmor C50Pro Bluetooth Communicator"))).toBe(true);
    expect(holderExcludes.some((c: any) => c.name?.$not?.test("Beast T-Shirt"))).toBe(true);
    expect(holderExcludes.some((c: any) => c.name?.$not?.test("Bobogear Claw Grip Bike Mobile Holder"))).toBe(false);

    const camReq = createMockReq("http://localhost/api/products?category=action-cameras");
    const camAnd = (ProductValidator.validateListQuery(camReq).filters as any).$and;
    const camExcludes = camAnd.filter((c: any) => c.name?.$not || c.magentoCategories?.$not);
    expect(camExcludes.some((c: any) => c.name?.$not?.test("Beast T-Shirt"))).toBe(true);
    expect(camExcludes.some((c: any) => c.name?.$not?.test("Qubo Bike Cam Pro"))).toBe(false);
  });

  it("excludes communicators from motorcycle-accessories-online and bike-accessories while keeping mounts and phone holders", async () => {
    const { resolveCanonicalCategorySlugs } = await import("../product.category-constants");
    const commSlugs = resolveCanonicalCategorySlugs({
      name: "Sena 50S Mesh Bluetooth Intercom Communicator",
      magentoCategories: "Default Category/Motorcycle Accessories | Bike Accessories/Communicators",
    });
    expect(commSlugs).toContain("communicators");
    expect(commSlugs).toContain("bluetooth-intercoms");
    expect(commSlugs).not.toContain("motorcycle-accessories-online");
    expect(commSlugs).not.toContain("motorcycle-accessories-bike-accessories");
    expect(commSlugs).not.toContain("bike-accessories");

    for (const accSlug of ["motorcycle-accessories-online", "bike-accessories"]) {
      const accReq = createMockReq(`http://localhost/api/products?category=${accSlug}`);
      const accAnd = (ProductValidator.validateListQuery(accReq).filters as any).$and;
      const accExcludes = accAnd.filter((c: any) => c.name?.$not || c.magentoCategories?.$not);
      expect(accExcludes.some((c: any) => c.name?.$not?.test("BluArmor C50 Pro Bluetooth Communicator"))).toBe(true);
      expect(accExcludes.some((c: any) => c.name?.$not?.test("Parani M10 Intercom"))).toBe(true);
      expect(accExcludes.some((c: any) => c.magentoCategories?.$not?.test("Bike Accessories > Communicators"))).toBe(true);
      expect(accExcludes.some((c: any) => c.name?.$not?.test("Bobogear Claw Grip Bike Mobile Holder"))).toBe(false);
      expect(accExcludes.some((c: any) => c.name?.$not?.test("K&N YA-1518 Air Filter"))).toBe(false);
    }
  });

  it("keeps Scala Kneepads and standalone knee protectors out of riding-pants while keeping D3O riding jeans in riding-pants", async () => {
    const { resolveCanonicalCategorySlugs } = await import("../product.category-constants");

    const kneepadsSlugs = resolveCanonicalCategorySlugs({
      name: "Scala Kneepads",
      magentoCategories: "Root Test 01/Riding Gear/Riding Pants/Knee Guards for bikers ,Root Test 01/Riding Gear/Riding Pants/Premium Riding Pants",
    });
    expect(kneepadsSlugs).toContain("knee-guards-bikers");
    expect(kneepadsSlugs).not.toContain("riding-pants");

    const kneeProtectorSlugs = resolveCanonicalCategorySlugs({
      name: "RS Taichi Stealth CE Lv2 Knee Protector",
      magentoCategories: "Root Test 01/Riding Gear/Riding Pants,Root Test 01/Riding Gear/Riding Pants/Knee Guards for bikers",
    });
    expect(kneeProtectorSlugs).toContain("protectors-armour");
    expect(kneeProtectorSlugs).not.toContain("riding-pants");

    const jeansSlugs = resolveCanonicalCategorySlugs({
      name: "Rynox Downtown Pro Motorcycle Jeans with D3O Protectors",
      magentoCategories: "Root Test 01/Riding Gear,Root Test 01/Riding Gear/Riding Pants,Root Test 01/Riding Gear/Riding Pants/Riding Jeans",
    });
    expect(jeansSlugs).toContain("riding-pants");
    expect(jeansSlugs).toContain("motorcycle-riding-jeans");
  });

  it("blocks non-gear items from riding-gear while allowing touring-tagged products in touring-gear, saddlebags in luggage, and MX goggles in off-road-motocross", () => {
    const blockedProducts = [
      {
        name: "Cramster Colt Lite Saddlebags 54L",
        categoryId: "saddle-bags-bikes",
        categorySlugs: ["motorcycle-bags-bike-luggage", "saddle-bags-bikes", "touring-gear"],
      },
      {
        name: "Cramster Stallion Saddlebags 60L",
        categoryId: "saddle-bags-bikes",
        categorySlugs: ["motorcycle-bags-bike-luggage", "saddle-bags-bikes", "touring-gear"],
      },
      {
        name: "Raida Compass Thigh Bag",
        categoryId: "thigh-bags",
        categorySlugs: ["motorcycle-bags-bike-luggage", "thigh-bags", "touring-gear"],
      },
      {
        name: "SHAD Left Side Case Terra 36 Black",
        categoryId: "saddle-bags-bikes",
        categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      },
      {
        name: "BOBO BM4 Jaw-Grip Motorcycle Mobile Mount",
        categoryId: "bike-phone-holders",
        categorySlugs: ["bike-phone-holders", "touring-gear"],
      },
      {
        name: "Raida SeasonPro Bike Rain Cover",
        categoryId: "bike-covers",
        categorySlugs: ["bike-covers", "monsoon-gear-for-riders"],
      },
      {
        name: "BBG WOW 2 in 1 Seat",
        categoryId: "motorcycle-accessories-online",
        categorySlugs: ["motorcycle-accessories-online", "touring-gear"],
      },
      {
        name: "Raida TrailCraft Goggles",
        categoryId: "helmet-accessories",
        categorySlugs: [
          "helmet-accessories",
          "motorcycle-helmets",
          "off-road-motocross-riding-gear",
          "riding-gear",
        ],
      },
    ];

    const allowedGearProducts = [
      {
        name: "Rynox Tornado Pro 4 Touring Jacket",
        categoryId: "riding-jackets",
        categorySlugs: ["riding-jackets", "touring-gear", "riding-gear"],
      },
      {
        name: "Royal Enfield Wanderer Waterproof Riding Boots",
        categoryId: "motorcycle-riding-boots",
        categorySlugs: ["motorcycle-riding-boots", "touring-gear", "riding-gear"],
      },
      {
        name: "MotoTech Hurricane Rain Overtrousers",
        categoryId: "riding-pants",
        categorySlugs: ["riding-pants", "monsoon-gear-for-riders", "touring-gear"],
      },
      {
        name: "Waterproof Rain boot Cover for Daily Wear Shoes",
        categoryId: "monsoon-gear-for-riders",
        categorySlugs: ["motorcycle-riding-boots", "monsoon-gear-for-riders", "touring-gear"],
      },
    ];

    const matchesFilterDoc = (
      andConditions: any[],
      doc: { name: string; categoryId: string; categorySlugs: string[] }
    ) => {
      const catMatch = andConditions.find(
        (c) => c.$or && c.$or.some((sub: any) => sub.categorySlugs?.$in || sub.categoryId?.$in)
      );
      if (catMatch) {
        const matchedCat = catMatch.$or.some((sub: any) => {
          if (sub.categorySlugs?.$in) {
            return doc.categorySlugs.some((s) => sub.categorySlugs.$in.includes(s));
          }
          if (sub.categoryId?.$in) {
            return sub.categoryId.$in.includes(doc.categoryId);
          }
          return false;
        });
        if (!matchedCat) return false;
      }

      const nameExcludes = andConditions.filter((c) => c.name?.$not);
      const slugExcludes = andConditions.filter((c) => c.categorySlugs?.$nin);
      const idExcludes = andConditions.filter((c) => c.categoryId?.$nin);

      const blockedByName = nameExcludes.some((c) => c.name.$not.test(doc.name));
      const blockedBySlug = slugExcludes.some((c) =>
        doc.categorySlugs.some((s) => c.categorySlugs.$nin.includes(s))
      );
      const blockedById = idExcludes.some((c) => c.categoryId.$nin.includes(doc.categoryId));

      return !(blockedByName || blockedBySlug || blockedById);
    };

    // Parent /riding-gear stays strictly riding gear only
    const ridingGearReq = createMockReq("http://localhost/api/products?category=riding-gear");
    const ridingGearAnd = (ProductValidator.validateListQuery(ridingGearReq).filters as any).$and;
    for (const prod of blockedProducts) {
      expect(matchesFilterDoc(ridingGearAnd, prod)).toBe(false);
    }
    for (const gear of allowedGearProducts) {
      expect(matchesFilterDoc(ridingGearAnd, gear)).toBe(true);
    }

    // /riding-gear/touring-gear honors whatever Admin/DB explicitly tagged with touring-gear
    const touringReq = createMockReq("http://localhost/api/products?category=touring-gear");
    const touringAnd = (ProductValidator.validateListQuery(touringReq).filters as any).$and;
    expect(matchesFilterDoc(touringAnd, blockedProducts[0])).toBe(true); // Cramster Colt Lite Saddlebags 54L
    expect(matchesFilterDoc(touringAnd, blockedProducts[1])).toBe(true); // Cramster Stallion Saddlebags 60L
    expect(matchesFilterDoc(touringAnd, blockedProducts[2])).toBe(true); // Raida Compass Thigh Bag
    expect(matchesFilterDoc(touringAnd, blockedProducts[3])).toBe(true); // SHAD Left Side Case Terra 36 Black
    expect(matchesFilterDoc(touringAnd, blockedProducts[4])).toBe(true); // BOBO BM4 Jaw-Grip Motorcycle Mobile Mount
    expect(matchesFilterDoc(touringAnd, blockedProducts[6])).toBe(true); // BBG WOW 2 in 1 Seat
    expect(matchesFilterDoc(touringAnd, blockedProducts[5])).toBe(false); // Raida SeasonPro Bike Rain Cover (not tagged touring-gear)
    expect(matchesFilterDoc(touringAnd, blockedProducts[7])).toBe(false); // Raida TrailCraft Goggles (not tagged touring-gear)
    for (const gear of allowedGearProducts) {
      expect(matchesFilterDoc(touringAnd, gear)).toBe(true);
    }

    // /riding-gear/monsoon-gear-for-riders keeps bike covers blocked while allowing monsoon apparel
    const monsoonReq = createMockReq("http://localhost/api/products?category=monsoon-gear-for-riders");
    const monsoonAnd = (ProductValidator.validateListQuery(monsoonReq).filters as any).$and;
    expect(matchesFilterDoc(monsoonAnd, blockedProducts[5])).toBe(false); // Raida SeasonPro Bike Rain Cover
    expect(matchesFilterDoc(monsoonAnd, allowedGearProducts[2])).toBe(true); // MotoTech Hurricane Rain Overtrousers
    expect(matchesFilterDoc(monsoonAnd, allowedGearProducts[3])).toBe(true); // Waterproof Rain boot Cover

    // Saddlebags & Side Cases must still remain visible under Saddle Bags & Luggage categories
    for (const luggageSlug of ["saddle-bags-bikes", "motorcycle-bags-bike-luggage"]) {
      const req = createMockReq(`http://localhost/api/products?category=${luggageSlug}`);
      const andConditions = (ProductValidator.validateListQuery(req).filters as any).$and;

      expect(matchesFilterDoc(andConditions, blockedProducts[0])).toBe(true); // Cramster Colt Lite Saddlebags 54L
      expect(matchesFilterDoc(andConditions, blockedProducts[1])).toBe(true); // Cramster Stallion Saddlebags 60L
      expect(matchesFilterDoc(andConditions, blockedProducts[3])).toBe(true); // SHAD Left Side Case Terra 36 Black
    }

    // Dedicated MX goggles remain allowed on Off-Road / Motocross Riding Gear while helmets/luggage stay blocked
    const mxReq = createMockReq("http://localhost/api/products?category=off-road-motocross-riding-gear");
    const mxAnd = (ProductValidator.validateListQuery(mxReq).filters as any).$and;
    expect(matchesFilterDoc(mxAnd, blockedProducts[7])).toBe(true); // Raida TrailCraft Goggles
    expect(matchesFilterDoc(mxAnd, blockedProducts[0])).toBe(false); // Cramster Colt Lite Saddlebags 54L
  });

  it("honors per-product hiddenCategorySlugs on storefront queries without leaking into sibling categories or hiding from admin", async () => {
    const touringReq = createMockReq("http://localhost/api/products?category=touring-gear");
    const touringAnd = (ProductValidator.validateListQuery(touringReq).filters as any).$and;
    const touringHiddenCond = touringAnd.find((c: any) => c.hiddenCategorySlugs?.$nin);
    expect(touringHiddenCond).toBeDefined();
    expect(touringHiddenCond.hiddenCategorySlugs.$nin).toContain("touring-gear");
    expect(touringHiddenCond.hiddenCategorySlugs.$nin).toContain("motorcycle-touring-gear");

    // Admin view bypasses storefront hiddenCategorySlugs filtering so hidden items remain manageable
    const adminTouringReq = createMockReq("http://localhost/api/products?category=touring-gear&scope=admin");
    const adminTouringAnd = (ProductValidator.validateListQuery(adminTouringReq).filters as any).$and;
    expect(adminTouringAnd.some((c: any) => c.hiddenCategorySlugs?.$nin)).toBe(false);

    // Parent/child category isolation: hiding from bike-phone-holders does not hide from gadgets, and vice versa
    const gadgetsReq = createMockReq("http://localhost/api/products?category=gadgets");
    const gadgetsAnd = (ProductValidator.validateListQuery(gadgetsReq).filters as any).$and;
    const gadgetsHiddenCond = gadgetsAnd.find((c: any) => c.hiddenCategorySlugs?.$nin);
    expect(gadgetsHiddenCond.hiddenCategorySlugs.$nin).toContain("gadgets");
    expect(gadgetsHiddenCond.hiddenCategorySlugs.$nin).not.toContain("bike-phone-holders");

    // Partial update without hiddenCategorySlugs never overwrites existing overrides
    findByIdMock.mockResolvedValue({
      _id: "6b2222222222222222222222",
      name: "Cramster Colt Lite Saddlebags 54L",
      sku: "CR-SB-COLT2",
      slug: "cramster-colt-lite-saddlebags-54l",
      categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      hiddenCategorySlugs: ["touring-gear"],
    });
    await ProductService.updateProduct("6b2222222222222222222222", { basePrice: 4800 });
    expect(updateMock.mock.calls[0][1].hiddenCategorySlugs).toBeUndefined();

    // Create/Update normalizes slugs & resolves 24-hex Category IDs in hiddenCategorySlugs
    const TOURING_ID = "6af1852d8ce2a255f3ce7999";
    categoryFindMock.mockReturnValue(makeExecChain([{ _id: TOURING_ID, slug: "touring-gear" }]));
    await ProductService.updateProduct("6b2222222222222222222222", {
      hiddenCategorySlugs: [TOURING_ID, " Riding-Gear.html ", "touring-gear"],
    });
    expect(updateMock.mock.calls[1][1].hiddenCategorySlugs).toEqual([
      "touring-gear",
      "riding-gear",
    ]);
  });
});
