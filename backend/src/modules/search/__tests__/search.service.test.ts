import { describe, it, expect, vi, beforeEach } from "vitest";
import { resolveFuzzySearchTerms, getGearAccessoryExclusion, correctTypo } from "../../../core/utils/fuzzySearch";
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
  });
});
