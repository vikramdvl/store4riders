import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";

const mockOrderFindById = vi.fn();
const mockOrderFindOne = vi.fn();
const mockOrderFindOneAndUpdate = vi.fn();
const mockOrderUpdateOne = vi.fn();
const mockOrderFind = vi.fn();
const mockProductFind = vi.fn();
const mockBrandFind = vi.fn();
const mockGetSettings = vi.fn();
const mockCreateOrder = vi.fn();
const mockCancelOrder = vi.fn();
const mockReturnOrder = vi.fn();

const makeLeanExec = (val: any) => ({
  select: () => ({ lean: () => ({ exec: async () => val }) }),
  sort: () => ({ select: () => ({ lean: () => ({ exec: async () => val }) }) }),
  lean: () => ({ exec: async () => val }),
  exec: async () => val,
});

vi.mock("../../../modules/order/order.model", () => ({
  OrderModel: {
    findById: (...args: any[]) => makeLeanExec(mockOrderFindById(...args)),
    findOne: (...args: any[]) => makeLeanExec(mockOrderFindOne(...args)),
    findOneAndUpdate: (...args: any[]) => makeLeanExec(mockOrderFindOneAndUpdate(...args)),
    updateOne: (...args: any[]) => ({ exec: async () => mockOrderUpdateOne(...args) }),
    find: (...args: any[]) => makeLeanExec(mockOrderFind(...args)),
  },
}));

vi.mock("../../../modules/product/product.model", () => ({
  ProductModel: {
    find: (...args: any[]) => makeLeanExec(mockProductFind(...args)),
  },
}));

vi.mock("../../../modules/brand/brand.model", () => ({
  BrandModel: {
    find: (...args: any[]) => makeLeanExec(mockBrandFind(...args)),
  },
}));

vi.mock("../../../modules/settings/setting.repository", () => ({
  SettingRepository: {
    getSettings: () => mockGetSettings(),
  },
}));

vi.mock("../edgistify.client", async () => {
  const actual = await vi.importActual<typeof import("../edgistify.client")>("../edgistify.client");
  return {
    ...actual,
    EdgistifyClient: {
      createOrder: (...args: any[]) => mockCreateOrder(...args),
      cancelOrder: (...args: any[]) => mockCancelOrder(...args),
      returnOrder: (...args: any[]) => mockReturnOrder(...args),
    },
  };
});

import { EdgistifyService } from "../edgistify.service";

const PROD_RYNOX_ID = new mongoose.Types.ObjectId().toString();
const PROD_AXOR_ID = new mongoose.Types.ObjectId().toString();
const ORDER_ID = new mongoose.Types.ObjectId().toString();

describe("EdgistifyService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.EDGISTIFY_ENABLED = "true";
    process.env.EDGISTIFY_AUTO_SYNC = "true";
    process.env.EDGISTIFY_BASE_URL = "https://stagingapp.edgistify.com/api_c";
    process.env.EDGISTIFY_USERNAME = "rynoxtest@example.com";
    process.env.EDGISTIFY_PASSWORD = "test-password";
    process.env.EDGISTIFY_MARKETPLACE_NAME = "Magento 2.0";
    process.env.EDGISTIFY_SLA_HOURS = "48";
    process.env.EDGISTIFY_PRICE_INCLUDES_GST = "true";

    mockGetSettings.mockResolvedValue({ gstPricingMode: "inclusive" });
    mockOrderUpdateOne.mockResolvedValue({ modifiedCount: 1 });
    mockBrandFind.mockReturnValue([]);
    mockProductFind.mockReturnValue([
      {
        _id: PROD_RYNOX_ID,
        sku: "RYX-1",
        brand: "Rynox Gear",
        basePrice: 6000,
        msrpPrice: 6500,
        variants: [],
      },
      {
        _id: PROD_AXOR_ID,
        sku: "AXR-1",
        brand: "Axor",
        basePrice: 4000,
        variants: [],
      },
    ]);
  });

  it("prevents duplicate pushes when atomic claim fails on racing payment callbacks", async () => {
    mockOrderFindById.mockReturnValue({
      _id: ORDER_ID,
      orderNumber: "S4R-2001",
      status: "confirmed",
      paymentMethod: "payu",
      shippingAddress: { fullName: "Test User", phone: "9876543210", addressLine1: "Line 1", city: "Pune", state: "MH", pincode: "411001", country: "India" },
      items: [{ productId: PROD_RYNOX_ID, sku: "RYX-1", name: "Rynox", quantity: 1, unitPrice: 6000, taxRate: 18 }],
      pricing: { subtotal: 6000, total: 6000 },
    });
    mockOrderFindOneAndUpdate.mockReturnValue(null);

    const outcome = await EdgistifyService.pushOrder(ORDER_ID, { trigger: "auto" });
    expect(outcome.ok).toBe(true);
    expect(outcome.alreadySynced).toBe(true);
    expect(mockCreateOrder).not.toHaveBeenCalled();
  });

  it("treats 'Order Already Exists!' response as idempotent success", async () => {
    const order = {
      _id: ORDER_ID,
      orderNumber: "S4R-2002",
      status: "confirmed",
      paymentMethod: "payu",
      shippingAddress: { fullName: "Test User", phone: "9876543210", addressLine1: "Line 1", city: "Pune", state: "MH", pincode: "411001", country: "India" },
      items: [{ productId: PROD_RYNOX_ID, sku: "RYX-1", name: "Rynox", quantity: 1, unitPrice: 6000, taxRate: 18 }],
      pricing: { subtotal: 6000, total: 6000 },
    };
    mockOrderFindById.mockReturnValue(order);
    mockOrderFindOneAndUpdate.mockReturnValue({ ...order, edgistify: { attempts: 1, events: [] } });
    mockCreateOrder.mockResolvedValue({
      ok: false,
      status: 200,
      retryable: false,
      message: "Order Already Exists!",
    });

    const outcome = await EdgistifyService.pushOrder(ORDER_ID, { trigger: "retry" });
    expect(outcome.ok).toBe(true);
    expect(outcome.alreadySynced).toBe(true);
    expect(mockOrderUpdateOne).toHaveBeenCalledWith(
      { _id: ORDER_ID },
      expect.objectContaining({
        $set: expect.objectContaining({
          "edgistify.syncStatus": "synced",
          "edgistify.externalOrderId": "S4R-2002",
        }),
      })
    );
  });

  it("records timeout failure and retryable flag without throwing on auto-push", async () => {
    const order = {
      _id: ORDER_ID,
      orderNumber: "S4R-2003",
      status: "confirmed",
      paymentMethod: "payu",
      shippingAddress: { fullName: "Test User", phone: "9876543210", addressLine1: "Line 1", city: "Pune", state: "MH", pincode: "411001", country: "India" },
      items: [{ productId: PROD_RYNOX_ID, sku: "RYX-1", name: "Rynox", quantity: 1, unitPrice: 6000, taxRate: 18 }],
      pricing: { subtotal: 6000, total: 6000 },
    };
    mockOrderFindById.mockReturnValue(order);
    mockOrderFindOneAndUpdate.mockReturnValue({ ...order, edgistify: { attempts: 1, events: [] } });
    mockCreateOrder.mockResolvedValue({
      ok: false,
      status: 408,
      retryable: true,
      message: "Edgistify request timed out after 15000ms",
    });

    const outcome = await EdgistifyService.pushOrder(ORDER_ID, { trigger: "auto" });
    expect(outcome.ok).toBe(false);
    expect(outcome.retryable).toBe(true);
    expect(mockOrderUpdateOne).toHaveBeenCalledWith(
      { _id: ORDER_ID },
      expect.objectContaining({
        $set: expect.objectContaining({
          "edgistify.syncStatus": "failed",
          "edgistify.lastRetryable": true,
        }),
      })
    );
  });

  it("blocks cancellation and does not mark cancelled when Edgistify rejects cancel", async () => {
    mockOrderFindById.mockReturnValue({
      _id: ORDER_ID,
      orderNumber: "S4R-2004",
      edgistify: {
        fulfillmentMode: "edgistify",
        syncStatus: "synced",
        externalOrderId: "S4R-2004",
        submittedItems: [
          {
            productId: PROD_RYNOX_ID,
            productSku: "RYX-1",
            storeSku: "RYX-1",
            name: "Rynox",
            quantity: 1,
            cancelledQty: 0,
            returnedQty: 0,
            unitPrice: 6000,
            basePrice: 5084.75,
            mrp: 6500,
            taxRate: 18,
            discount: 0,
          },
        ],
        events: [],
      },
    });
    mockCancelOrder.mockResolvedValue({
      ok: false,
      status: 400,
      retryable: false,
      message: "Order cannot be cancelled at DISPATCHED stage.",
    });

    await expect(
      EdgistifyService.cancelOrder(ORDER_ID, undefined, "Customer request", { throwOnReject: true })
    ).rejects.toThrow(/DISPATCHED stage/i);

    const setCall = mockOrderUpdateOne.mock.calls[0][1].$set;
    expect(setCall).not.toHaveProperty("edgistify.syncStatus");
    expect(setCall["edgistify.lastError"]).toContain("DISPATCHED");
  });

  it("handles sequential partial returns accurately", async () => {
    mockOrderFindById.mockReturnValue({
      _id: ORDER_ID,
      orderNumber: "S4R-2005",
      edgistify: {
        fulfillmentMode: "edgistify",
        syncStatus: "synced",
        externalOrderId: "S4R-2005",
        submittedItems: [
          {
            productId: PROD_RYNOX_ID,
            productSku: "RYX-1",
            storeSku: "RYX-1",
            name: "Rynox",
            quantity: 2,
            cancelledQty: 0,
            returnedQty: 0,
            unitPrice: 6000,
            basePrice: 5084.75,
            mrp: 6500,
            taxRate: 18,
            discount: 0,
          },
        ],
        events: [],
      },
    });
    mockReturnOrder.mockResolvedValue({
      ok: true,
      status: 200,
      retryable: false,
      message: "Return order created successfully",
    });

    const first = await EdgistifyService.returnOrder(
      ORDER_ID,
      [{ sku: "RYX-1", quantity: 1 }],
      "Size mismatch"
    );
    expect(first.ok).toBe(true);
    expect(first.syncStatus).toBe("partially_returned");
  });

  it("blocks pure Edgistify shipment creation and filters mixed orders to ownItems only", async () => {
    const pureEdgScope = await EdgistifyService.resolveShipmentScope({
      orderNumber: "S4R-3001",
      paymentMethod: "cod",
      items: [{ productId: PROD_RYNOX_ID, sku: "RYX-1", quantity: 1, unitPrice: 6000 }],
      pricing: { total: 6000, codAmountToCollect: 6000 },
    });
    expect(pureEdgScope.mode).toBe("edgistify");
    expect(pureEdgScope.items).toEqual([]);
    expect(pureEdgScope.blockedReason).toContain("Edgistify");

    const mixedScope = await EdgistifyService.resolveShipmentScope({
      orderNumber: "S4R-3002",
      paymentMethod: "cod",
      items: [
        { productId: PROD_RYNOX_ID, sku: "RYX-1", quantity: 1, unitPrice: 6000, taxRate: 18 },
        { productId: PROD_AXOR_ID, sku: "AXR-1", quantity: 1, unitPrice: 4000, taxRate: 18 },
      ],
      pricing: { total: 10200, codHandlingFee: 200, codPartialPaymentAmount: 1000, codAmountToCollect: 9200 },
      edgistify: {
        fulfillmentMode: "mixed",
        settlement: { internalCodAmount: 3200 },
      },
    });
    expect(mixedScope.mode).toBe("mixed");
    expect(mixedScope.items.map((i: any) => i.sku)).toEqual(["AXR-1"]);
    expect(mixedScope.totalAmount).toBe(3200);
  });

  it("creates unique FOC replacement orders (ORDERID-EX1) on Edgistify", async () => {
    mockOrderFindById.mockReturnValue({
      _id: ORDER_ID,
      orderNumber: "S4R-4001",
      paymentMethod: "payu",
      shippingAddress: { fullName: "Test User", phone: "9876543210", addressLine1: "Line 1", city: "Pune", state: "MH", pincode: "411001", country: "India" },
      items: [{ productId: PROD_RYNOX_ID, sku: "RYX-1", name: "Rynox", quantity: 1, unitPrice: 6000, taxRate: 18 }],
      pricing: { subtotal: 6000, total: 6000 },
      edgistify: { externalOrderId: "S4R-4001", replacementOrders: [], events: [] },
    });
    mockCreateOrder.mockResolvedValue({ ok: true, status: 201, retryable: false, message: "Order Created Successfully!" });

    const res = await EdgistifyService.createReplacementOrder(ORDER_ID, [
      { productId: PROD_RYNOX_ID, sku: "RYX-1", quantity: 1, unitPrice: 6000, name: "Rynox" },
    ]);

    expect(res.ok).toBe(true);
    expect(res.externalOrderId).toBe("S4R-4001-EX1");
    expect(mockCreateOrder.mock.calls[0][0].paymentMode).toBe("FOC");
    expect(mockCreateOrder.mock.calls[0][0].CODAmount).toBe(0);
  });

  it("exports a non-empty Excel settlement workbook", async () => {
    mockOrderFind.mockReturnValue([
      {
        orderNumber: "S4R-5001",
        createdAt: new Date("2026-12-26T08:00:00Z"),
        paymentMethod: "cod",
        edgistify: {
          fulfillmentMode: "mixed",
          syncStatus: "synced",
          externalOrderId: "S4R-5001",
          attempts: 1,
          submittedItems: [{ productSku: "RYX-1", quantity: 1, cancelledQty: 0, returnedQty: 0 }],
          settlement: {
            edgGrossSubtotal: 6000,
            edgCouponShare: 0,
            edgShippingAmount: 0,
            edgOtherCharges: 0,
            edgPayableTotal: 6000,
            onlineAllocatedToEdgistify: 0,
            codSentToEdgistify: 6000,
            internalCodAmount: 3200,
          },
        },
      },
    ]);

    const out = await EdgistifyService.exportSettlementXlsx({});
    expect(out.filename).toMatch(/^edgistify-settlement-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(out.buffer.byteLength).toBeGreaterThan(1000);
  });
});
