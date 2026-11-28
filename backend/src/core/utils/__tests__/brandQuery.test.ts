import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { buildBrandFilterCondition, matchesBrandFilter } from "../brandQuery";
import { ProductValidator } from "../../../modules/product/product.validator";

describe("brandQuery & ProductValidator brand matching", () => {
  it("matches LS2 Helmets across both 'LS2' and 'LS2 Helmets' brand records without matching titles", () => {
    const cond = buildBrandFilterCondition("ls2-helmets") as { $or: Array<Record<string, RegExp>> };
    const brandRegex = cond.$or.find((c) => c.brand)?.brand as RegExp;
    const attrBrandRegex = cond.$or.find((c) => c["attributes.brand"])?.["attributes.brand"] as RegExp;
    const nameRegex = cond.$or.find((c) => c.name)?.name;

    expect(brandRegex.test("LS2")).toBe(true);
    expect(brandRegex.test("LS2 Helmets")).toBe(true);
    expect(attrBrandRegex.test("LS2")).toBe(true);
    expect(nameRegex).toBeUndefined();

    expect(matchesBrandFilter("ls2-helmets", "ls2", "ls2 ff800 storm ii")).toBe(true);
    expect(matchesBrandFilter("ls2-helmets", "ls2 helmets", "ls2 rapid")).toBe(true);
    expect(matchesBrandFilter("ls2-helmets", "axor", "axor apex")).toBe(false);
    expect(matchesBrandFilter("ls2-helmets", "pinlock", "pinlock visor insert for ls2 helmet")).toBe(false);
  });

  it("prevents short brand tokens like 'mt' and 're' from matching unrelated substrings", () => {
    expect(matchesBrandFilter("mt", "mt", "mt thunder 4 sv")).toBe(true);
    expect(matchesBrandFilter("mt", "mt helmets", "mt blade 2")).toBe(true);
    expect(matchesBrandFilter("mt", "motul", "motul helmet cleaner")).toBe(false);
    expect(matchesBrandFilter("mt-helmets", "axor", "axor apex helmet")).toBe(false);

    expect(matchesBrandFilter("royal-enfield", "re", "himalayan crash guard")).toBe(true);
    expect(matchesBrandFilter("royal-enfield", "axor", "racing helmet re edition")).toBe(false);
  });

  it("does not match third-party or unbranded products that merely mention Royal Enfield in the title", () => {
    const cond = buildBrandFilterCondition("royal-enfield") as { $or: Array<Record<string, RegExp>> };
    const fields = cond.$or.flatMap((c) => Object.keys(c));
    expect(fields).toEqual(["brand", "attributes.brand"]);

    const brandRegex = cond.$or[0].brand as RegExp;
    expect(brandRegex.test("Royal Enfield")).toBe(true);
    expect(brandRegex.test("RE")).toBe(true);
    expect(brandRegex.test("Barrel Exhaust")).toBe(false);

    expect(matchesBrandFilter("royal-enfield", "royal enfield", "royal enfield streetwind v3 jacket")).toBe(true);
    expect(matchesBrandFilter("royal-enfield", "barrel exhaust", "barrel exhaust atom for royal enfield classic 350")).toBe(false);
    expect(matchesBrandFilter("royal-enfield", "rolon", "rolon brass chain kit for royal enfield himalayan")).toBe(false);
    expect(matchesBrandFilter("royal-enfield", "", "aftermarket saddle stay for royal enfield meteor 350")).toBe(false);
  });

  it("integrates with ProductValidator.validateListQuery for brand=ls2-helmets", () => {
    const req = {
      nextUrl: new URL("http://localhost/api/products?brand=ls2-helmets"),
    } as NextRequest;
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];
    const brandCond = andConditions.find(
      (cond) => cond.$or && cond.$or.some((sub: any) => sub.brand instanceof RegExp)
    );

    expect(brandCond).toBeDefined();
    expect(brandCond.$or.some((sub: any) => sub.name)).toBe(false);
    const brandRegex: RegExp = brandCond.$or.find((sub: any) => sub.brand).brand;
    expect(brandRegex.test("LS2")).toBe(true);
    expect(brandRegex.test("LS2 Helmets")).toBe(true);
  });

  it("matches K&N Bike Air Filter across all alias slugs and '&' / percent-encoded formats without false positives", () => {
    const querySlugs = [
      "k-n-bike-air-filter",
      "kn-bike-air-filter",
      "k-n",
      "kn",
      "k&n",
      "k%26n",
      "K&amp;N",
    ];
    const validProductBrands = ["K&N Bike Air Filter", "K&N", "K & N", "KN", "K&amp;N"];

    for (const slug of querySlugs) {
      for (const productBrand of validProductBrands) {
        expect(matchesBrandFilter(slug, productBrand)).toBe(true);
      }
      expect(matchesBrandFilter(slug, "Knox")).toBe(false);
      expect(matchesBrandFilter(slug, "Pinlock", "Pinlock for K&N helmet")).toBe(false);
    }

    const encodedReq = {
      nextUrl: new URL("http://localhost/api/products?brand=k%26n"),
    } as NextRequest;
    const result = ProductValidator.validateListQuery(encodedReq);
    const andConditions = (result.filters as any).$and as any[];
    const brandCond = andConditions.find(
      (cond) => cond.$or && cond.$or.some((sub: any) => sub.brand instanceof RegExp)
    );
    expect(brandCond).toBeDefined();
    expect(brandCond.$or.some((sub: any) => sub.name)).toBe(false);
    const regex: RegExp = brandCond.$or.find((sub: any) => sub.brand).brand;
    expect(regex.test("K&N Bike Air Filter")).toBe(true);
    expect(regex.test("K & N")).toBe(true);
    expect(regex.test("KN")).toBe(true);
    expect(regex.test("Knox")).toBe(false);
  });
});
