import { describe, it, expect } from "vitest";
import {
  buildCancelOrderPayload,
  buildCreateOrderPayload,
  buildReturnOrderPayload,
  computePostActionSyncStatus,
  isEdgistifyBrand,
  isOrderAlreadyExistsMessage,
  splitOrderItemsByBrand,
} from "../edgistify.mapper";

const BASE_CONFIG = {
  marketplaceName: "Magento 2.0",
  slaHours: 48,
  priceIncludesGst: false,
};

const BASE_ADDR = {
  fullName: "Rohan Sharma",
  phone: "+91 98765 43210",
  addressLine1: "MG Road",
  addressLine2: "Floor 2",
  city: "Pune",
  state: "Maharashtra",
  pincode: "411001",
  country: "India",
};

function makeProductsMap() {
  return new Map<string, any>([
    [
      "prod_rynox",
      {
        _id: "prod_rynox",
        sku: "RYX-JKT-AIR-BLK-L",
        brand: "Rynox Gear",
        basePrice: 6000,
        msrpPrice: 6500,
        taxClassName: "GST 18%",
        variants: [{ id: "v_l", sku: "RYX-JKT-AIR-BLK-L", price: 6000 }],
      },
    ],
    [
      "prod_cramster",
      {
        _id: "prod_cramster",
        sku: "CR-FW-FLUX-MID-10",
        edgistifySku: "CR-FW-FLUX-MID-BK/BK-EB-10",
        brand: "Cramster by Rynox",
        basePrice: 5999,
        taxClassName: "GST 18%",
        variants: [],
      },
    ],
    [
      "prod_axor",
      {
        _id: "prod_axor",
        sku: "AXOR-APEX-M",
        brand: "Axor",
        basePrice: 4000,
        taxClassName: "GST 18%",
        variants: [],
      },
    ],
  ]);
}

describe("edgistify.mapper", () => {
  it("matches Rynox and Cramster aliases accurately without matching other brands", () => {
    expect(isEdgistifyBrand(["Rynox"])).toBe(true);
    expect(isEdgistifyBrand(["Rynox Gear"])).toBe(true);
    expect(isEdgistifyBrand(["Rynox Gears"])).toBe(true);
    expect(isEdgistifyBrand(["rynox-gear"])).toBe(true);
    expect(isEdgistifyBrand(["Cramster"])).toBe(true);
    expect(isEdgistifyBrand(["Cramster by Rynox"])).toBe(true);
    expect(isEdgistifyBrand(["Axor"])).toBe(false);
    expect(isEdgistifyBrand(["SMK"])).toBe(false);
    expect(isEdgistifyBrand(["Rynox Fake Brand"])).toBe(false);
  });

  it("returns null for own-brand-only orders", () => {
    const res = buildCreateOrderPayload({
      order: {
        orderNumber: "S4R-1001",
        paymentMethod: "payu",
        createdAt: new Date("2026-12-26T10:00:00.000Z"),
        shippingAddress: BASE_ADDR,
        items: [{ productId: "prod_axor", sku: "AXOR-APEX-M", name: "Axor Apex", quantity: 1, unitPrice: 4000, taxRate: 18 }],
        pricing: { subtotal: 4000, couponDiscount: 0, shipping: 0, codHandlingFee: 0, total: 4000 },
      },
      productsById: makeProductsMap(),
      config: BASE_CONFIG,
    });
    expect(res).toBeNull();
  });

  it("builds pure Edgistify Prepaid order with edgistifySku override, tax-exclusive basePrice, and MRP", () => {
    const res = buildCreateOrderPayload({
      order: {
        orderNumber: "S4R-1002",
        paymentMethod: "payu",
        customerEmail: "rohan@example.com",
        createdAt: new Date("2026-12-26T10:00:00.000Z"),
        shippingAddress: BASE_ADDR,
        items: [{ productId: "prod_cramster", sku: "CR-FW-FLUX-MID-10", name: "Cramster Flux", quantity: 1, unitPrice: 1180, taxRate: 18 }],
        pricing: { subtotal: 1180, couponDiscount: 0, shipping: 0, codHandlingFee: 0, total: 1180 },
      },
      productsById: makeProductsMap(),
      config: BASE_CONFIG,
    });

    expect(res).not.toBeNull();
    expect(res!.mode).toBe("edgistify");
    expect(res!.payload.paymentMode).toBe("PayU");
    expect(res!.payload.paymentStatus).toBe("Paid");
    expect(res!.payload.CODAmount).toBe(0);
    expect(res!.payload.customerMobile).toBe("9876543210");
    expect(res!.payload.billingAddressCity).toBe("Pune");
    expect(res!.payload.orderSkus[0]).toEqual({
      productSku: "CR-FW-FLUX-MID-BK/BK-EB-10",
      quantity: 1,
      taxRate: 18,
      basePrice: 1000,
      mrp: 5999,
      discount: 0,
    });
    expect(res!.settlement.onlineAllocatedToEdgistify).toBe(1180);
  });

  it("handles pure Edgistify Partial COD with COD handling fee accurately", () => {
    const res = buildCreateOrderPayload({
      order: {
        orderNumber: "S4R-1003",
        paymentMethod: "cod",
        createdAt: new Date("2026-12-26T10:00:00.000Z"),
        shippingAddress: BASE_ADDR,
        items: [{ productId: "prod_rynox", variantId: "v_l", sku: "RYX-JKT-AIR-BLK-L", name: "Rynox Jacket", quantity: 1, unitPrice: 6000, taxRate: 18 }],
        pricing: {
          subtotal: 6000,
          couponDiscount: 0,
          shipping: 0,
          codHandlingFee: 200,
          total: 6200,
          codPartialPaymentAmount: 600,
          codAmountToCollect: 5600,
        },
      },
      productsById: makeProductsMap(),
      config: BASE_CONFIG,
    });

    expect(res!.mode).toBe("edgistify");
    expect(res!.payload.paymentMode).toBe("COD");
    expect(res!.payload.paymentStatus).toBe("Partially Paid");
    expect(res!.payload.otherCharges).toBe(200);
    expect(res!.payload.CODAmount).toBe(5600);
    expect(res!.settlement.onlineAllocatedToEdgistify).toBe(600);
    expect(res!.settlement.internalCodAmount).toBe(0);
  });

  it("splits Mixed Partial COD orders using Option A (Store4Riders-first) with exact totals", () => {
    const res = buildCreateOrderPayload({
      order: {
        orderNumber: "S4R-1004",
        paymentMethod: "cod",
        createdAt: new Date("2026-12-26T10:00:00.000Z"),
        shippingAddress: BASE_ADDR,
        items: [
          { productId: "prod_axor", sku: "AXOR-APEX-M", name: "Axor Helmet", quantity: 1, unitPrice: 4000, taxRate: 18 },
          { productId: "prod_rynox", variantId: "v_l", sku: "RYX-JKT-AIR-BLK-L", name: "Rynox Jacket", quantity: 1, unitPrice: 6000, taxRate: 18 },
        ],
        pricing: {
          subtotal: 10000,
          couponDiscount: 0,
          shipping: 0,
          codHandlingFee: 200,
          total: 10200,
          codPartialPaymentAmount: 1000,
          codAmountToCollect: 9200,
        },
      },
      productsById: makeProductsMap(),
      config: BASE_CONFIG,
    });

    expect(res!.mode).toBe("mixed");
    expect(res!.payload.orderSkus).toHaveLength(1);
    expect(res!.payload.orderSkus[0].productSku).toBe("RYX-JKT-AIR-BLK-L");
    expect(res!.payload.shippingAmount).toBe(0);
    expect(res!.payload.otherCharges).toBe(0);
    expect(res!.payload.CODAmount).toBe(6000);
    expect(res!.settlement.internalCodAmount).toBe(3200);
    expect(res!.settlement.codSentToEdgistify + res!.settlement.internalCodAmount).toBe(9200);
    expect(res!.settlement.onlineAllocatedToEdgistify).toBe(0);
  });

  it("allocates odd coupon rounding remainder to additionalDiscount with zero paisa drift", () => {
    const res = buildCreateOrderPayload({
      order: {
        orderNumber: "S4R-1005",
        paymentMethod: "payu",
        createdAt: new Date("2026-12-26T10:00:00.000Z"),
        shippingAddress: BASE_ADDR,
        items: [{ productId: "prod_rynox", variantId: "v_l", sku: "RYX-JKT-AIR-BLK-L", name: "Rynox Jacket", quantity: 3, unitPrice: 1180, taxRate: 18 }],
        pricing: { subtotal: 3540, couponDiscount: 118, shipping: 0, codHandlingFee: 0, total: 3422 },
      },
      productsById: makeProductsMap(),
      config: BASE_CONFIG,
    });

    // excl. GST: line coupon = 100, qty = 3 -> per-unit 33.33 * 3 = 99.99, residual = 0.01
    expect(res!.payload.orderSkus[0].basePrice).toBe(1000);
    expect(res!.payload.orderSkus[0].discount).toBe(33.33);
    expect(res!.payload.additionalDiscount).toBe(0.01);
  });

  it("always sends shippingAmount: 0 on pure Rynox/Cramster orders and keeps full GST-inclusive price", () => {
    const res = buildCreateOrderPayload({
      order: {
        orderNumber: "S4R-1006",
        paymentMethod: "payu",
        createdAt: new Date("2026-12-26T10:00:00.000Z"),
        shippingAddress: BASE_ADDR,
        items: [{ productId: "prod_rynox", sku: "RYX-JKT-AIR-BLK-L", name: "Rynox Jacket", quantity: 1, unitPrice: 1180, taxRate: 18 }],
        pricing: { subtotal: 1180, couponDiscount: 0, shipping: 99, codHandlingFee: 0, total: 1180 },
      },
      productsById: makeProductsMap(),
      config: { ...BASE_CONFIG, priceIncludesGst: true },
    });

    expect(res!.payload.orderSkus[0].basePrice).toBe(1180);
    expect(res!.payload.shippingAmount).toBe(0);
    expect(res!.settlement.edgShippingAmount).toBe(0);
    expect(res!.settlement.gstBasis).toBe("inclusive");
  });

  it("rejects invalid orderId, dummy mobile numbers, and invalid pincodes", () => {
    expect(() =>
      buildCreateOrderPayload({
        order: {
          orderNumber: "BAD ORDER #1",
          paymentMethod: "payu",
          shippingAddress: BASE_ADDR,
          items: [{ productId: "prod_rynox", sku: "RYX-JKT-AIR-BLK-L", name: "Rynox", quantity: 1, unitPrice: 6000, taxRate: 18 }],
          pricing: { subtotal: 6000, total: 6000 },
        },
        productsById: makeProductsMap(),
        config: BASE_CONFIG,
      })
    ).toThrow(/Invalid Edgistify orderId/i);

    expect(() =>
      buildCreateOrderPayload({
        order: {
          orderNumber: "S4R-1007",
          paymentMethod: "payu",
          shippingAddress: { ...BASE_ADDR, phone: "9999999999" },
          items: [{ productId: "prod_rynox", sku: "RYX-JKT-AIR-BLK-L", name: "Rynox", quantity: 1, unitPrice: 6000, taxRate: 18 }],
          pricing: { subtotal: 6000, total: 6000 },
        },
        productsById: makeProductsMap(),
        config: BASE_CONFIG,
      })
    ).toThrow(/placeholder/i);

    expect(() =>
      buildCreateOrderPayload({
        order: {
          orderNumber: "S4R-1008",
          paymentMethod: "payu",
          shippingAddress: { ...BASE_ADDR, pincode: "1234" },
          items: [{ productId: "prod_rynox", sku: "RYX-JKT-AIR-BLK-L", name: "Rynox", quantity: 1, unitPrice: 6000, taxRate: 18 }],
          pricing: { subtotal: 6000, total: 6000 },
        },
        productsById: makeProductsMap(),
        config: BASE_CONFIG,
      })
    ).toThrow(/pincode/i);
  });

  it("uses submittedItems snapshot for cancel/return even after store SKU renames and enforces remaining qty", () => {
    const snapshot = [
      {
        productId: "prod_rynox",
        productSku: "OLD-EDG-SKU",
        storeSku: "NEW-STORE-SKU",
        name: "Rynox Jacket",
        quantity: 2,
        cancelledQty: 1,
        returnedQty: 0,
        unitPrice: 6000,
        basePrice: 5084.75,
        mrp: 6500,
        taxRate: 18,
        discount: 0,
      },
    ];

    const cancelPayload = buildCancelOrderPayload(
      "S4R-1009",
      snapshot,
      [{ sku: "NEW-STORE-SKU", quantity: 1 }],
      "Customer changed mind"
    );
    expect(cancelPayload.payload.cancelledSkus[0].productSku).toBe("OLD-EDG-SKU");

    expect(() =>
      buildCancelOrderPayload("S4R-1009", snapshot, [{ sku: "NEW-STORE-SKU", quantity: 2 }], "Too many")
    ).toThrow(/only 1 remaining/i);

    const returnPayload = buildReturnOrderPayload(
      "S4R-1009",
      snapshot,
      [{ productId: "prod_rynox", quantity: 1 }],
      "Size too small"
    );
    expect(returnPayload.payload.returnSkus[0]).toEqual({
      productSku: "OLD-EDG-SKU",
      quantity: 1,
      returnReason: "Size too small",
    });

    expect(() =>
      buildReturnOrderPayload("S4R-1009", snapshot, [{ productId: "prod_rynox", quantity: 1 }], "   ")
    ).toThrow(/reason is required/i);

    expect(computePostActionSyncStatus(snapshot)).toBe("partially_cancelled");
    expect(computePostActionSyncStatus([{ ...snapshot[0], cancelledQty: 2 }])).toBe("cancelled");
    expect(computePostActionSyncStatus([{ ...snapshot[0], cancelledQty: 0, returnedQty: 1 }])).toBe("partially_returned");
    expect(computePostActionSyncStatus([{ ...snapshot[0], cancelledQty: 0, returnedQty: 2 }])).toBe("returned");
    expect(isOrderAlreadyExistsMessage("Order Already Exists!")).toBe(true);
    expect(isOrderAlreadyExistsMessage(undefined)).toBe(false);
  });

  it("handles guest orders using guestEmail and omits customerEmail when blank", () => {
    const withGuestEmail = buildCreateOrderPayload({
      order: {
        orderNumber: "S4R-GUEST-1",
        userId: undefined,
        guestEmail: "guest@example.com",
        paymentMethod: "cod",
        createdAt: new Date("2026-12-26T10:00:00.000Z"),
        shippingAddress: BASE_ADDR,
        items: [{ productId: "prod_rynox", sku: "RYX-JKT-AIR-BLK-L", name: "Rynox Jacket", quantity: 1, unitPrice: 6000, taxRate: 18 }],
        pricing: { subtotal: 6000, couponDiscount: 0, shipping: 0, codHandlingFee: 0, total: 6000, codAmountToCollect: 6000 },
      },
      productsById: makeProductsMap(),
      config: { ...BASE_CONFIG, priceIncludesGst: true },
    });
    expect(withGuestEmail!.payload.customerEmail).toBe("guest@example.com");

    const withoutAnyEmail = buildCreateOrderPayload({
      order: {
        orderNumber: "S4R-GUEST-2",
        userId: undefined,
        paymentMethod: "cod",
        createdAt: new Date("2026-12-26T10:00:00.000Z"),
        shippingAddress: BASE_ADDR,
        items: [{ productId: "prod_rynox", sku: "RYX-JKT-AIR-BLK-L", name: "Rynox Jacket", quantity: 1, unitPrice: 6000, taxRate: 18 }],
        pricing: { subtotal: 6000, couponDiscount: 0, shipping: 0, codHandlingFee: 0, total: 6000, codAmountToCollect: 6000 },
      },
      productsById: makeProductsMap(),
      config: { ...BASE_CONFIG, priceIncludesGst: true },
    });
    expect(withoutAnyEmail!.payload).not.toHaveProperty("customerEmail");
  });

  it("splits brand lookup when brand is resolved via BrandModel brandId reference", () => {
    const products = new Map<string, any>([
      ["p1", { _id: "p1", brandId: "b_rynox" }],
      ["p2", { _id: "p2", brandId: "b_axor" }],
    ]);
    const brands = new Map<string, { name: string; slug: string }>([
      ["b_rynox", { name: "Rynox Gear", slug: "rynox-gear" }],
      ["b_axor", { name: "Axor", slug: "axor" }],
    ]);
    const split = splitOrderItemsByBrand(
      [{ productId: "p1" }, { productId: "p2" }],
      products,
      brands
    );
    expect(split.mode).toBe("mixed");
    expect(split.edgItems).toHaveLength(1);
    expect(split.ownItems).toHaveLength(1);
  });
});
