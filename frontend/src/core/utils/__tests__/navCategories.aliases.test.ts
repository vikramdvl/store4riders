import { describe, it, expect } from "vitest";
import {
  CATEGORY_SLUG_ALIASES,
  isKnownCategorySlug,
  isCanonicalCategoryPath,
  getStoreNavbarCategoryTree,
} from "../navCategories";

describe("navCategories Riding Pants & Luggage Aliases", () => {
  it("recognizes luggage, bike-luggage, motorcycle-bags, and riding-pants slugs", () => {
    expect(isKnownCategorySlug("luggage")).toBe(true);
    expect(isKnownCategorySlug("bike-luggage")).toBe(true);
    expect(isKnownCategorySlug("motorcycle-bags")).toBe(true);
    expect(isKnownCategorySlug("motorcycle-bags-bike-luggage")).toBe(true);
    expect(isKnownCategorySlug("riding-pants")).toBe(true);
    expect(isKnownCategorySlug("pants")).toBe(true);
    expect(isKnownCategorySlug("riding-boots")).toBe(true);
    expect(isKnownCategorySlug("boots")).toBe(true);
    expect(isKnownCategorySlug("jackets")).toBe(true);
    expect(isKnownCategorySlug("gloves")).toBe(true);
    expect(isKnownCategorySlug("helmets")).toBe(true);
    expect(isKnownCategorySlug("accessories")).toBe(true);
    expect(isKnownCategorySlug("bike-accessories")).toBe(true);

    expect(CATEGORY_SLUG_ALIASES["luggage"]).toContain("motorcycle-bags-bike-luggage");
    expect(CATEGORY_SLUG_ALIASES["bike-luggage"]).toContain("motorcycle-bags-bike-luggage");
    expect(CATEGORY_SLUG_ALIASES["motorcycle-bags"]).toContain("motorcycle-bags-bike-luggage");
    expect(CATEGORY_SLUG_ALIASES["riding-pants"]).toContain("touring-pants");
  });

  it("treats canonical homepage showcase paths as valid canonical category routes", () => {
    expect(isCanonicalCategoryPath(["riding-gear", "riding-pants"])).toBe(true);
    expect(isCanonicalCategoryPath(["riding-gear", "motorcycle-riding-boots"])).toBe(true);
    expect(isCanonicalCategoryPath(["motorcycle-bags-bike-luggage"])).toBe(true);
    expect(isCanonicalCategoryPath(["motorcycle-accessories-online"])).toBe(true);
  });

  it("includes Riding Pants and Luggage nodes in getStoreNavbarCategoryTree even without DB rows", () => {
    const tree = getStoreNavbarCategoryTree([]);
    const ridingGear = tree.find((node) => node.slug === "riding-gear");
    const luggage = tree.find((node) => node.slug === "motorcycle-bags-bike-luggage");

    expect(ridingGear).toBeDefined();
    const ridingPants = ridingGear?.children?.find((child) => child.slug === "riding-pants");
    expect(ridingPants).toBeDefined();
    expect(ridingPants?.children?.some((c) => c.slug === "motorcycle-riding-jeans")).toBe(true);

    expect(luggage).toBeDefined();
    expect(luggage?.children?.some((c) => c.slug === "tank-bags-bikes")).toBe(true);
  });

  it("omits soft-deleted template categories when marked isDeleted in raw tree", () => {
    const tree = getStoreNavbarCategoryTree([
      {
        _id: "tombstone-hc",
        name: "Helmet Cleaners",
        slug: "helmet-cleaners",
        isDeleted: true,
        children: [],
      } as never,
    ]);

    const helmets = tree.find((node) => node.slug === "motorcycle-helmets");
    const allHelmetChildSlugs: string[] = [];
    const walk = (nodes: typeof tree = []) => {
      for (const n of nodes) {
        allHelmetChildSlugs.push(n.slug);
        if (n.children) walk(n.children);
      }
    };
    if (helmets?.children) walk(helmets.children);

    expect(allHelmetChildSlugs).not.toContain("helmet-cleaners");
  });
});
