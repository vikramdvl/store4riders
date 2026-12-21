import { describe, it, expect } from "vitest";
import {
  isSpecialPriceDateRangeActive,
  maskExpiredProductPricing,
  resolveActiveSpecialPrice,
  stripSpecialPriceFromConfigurableVariations,
} from "../pricing";
import { doesProductMatchPriceRange, resolveProductPricingSummary } from "../catalog-filters";
import { resolveCartItemUnitPrice } from "../format";

describe("Date-aware specialPrice pricing helpers", () => {
  const now = new Date("2026-12-16T07:30:00.000Z"); // 13:00 IST on 16 Dec 2026

  it("rejects expired 2023 sale prices and keeps permanent sales active", () => {
    expect(
      resolveActiveSpecialPrice(
        {
          basePrice: 6250,
          specialPrice: 4700.5,
          specialPriceFromDate: "2023-06-19T00:00:00.000Z",
          specialPriceToDate: "2023-06-21T00:00:00.000Z",
        },
        now
      )
    ).toBeUndefined();

    // Permanent sale (no end date) stays active
    expect(
      resolveActiveSpecialPrice(
        {
          basePrice: 6250,
          specialPrice: 4700.5,
          specialPriceFromDate: "2023-06-19T00:00:00.000Z",
          specialPriceToDate: null,
        },
        now
      )
    ).toBe(4700.5);

    // No start/end dates at all -> active
    expect(
      resolveActiveSpecialPrice({ basePrice: 6250, specialPrice: 4700.5 }, now)
    ).toBe(4700.5);
  });

  it("enforces IST day boundaries for date-only/midnight UTC specialPrice dates", () => {
    const endDate = "2026-12-16T00:00:00.000Z";
    // 23:59:00 IST on Dec 16 -> still active
    expect(
      isSpecialPriceDateRangeActive(endDate, endDate, new Date("2026-12-16T18:29:00.000Z"))
    ).toBe(true);
    // 00:00:01 IST on Dec 17 -> expired
    expect(
      isSpecialPriceDateRangeActive(endDate, endDate, new Date("2026-12-16T18:30:01.000Z"))
    ).toBe(false);
  });

  it("rejects inverted date ranges, upcoming sales, and specialPrice >= basePrice", () => {
    expect(
      resolveActiveSpecialPrice(
        {
          basePrice: 9000,
          specialPrice: 8000,
          specialPriceFromDate: "2022-12-28T00:00:00.000Z",
          specialPriceToDate: "2001-02-23T00:00:00.000Z",
        },
        now
      )
    ).toBeUndefined();

    expect(
      resolveActiveSpecialPrice(
        {
          basePrice: 5000,
          specialPrice: 4000,
          specialPriceFromDate: "2026-12-20T00:00:00.000Z",
          specialPriceToDate: "2026-12-25T00:00:00.000Z",
        },
        now
      )
    ).toBeUndefined();

    expect(
      resolveActiveSpecialPrice({ basePrice: 5000, specialPrice: 5500 }, now)
    ).toBeUndefined();
  });

  it("masks expired root and variant specialPrices without mutating cached input", () => {
    const cachedProduct = {
      name: "Raida TourBine Riding jacket",
      basePrice: 7750,
      specialPrice: 6122.5,
      specialPriceFromDate: "2023-06-19T00:00:00.000Z",
      specialPriceToDate: "2023-06-21T00:00:00.000Z",
      variants: [
        { sku: "RTBJ-M", price: 7750, specialPrice: 6122.5, stock: 5 },
        {
          sku: "RTBJ-L",
          price: 7750,
          specialPrice: 6500,
          specialPriceToDate: "2027-01-01T00:00:00.000Z",
          stock: 3,
        },
      ],
    };

    const masked = maskExpiredProductPricing(cachedProduct, now);
    expect(masked.specialPrice).toBeUndefined();
    expect(masked.variants[0].specialPrice).toBeUndefined();
    expect(masked.variants[1].specialPrice).toBe(6500);

    // Original cached object remains untouched
    expect(cachedProduct.specialPrice).toBe(6122.5);
    expect(cachedProduct.variants[0].specialPrice).toBe(6122.5);
  });

  it("updates resolveProductPricingSummary, price range matching, and stale guest cart snapshots", () => {
    const expiredProduct = {
      basePrice: 6250,
      specialPrice: 4700.5,
      specialPriceFromDate: "2023-06-19T00:00:00.000Z",
      specialPriceToDate: "2023-06-21T00:00:00.000Z",
      stockStatus: 1,
      qty: 5,
    };

    const summary = resolveProductPricingSummary(expiredProduct);
    expect(summary.basePrice).toBe(6250);
    expect(summary.specialPrice).toBeUndefined();
    expect(summary.effectivePrice).toBe(6250);
    expect(summary.hasDiscount).toBe(false);

    expect(doesProductMatchPriceRange(expiredProduct, undefined, 5000)).toBe(false);
    expect(doesProductMatchPriceRange(expiredProduct, 6000, 7000)).toBe(true);

    expect(
      resolveCartItemUnitPrice({
        price: 4700.5,
        product: expiredProduct,
      })
    ).toBe(6250);
  });

  it("falls back per-field to parent dates so partial variant dates cannot bypass parent expiry", () => {
    const parentDates = {
      specialPriceFromDate: "2023-06-19T00:00:00.000Z",
      specialPriceToDate: "2023-06-21T00:00:00.000Z",
    };

    // Variant specifies only fromDate; must still inherit parent's expired toDate
    expect(
      resolveActiveSpecialPrice(
        {
          basePrice: 1850,
          specialPrice: 1461.5,
          specialPriceFromDate: "2026-12-01T00:00:00.000Z",
        },
        now,
        parentDates
      )
    ).toBeUndefined();

    // Variant specifies an explicit future toDate; overrides parent's expired toDate
    expect(
      resolveActiveSpecialPrice(
        {
          basePrice: 1850,
          specialPrice: 1461.5,
          specialPriceToDate: "2027-01-01T00:00:00.000Z",
        },
        now,
        { specialPriceFromDate: "2026-12-01T00:00:00.000Z", specialPriceToDate: "2023-06-21T00:00:00.000Z" }
      )
    ).toBe(1461.5);
  });

  it("strips special_price tokens from configurableVariations for all or targeted SKUs", () => {
    const raw =
      "sku=A-1,price=1850,special_price=1461.5,special_from_date=2023-06-19,special_to_date=2023-06-21,qty=5,color=Black|sku=B-2,price=2850,special_price=2172.5,qty=3,color=Red,altText=Bag, Hi-Viz";

    expect(stripSpecialPriceFromConfigurableVariations(raw)).toBe(
      "sku=A-1,price=1850,qty=5,color=Black|sku=B-2,price=2850,qty=3,color=Red,altText=Bag, Hi-Viz"
    );

    expect(stripSpecialPriceFromConfigurableVariations(raw, new Set(["a-1"]))).toBe(
      "sku=A-1,price=1850,qty=5,color=Black|sku=B-2,price=2850,special_price=2172.5,qty=3,color=Red,altText=Bag, Hi-Viz"
    );
  });
});
