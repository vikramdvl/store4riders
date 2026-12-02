import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  resolveFuzzySearchTerms,
  getGearAccessoryExclusion,
  getGearAccessoryCategoryExclusion,
  buildSearchTermRegex,
  correctTypo,
} from "../../../core/utils/fuzzySearch";
import { ProductValidator } from "../../product/product.validator";
import { NextRequest } from "next/server";
import { ProductModel } from "../../product/product.model";
import { SearchRedirectModel } from "../search.model";

describe("Search Relevance & Typo-Tolerance Suite", () => {
  beforeEach(() => {
    vi.restoreAllMocks();

    const createQueryMock = () => {
      const q: any = {};
      q.select = vi.fn().mockReturnValue(q);
      q.sort = vi.fn().mockReturnValue(q);
      q.limit = vi.fn().mockReturnValue(q);
      q.lean = vi.fn().mockReturnValue(q);
      q.exec = vi.fn().mockResolvedValue([]);
      return q;
    };
    vi.spyOn(ProductModel, "find").mockImplementation(() => createQueryMock());
    vi.spyOn(ProductModel, "distinct").mockResolvedValue(["Axor", "SMK"] as any);
    vi.spyOn(SearchRedirectModel, "findOne").mockReturnValue({
      lean: () => ({ exec: vi.fn().mockResolvedValue(null) }),
    } as any);
  });

  const createMockReq = (url: string) => {
    return {
      nextUrl: new URL(url),
    } as NextRequest;
  };

  describe("1. Fuzzy Typo Resolution", () => {
    it("should correct 'helemt' to 'helmet'", () => {
      const result = resolveFuzzySearchTerms("helemt");
      expect(result.isCorrected).toBe(true);
      expect(result.correctedQuery).toBe("helmet");
      expect(result.correctedTerms).toContain("helmet");
    });

    it("should correct 'helmt' to 'helmet'", () => {
      const result = resolveFuzzySearchTerms("helmt");
      expect(result.isCorrected).toBe(true);
      expect(result.correctedQuery).toBe("helmet");
    });

    it("should correct 'jaket' to 'jacket'", () => {
      const result = resolveFuzzySearchTerms("jaket");
      expect(result.isCorrected).toBe(true);
      expect(result.correctedQuery).toBe("jacket");
    });

    it("should recognize exact vocabulary words without correction", () => {
      expect(correctTypo("helmet")).toBe("helmet");
      expect(correctTypo("bandana")).toBe("bandana");
      expect(correctTypo("balaclava")).toBe("balaclava");
      expect(correctTypo("axor")).toBe("axor");
      expect(correctTypo("rynox")).toBe("rynox");
      // Critical check: Common product keywords must NEVER be mutated into brands or wrong words
      expect(correctTypo("bag")).toBe("bag"); // Must NOT become 'bbg'
      expect(correctTypo("bags")).toBe("bags");
      expect(correctTypo("black")).toBe("black"); // Must NOT become 'back'
      expect(correctTypo("carbon")).toBe("carbon"); // Must NOT become 'cardo'
      expect(correctTypo("smoke")).toBe("smoke"); // Must NOT become 'shoe'
      expect(correctTypo("clear")).toBe("clear"); // Must NOT become 'clean'
      expect(correctTypo("spark")).toBe("spark"); // Must NOT become 'shark'
      expect(correctTypo("lock")).toBe("lock"); // Must NOT become 'sock'
      expect(correctTypo("strap")).toBe("strap"); // Must NOT become 'spray'
      expect(correctTypo("kit")).toBe("kit"); // Must NOT become 'kyt'
      expect(correctTypo("adv")).toBe("adv"); // Must NOT become 'agv'
    });

    it("should preserve original valid terms in resolveFuzzySearchTerms", () => {
      const bagRes = resolveFuzzySearchTerms("tank bag");
      expect(bagRes.isCorrected).toBe(false);
      expect(bagRes.correctedQuery).toBe("tank bag");

      const helmetRes = resolveFuzzySearchTerms("black carbon helmet");
      expect(helmetRes.isCorrected).toBe(false);
      expect(helmetRes.correctedQuery).toBe("black carbon helmet");
    });
  });

  describe("2. Gear Accessory Exclusion Logic (Anti-Bandana Hijack)", () => {
    it("should return accessory exclusion regex when searching core gear 'helmet'", () => {
      const exclusion = getGearAccessoryExclusion(["helmet"]);
      expect(exclusion).not.toBeNull();
      // Must match bandanas, balaclavas, visors, cleaners
      expect(exclusion!.test("Rynox Dry Ice Cooling Bandana")).toBe(true);
      expect(exclusion!.test("Buff Balaclava Mask")).toBe(true);
      expect(exclusion!.test("Axor Clear Visor")).toBe(true);
      expect(exclusion!.test("Motul Helmet Cleaner Spray")).toBe(true);

      // Must NOT match actual helmets (even with dual visor or pinlock described in title)
      expect(exclusion!.test("Axor Apex Venomous Helmet")).toBe(false);
      expect(exclusion!.test("SMK Typhoon Full Face Helmet")).toBe(false);
      expect(exclusion!.test("MT Thunder 3 SV Helmet")).toBe(false);
      expect(exclusion!.test("Axor Apex Helmet Dual Visor")).toBe(false);
      expect(exclusion!.test("SMK Helmet with Pinlock Lens")).toBe(false);
      expect(exclusion!.test("MT Thunder Helmet with Anti-Fog Pinlock")).toBe(false);
    });

    it("should NOT exclude accessories when user explicitly searches for that accessory (e.g. 'helmet visor')", () => {
      const exclusion = getGearAccessoryExclusion(["helmet", "visor"]);
      expect(exclusion).toBeNull();
    });

    it("should NOT exclude accessories when user explicitly searches for 'bandana'", () => {
      const exclusion = getGearAccessoryExclusion(["bandana"]);
      expect(exclusion).toBeNull();
    });

    it("should NOT exclude accessories when user explicitly searches for 'balaclava'", () => {
      const exclusion = getGearAccessoryExclusion(["balaclava"]);
      expect(exclusion).toBeNull();
    });

    it("should exclude helmet headsets, intercoms, bags, mounts, and 'X for Helmet' even when 'helmet' is in the title", () => {
      const exclusion = getGearAccessoryExclusion(["helmet"]);
      expect(exclusion).not.toBeNull();

      expect(exclusion!.test("Irus Plus Bluetooth Motorcycle Helmet Headset")).toBe(true);
      expect(exclusion!.test("Sena 50S Helmet Intercom")).toBe(true);
      expect(exclusion!.test("Cardo Packtalk Edge Communicator")).toBe(true);
      expect(exclusion!.test("Rynox Helmet Bag")).toBe(true);
      expect(exclusion!.test("GoPro Helmet Chin Mount")).toBe(true);
      expect(exclusion!.test("Helmet Cable Lock")).toBe(true);
      expect(exclusion!.test("Clear Visor for Axor Helmet")).toBe(true);
      expect(exclusion!.test("Pinlock 70 Lens for SMK Helmet")).toBe(true);
      expect(exclusion!.test("Axor Apex Helmet Clear Visor")).toBe(true);
      expect(exclusion!.test("Helmet Cheek Pads")).toBe(true);

      // Must still preserve genuine helmets
      expect(exclusion!.test("Axor Retro Helmet for Royal Enfield")).toBe(false);
      expect(exclusion!.test("LS2 FF800 Storm Helmet Dual Visor")).toBe(false);
      expect(exclusion!.test("SMK Stellar Helmet with Pinlock Lens")).toBe(false);
    });

    it("should allow helmet headsets/intercoms when explicitly searched (e.g. 'helmet headset' or 'bluetooth helmet')", () => {
      expect(getGearAccessoryExclusion(["helmet", "headset"])).toBeNull();
      expect(getGearAccessoryExclusion(["helmet", "intercom"])).toBeNull();
      expect(getGearAccessoryExclusion(["bluetooth", "helmet"])).toBeNull();
      const helmetBagExcl = getGearAccessoryExclusion(["helmet", "bag"]);
      expect(helmetBagExcl?.test("Rynox Helmet Bag") ?? false).toBe(false);
    });

    it("should exclude accessories across gloves, jackets, boots, pants, bags, lights, and exhausts", () => {
      const gloveExcl = getGearAccessoryExclusion(["gloves"])!;
      expect(gloveExcl.test("Rynox Inner Glove")).toBe(true);
      expect(gloveExcl.test("Thermal Glove Liner")).toBe(true);
      expect(gloveExcl.test("Glove Rain Cover")).toBe(true);
      expect(gloveExcl.test("Rynox Tornado Pro Gloves")).toBe(false);
      expect(getGearAccessoryExclusion(["glove", "liner"])).toBeNull();

      const jacketExcl = getGearAccessoryExclusion(["jacket"])!;
      expect(jacketExcl.test("D3O Back Protector")).toBe(true);
      expect(jacketExcl.test("Rynox Jacket Thermal Liner")).toBe(true);
      expect(jacketExcl.test("Thermal Liner for Riding Jacket")).toBe(true);
      expect(jacketExcl.test("Riding Jacket Rain Cover")).toBe(true);
      expect(jacketExcl.test("Rynox Air GT Jacket with Thermal Liner")).toBe(false);
      expect(jacketExcl.test("Solace Jacket with Level 2 Armour")).toBe(false);
      expect(getGearAccessoryExclusion(["jacket", "liner"])).toBeNull();

      const bootExcl = getGearAccessoryExclusion(["boots"])!;
      expect(bootExcl.test("Rynox Riding Socks")).toBe(true);
      expect(bootExcl.test("Waterproof Boot Rain Cover")).toBe(true);
      expect(bootExcl.test("Gear Shifter Shoe Guard")).toBe(true);
      expect(bootExcl.test("Replacement Toe Sliders")).toBe(true);
      expect(bootExcl.test("Forma Adventure Boots")).toBe(false);
      expect(bootExcl.test("Alpinestars Boots with Toe Slider")).toBe(false);
      expect(getGearAccessoryExclusion(["boot", "cover"])).toBeNull();

      const pantExcl = getGearAccessoryExclusion(["pants"])!;
      expect(pantExcl.test("Scala Kneepads")).toBe(true);
      expect(pantExcl.test("Pant Rain Liner")).toBe(true);
      expect(pantExcl.test("Rynox Downtown Pro Motorcycle Jeans with D3O Protectors")).toBe(false);
      expect(pantExcl.test("Touring Pants with Rain Liner")).toBe(false);
      expect(getGearAccessoryExclusion(["knee", "guard"])).toBeNull();

      const bagExcl = getGearAccessoryExclusion(["tank", "bag"])!;
      expect(bagExcl.test("Tank Bag Rain Cover")).toBe(true);
      expect(bagExcl.test("Bungee Cord")).toBe(true);
      expect(bagExcl.test("Rynox Optimus Tank Bag")).toBe(false);
      expect(getGearAccessoryExclusion(["tank", "bag", "rain", "cover"])).toBeNull();

      const lightExcl = getGearAccessoryExclusion(["lights"])!;
      expect(lightExcl.test("Auxiliary Light Clamp")).toBe(true);
      expect(lightExcl.test("Fog Light Wiring Harness")).toBe(true);
      expect(lightExcl.test("Maddog Scout X Auxiliary Lights")).toBe(false);

      const exhaustExcl = getGearAccessoryExclusion(["exhaust"])!;
      expect(exhaustExcl.test("Exhaust Heat Shield")).toBe(true);
      expect(exhaustExcl.test("DB Killer for Exhaust")).toBe(true);
      expect(exhaustExcl.test("Akrapovic Slip-On Exhaust")).toBe(false);
    });

    it("should return category-domain exclusions for core gear searches unless already scoped to accessory category", () => {
      const helmetCatExcl = getGearAccessoryCategoryExclusion(["helmet"]);
      expect(helmetCatExcl).not.toBeNull();
      expect(helmetCatExcl!.excludedSlugs).toContain("bluetooth-intercoms");
      expect(helmetCatExcl!.excludedSlugs).toContain("helmet-accessories");
      expect(helmetCatExcl!.coreSlugs).toContain("full-face-helmets");

      // Scoped to an accessory category -> do not exclude
      expect(getGearAccessoryCategoryExclusion(["helmet"], "bluetooth-intercoms")).toBeNull();
      expect(getGearAccessoryExclusion(["helmet"], "bluetooth-intercoms")).toBeNull();
    });

    it("should exclude foreign-category gear (pants, gloves, jackets, boots, bags, t-shirts) when searching 'helmet'", () => {
      const helmetExcl = getGearAccessoryExclusion(["helmet"])!;
      expect(helmetExcl.test("Rynox Air GT Riding Gloves")).toBe(true);
      expect(helmetExcl.test("Alpinestars SP-8 Gloves")).toBe(true);
      expect(helmetExcl.test("Rynox Airtex Riding Pants")).toBe(true);
      expect(helmetExcl.test("Viaterra Spencer Riding Jeans")).toBe(true);
      expect(helmetExcl.test("Rynox Tornado Pro Jacket")).toBe(true);
      expect(helmetExcl.test("Forma Adventure Boots")).toBe(true);
      expect(helmetExcl.test("Store4Riders Biker T-Shirt")).toBe(true);
      expect(helmetExcl.test("Motul Chain Lube")).toBe(true);
      expect(helmetExcl.test("Axor Apex Venomous Helmet")).toBe(false);

      const helmetCatExcl = getGearAccessoryCategoryExclusion(["helmet"])!;
      expect(helmetCatExcl.excludedSlugs).toContain("riding-gloves");
      expect(helmetCatExcl.excludedSlugs).toContain("riding-pants");
      expect(helmetCatExcl.excludedSlugs).toContain("riding-jackets");
      expect(helmetCatExcl.excludedSlugs).toContain("motorcycle-riding-boots");

      // Multi-domain search ("helmet gloves") should allow both helmets and gloves while excluding pants
      const multiExcl = getGearAccessoryExclusion(["helmet", "gloves"])!;
      expect(multiExcl.test("Axor Apex Venomous Helmet")).toBe(false);
      expect(multiExcl.test("Rynox Tornado Pro Gloves")).toBe(false);
      expect(multiExcl.test("Rynox Airtex Riding Pants")).toBe(true);
    });
  });

  describe("3. ProductValidator Query Construction with Search", () => {
    it("should add accessory exclusion when searching 'search=helemt'", () => {
      const req = createMockReq("http://localhost/api/products?search=helemt");
      const { filters } = ProductValidator.validateListQuery(req);

      expect(filters.$and).toBeDefined();
      const andConditions = filters.$and as any[];

      // Verify that a name exclusion regex exists in $and
      const hasAccessoryExclusion = andConditions.some(
        (c: any) => c.name && c.name.$not instanceof RegExp && c.name.$not.test("Rynox Bandana")
      );
      expect(hasAccessoryExclusion).toBe(true);
    });

    it("should NOT add accessory exclusion when searching 'search=helmet visor'", () => {
      const req = createMockReq("http://localhost/api/products?search=helmet%20visor");
      const { filters } = ProductValidator.validateListQuery(req);

      const andConditions = (filters.$and as any[]) || [];
      const hasAccessoryExclusion = andConditions.some(
        (c: any) => c.name && c.name.$not instanceof RegExp && c.name.$not.test("Axor Visor")
      );
      expect(hasAccessoryExclusion).toBe(false);
    });

    it("should include categorySlugs in search conditions when searching for 'helmet'", () => {
      const req = createMockReq("http://localhost/api/products?search=helmet");
      const { filters } = ProductValidator.validateListQuery(req);

      // JSON stringify to inspect structure
      const filterStr = JSON.stringify(filters);
      expect(filterStr).toContain("full-face-helmets");
      expect(filterStr).toContain("categorySlugs");
    });

    it("should include categorySlugs in search conditions when searching for 'pants'", () => {
      const req = createMockReq("http://localhost/api/products?search=pants");
      const { filters } = ProductValidator.validateListQuery(req);

      const filterStr = JSON.stringify(filters);
      expect(filterStr).toContain("riding-pants");
      expect(filterStr).toContain("categorySlugs");
    });

    it("should exclude helmet headset and bluetooth-intercoms category when searching 'search=helmet'", () => {
      const req = createMockReq("http://localhost/api/products?search=helmet");
      const { filters } = ProductValidator.validateListQuery(req);
      const andConditions = filters.$and as any[];

      const nameExcl = andConditions.find((c: any) => c.name?.$not instanceof RegExp);
      expect(nameExcl).toBeDefined();
      expect(nameExcl.name.$not.test("Irus Plus Bluetooth Motorcycle Helmet Headset")).toBe(true);
      expect(nameExcl.name.$not.test("Axor Apex Venomous Helmet")).toBe(false);

      const categoryDomainGuard = andConditions.find((c: any) => Array.isArray(c.$nor));
      expect(categoryDomainGuard).toBeDefined();
      expect(JSON.stringify(categoryDomainGuard)).toContain("bluetooth-intercoms");
    });

    it("should NOT exclude bluetooth-intercoms when searching 'search=helmet' inside category=bluetooth-intercoms", () => {
      const req = createMockReq("http://localhost/api/products?category=bluetooth-intercoms&search=helmet");
      const { filters } = ProductValidator.validateListQuery(req);
      const andConditions = filters.$and as any[];

      const hasHelmetHeadsetExcl = andConditions.some(
        (c: any) => c.name?.$not instanceof RegExp && c.name.$not.test("Irus Plus Bluetooth Motorcycle Helmet Headset")
      );
      expect(hasHelmetHeadsetExcl).toBe(false);
    });

    it("should NOT exclude accessories in scope=admin search", () => {
      const req = createMockReq("http://localhost/api/products?scope=admin&search=helmet");
      const { filters } = ProductValidator.validateListQuery(req);
      const andConditions = filters.$and as any[];

      const hasHelmetHeadsetExcl = andConditions.some(
        (c: any) => c.name?.$not instanceof RegExp && c.name.$not.test("Irus Plus Bluetooth Motorcycle Helmet Headset")
      );
      expect(hasHelmetHeadsetExcl).toBe(false);
    });
  });

  describe("4. Search Suggest Category & Brand Resolution", () => {
    it("should match Motorcycle Helmets category for 'shoei helmet' and NOT Boots", async () => {
      const { SearchService } = await import("../search.service");
      const result = await SearchService.suggest("shoei helmet");

      const categorySlugs = result.categories.map((c) => c.slug);
      expect(categorySlugs).toContain("motorcycle-helmets");
      expect(categorySlugs).not.toContain("motorcycle-riding-boots");
      expect(categorySlugs).not.toContain("sports-riding-shoes");
    });

    it("should pass accessory and category-domain exclusions to MongoDB query in SearchService.suggest('helmet')", async () => {
      const findSpy = vi.spyOn(ProductModel, "find");
      const { SearchService } = await import("../search.service");

      await SearchService.suggest("helmet");

      expect(findSpy).toHaveBeenCalled();
      const queryArg = findSpy.mock.calls[findSpy.mock.calls.length - 1][0] as any;
      expect(queryArg.$and).toBeDefined();

      const nameExcl = queryArg.$and.find((c: any) => c.name?.$not instanceof RegExp);
      expect(nameExcl).toBeDefined();
      expect(nameExcl.name.$not.test("Irus Plus Bluetooth Motorcycle Helmet Headset")).toBe(true);
      expect(nameExcl.name.$not.test("Axor Apex Venomous Helmet")).toBe(false);

      const categoryDomainGuard = queryArg.$and.find((c: any) => Array.isArray(c.$nor));
      expect(categoryDomainGuard).toBeDefined();
      expect(JSON.stringify(categoryDomainGuard)).toContain("bluetooth-intercoms");
    });

    it("should enforce word boundaries for short search terms so unrelated words never match", () => {
      const oilRx = buildSearchTermRegex("oil", true);
      expect(oilRx.test("Putoline Engine Oil")).toBe(true);
      expect(oilRx.test("Axor Rear Spoiler")).toBe(false);

      const ledRx = buildSearchTermRegex("led", true);
      expect(ledRx.test("Maddog LED Auxiliary Light")).toBe(true);
      expect(ledRx.test("Bluetooth Enabled Headset")).toBe(false);

      const redRx = buildSearchTermRegex("red", true);
      expect(redRx.test("Axor Apex Red Helmet")).toBe(true);
      expect(redRx.test("Armored Riding Jacket")).toBe(false);

      const menRx = buildSearchTermRegex("men", true);
      expect(menRx.test("Riding Jacket for Men")).toBe(true);
      expect(menRx.test("Replacement Cheek Pads")).toBe(false);

      const tanRx = buildSearchTermRegex("tan", true);
      expect(tanRx.test("Tan Leather Boots")).toBe(true);
      expect(tanRx.test("Water Resistant Gloves")).toBe(false);
    });

    it("should scope visor and intercom searches to their own products", () => {
      const visorExcl = getGearAccessoryExclusion(["visor"])!;
      expect(visorExcl.test("Axor Apex Helmet Dual Visor")).toBe(true);
      expect(visorExcl.test("Rynox Air GT Gloves")).toBe(true);
      expect(visorExcl.test("Axor Clear Visor")).toBe(false);
      expect(visorExcl.test("Clear Visor for Axor Helmet")).toBe(false);

      const intercomExcl = getGearAccessoryExclusion(["intercom"])!;
      expect(intercomExcl.test("Replacement Clamp for Sena")).toBe(true);
      expect(intercomExcl.test("Rynox Tornado Pro Gloves")).toBe(true);
      expect(intercomExcl.test("Sena 50S Intercom")).toBe(false);
      expect(intercomExcl.test("Irus Plus Bluetooth Motorcycle Helmet Headset")).toBe(false);
    });

    it("should rank primary model matches above 'X for Model' accessories in SearchService.suggest('axor apex')", async () => {
      const mockProducts = [
        {
          _id: "507f1f77bcf86cd799439011",
          name: "Clear Visor for Axor Apex Helmet",
          slug: "clear-visor-axor-apex",
          brand: "Axor",
          basePrice: 1200,
          stockStatus: 1,
          qty: 5,
          salesCount: 25,
          categorySlugs: ["helmet-visors"],
        },
        {
          _id: "507f1f77bcf86cd799439012",
          name: "Axor Apex Venomous Helmet",
          slug: "axor-apex-venomous-helmet",
          brand: "Axor",
          basePrice: 4999,
          stockStatus: 1,
          qty: 10,
          salesCount: 10,
          productType: "configurable",
          categorySlugs: ["full-face-helmets"],
        },
      ];

      vi.spyOn(ProductModel, "find").mockImplementation(() => {
        const q: any = {};
        q.select = vi.fn().mockReturnValue(q);
        q.sort = vi.fn().mockReturnValue(q);
        q.limit = vi.fn().mockReturnValue(q);
        q.lean = vi.fn().mockReturnValue(q);
        q.exec = vi.fn().mockResolvedValue(mockProducts);
        return q;
      });

      const { SearchService } = await import("../search.service");
      const result = await SearchService.suggest("axor apex");

      expect(result.products.length).toBe(2);
      expect(result.products[0].name).toBe("Axor Apex Venomous Helmet");
    });
  });
});
