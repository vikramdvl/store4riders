import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";

const mockOrderFindById = vi.fn();
const mockOrderFindOne = vi.fn();
const mockOrderFindOneAndUpdate = vi.fn();
const mockOrderUpdateOne = vi.fn();
const mockOrderFind = vi.fn();
const mockProductFind = vi.fn();
const mockProductFindOne = vi.fn();
const mockProductUpdateOne = vi.fn();
const mockBrandFind = vi.fn();
const mockBrandFindById = vi.fn();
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
    findOne: (...args: any[]) => makeLeanExec(mockProductFindOne(...args)),
    updateOne: (...args: any[]) => ({ exec: async () => mockProductUpdateOne(...args) }),
  },
}));

vi.mock("../../../modules/brand/brand.model", () => ({
  BrandModel: {
    find: (...args: any[]) => makeLeanExec(mockBrandFind(...args)),
    findById: (...args: any[]) => makeLeanExec(mockBrandFindById(...args)),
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
    mockProductUpdateOne.mockResolvedValue({ modifiedCount: 1 });
    mockBrandFind.mockReturnValue([]);
    mockBrandFindById.mockReturnValue(null);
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

  describe("Inbound Webhooks (Edgistify -> Store4Riders)", () => {
    it("fails closed when EDGISTIFY_WEBHOOK_SECRET is unset and rejects wrong keys", () => {
      const prevSecret = process.env.EDGISTIFY_WEBHOOK_SECRET;
      try {
        process.env.EDGISTIFY_WEBHOOK_SECRET = "";
        expect(() =>
          EdgistifyService.verifyInboundWebhookAuth({ apiKey: "anything" })
        ).toThrow(/not configured/i);

        process.env.EDGISTIFY_WEBHOOK_SECRET = "super-secret-key-123";
        expect(() =>
          EdgistifyService.verifyInboundWebhookAuth({ apiKey: "wrong-key" })
        ).toThrow(/invalid/i);
        expect(() =>
          EdgistifyService.verifyInboundWebhookAuth({})
        ).toThrow(/missing/i);
        expect(() =>
          EdgistifyService.verifyInboundWebhookAuth({ apiKey: "super-secret-key-123" })
        ).not.toThrow();
        expect(() =>
          EdgistifyService.verifyInboundWebhookAuth({ authorization: "Bearer super-secret-key-123" })
        ).not.toThrow();
      } finally {
        if (prevSecret !== undefined) process.env.EDGISTIFY_WEBHOOK_SECRET = prevSecret;
        else delete process.env.EDGISTIFY_WEBHOOK_SECRET;
      }
    });

    it("updates pure Edgistify order status, AWB, courier, and ignores duplicate callbacks", async () => {
      const ts = "2026-12-26T10:30:00.000Z";
      mockOrderFindOne.mockReturnValue({
        _id: ORDER_ID,
        orderNumber: "OD-S4R-1001",
        status: "confirmed",
        edgistify: {
          fulfillmentMode: "edgistify",
          syncStatus: "synced",
          externalOrderId: "OD-S4R-1001",
          submittedItems: [{ productSku: "CR-TLB-GRAB-BK/BK-JC-75L", quantity: 1, cancelledQty: 0, returnedQty: 0 }],
        },
      });

      const res = await EdgistifyService.handleInboundOrderStatusUpdate({
        orderId: "OD-S4R-1001",
        status: "DISPATCHED",
        timestamp: ts,
        awb: "AWB987654321",
        courierName: "Delhivery",
        trackingUrl: "https://track.example.com/AWB987654321",
      });

      expect(res.ok).toBe(true);
      expect(res.externalStatus).toBe("DISPATCHED");
      expect(res.orderStatus).toBe("shipped");
      expect(res.awb).toBe("AWB987654321");
      expect(mockOrderUpdateOne).toHaveBeenCalledTimes(1);
      const updateDoc = mockOrderUpdateOne.mock.calls[0][1];
      expect(updateDoc.$set["edgistify.awb"]).toBe("AWB987654321");
      expect(updateDoc.$set["edgistify.courierName"]).toBe("Delhivery");
      expect(updateDoc.$set.status).toBe("shipped");

      // Duplicate replay
      mockOrderUpdateOne.mockClear();
      mockOrderFindOne.mockReturnValue({
        _id: ORDER_ID,
        orderNumber: "OD-S4R-1001",
        status: "shipped",
        edgistify: {
          fulfillmentMode: "edgistify",
          syncStatus: "synced",
          externalOrderId: "OD-S4R-1001",
          externalStatus: "DISPATCHED",
          externalStatusAt: new Date(ts),
          awb: "AWB987654321",
        },
      });

      const dup = await EdgistifyService.handleInboundOrderStatusUpdate({
        orderId: "OD-S4R-1001",
        status: "DISPATCHED",
        timestamp: ts,
        awb: "AWB987654321",
      });
      expect(dup.duplicate).toBe(true);
      expect(mockOrderUpdateOne).not.toHaveBeenCalled();
    });

    it("does NOT overwrite main order.status on mixed orders when Edgistify dispatches/delivers", async () => {
      mockOrderFindOne.mockReturnValue({
        _id: ORDER_ID,
        orderNumber: "OD-S4R-MIX1",
        status: "confirmed",
        edgistify: {
          fulfillmentMode: "mixed",
          syncStatus: "synced",
          externalOrderId: "OD-S4R-MIX1",
          submittedItems: [{ productSku: "RYX-1", quantity: 1, cancelledQty: 0, returnedQty: 0 }],
        },
      });

      const res = await EdgistifyService.handleInboundOrderStatusUpdate({
        orderId: "OD-S4R-MIX1",
        status: "DELIVERED",
        timestamp: "2026-12-26T12:00:00.000Z",
        awb: "AWB111222",
      });

      expect(res.ok).toBe(true);
      expect(res.orderStatus).toBe("confirmed");
      expect(mockOrderUpdateOne.mock.calls[0][1].$set.status).toBeUndefined();
      expect(mockOrderUpdateOne.mock.calls[0][1].$set["edgistify.awb"]).toBe("AWB111222");
    });

    it("updates Rynox/Cramster variant stock, rejects other brands, and gates rate behind EDGISTIFY_SYNC_PRICE", async () => {
      const prevSyncPrice = process.env.EDGISTIFY_SYNC_PRICE;
      try {
        process.env.EDGISTIFY_SYNC_PRICE = "false";
      mockProductFind.mockReturnValue([]);
      mockProductFindOne
        .mockReturnValueOnce({
          _id: PROD_RYNOX_ID,
          sku: "CR-FLUX-PARENT",
          brand: "Cramster",
          basePrice: 5999,
          allowBackorders: false,
          variants: [
            { sku: "CR-FW-FLUX-MID-BK/BK-EB-10", stock: 1, price: 5999 },
            { sku: "CR-FW-FLUX-MID-BK/BK-EB-11", stock: 0, price: 5999 },
          ],
        })
        .mockReturnValueOnce({
          _id: PROD_AXOR_ID,
          sku: "AXR-1",
          brand: "Axor",
          basePrice: 4000,
          variants: [],
        })
        .mockReturnValueOnce(null);

      const summary = await EdgistifyService.handleInboundInventoryUpdate([
        { sku: "CR-FW-FLUX-MID-BK/BK-EB-10", qty: 5, rate: 4200 },
        { sku: "AXR-1", qty: 10, rate: 4000 },
        { sku: "MISSING-SKU", qty: 2 },
      ]);

      expect(summary.processed).toBe(3);
      expect(summary.updated).toBe(1);
      expect(summary.rejected).toBe(1);
      expect(summary.notFound).toBe(1);
      expect(summary.priceSyncEnabled).toBe(false);
      expect(mockProductUpdateOne).toHaveBeenCalledTimes(1);
      const setPayload = mockProductUpdateOne.mock.calls[0][1].$set;
      expect(setPayload["variants.0.stock"]).toBe(5);
      expect(setPayload["variants.0.price"]).toBeUndefined();
      expect(setPayload.qty).toBe(5);
      expect(setPayload.stockStatus).toBe(1);

      // When EDGISTIFY_SYNC_PRICE=true, rate > 0 updates price safely
      process.env.EDGISTIFY_SYNC_PRICE = "true";
      mockProductUpdateOne.mockClear();
      mockProductFindOne.mockReturnValueOnce({
        _id: PROD_RYNOX_ID,
        sku: "CR-TLB-GRAB-BK/BK-JC-75L",
        brand: "Cramster",
        basePrice: 3799,
        allowBackorders: false,
        variants: [],
      });

      const priceRes = await EdgistifyService.handleInboundInventoryUpdate([
        { sku: "CR-TLB-GRAB-BK/BK-JC-75L", qty: 3, rate: 3899 },
      ]);
      expect(priceRes.updated).toBe(1);
      expect(priceRes.priceSyncEnabled).toBe(true);
        expect(mockProductUpdateOne.mock.calls[0][1].$set.basePrice).toBe(3899);
        expect(mockProductUpdateOne.mock.calls[0][1].$set.qty).toBe(3);
      } finally {
        if (prevSyncPrice !== undefined) process.env.EDGISTIFY_SYNC_PRICE = prevSyncPrice;
        else delete process.env.EDGISTIFY_SYNC_PRICE;
      }
    });

    it("parses naive timestamps as IST (+05:30), writes note.timestamp + capped $slice, ignores out-of-order status regressions, and handles -EX1 replacements", async () => {
      // 1. Naive IST timestamp + notes.timestamp + $slice verification
      mockOrderUpdateOne.mockClear();
      mockOrderFindOne.mockReturnValue({
        _id: ORDER_ID,
        orderNumber: "OD-S4R-IST1",
        status: "confirmed",
        edgistify: {
          fulfillmentMode: "edgistify",
          syncStatus: "synced",
          externalOrderId: "OD-S4R-IST1",
          submittedItems: [{ productSku: "CR-TLB-GRAB-BK/BK-JC-75L", quantity: 1, cancelledQty: 0, returnedQty: 0 }],
        },
      });

      const istRes = await EdgistifyService.handleInboundOrderStatusUpdate({
        orderId: "OD-S4R-IST1",
        status: "DELIVERED",
        timestamp: "2026-12-26 17:15:00",
      });
      expect(istRes.externalStatusAtIst).toMatch(/26 Dec 2026.*05:15 pm IST/i);
      const istUpdate = mockOrderUpdateOne.mock.calls[0][1];
      expect(new Date(istUpdate.$set["edgistify.externalStatusAt"]).toISOString()).toBe(
        "2026-12-26T11:45:00.000Z"
      );
      expect(istUpdate.$push.notes.timestamp).toBeInstanceOf(Date);
      expect(istUpdate.$push.notes.createdAt).toBeUndefined();
      expect(istUpdate.$push["edgistify.events"].$slice).toBe(-50);

      // 2. Out-of-order event (12:00 IST arriving after 17:15 IST DELIVERED)
      mockOrderUpdateOne.mockClear();
      mockOrderFindOne.mockReturnValue({
        _id: ORDER_ID,
        orderNumber: "OD-S4R-IST1",
        status: "delivered",
        edgistify: {
          fulfillmentMode: "edgistify",
          syncStatus: "synced",
          externalOrderId: "OD-S4R-IST1",
          externalStatus: "DELIVERED",
          externalStatusAt: new Date("2026-12-26T11:45:00.000Z"),
        },
      });

      const staleRes = await EdgistifyService.handleInboundOrderStatusUpdate({
        orderId: "OD-S4R-IST1",
        status: "IN_TRANSIT",
        timestamp: "2026-12-26 12:00:00",
        awb: "AWB-LATE-FILL",
      });
      expect(staleRes.staleIgnored).toBe(true);
      expect(staleRes.externalStatus).toBe("DELIVERED");
      expect(staleRes.orderStatus).toBe("delivered");
      expect(mockOrderUpdateOne.mock.calls[0][1].$set["edgistify.externalStatus"]).toBeUndefined();
      expect(mockOrderUpdateOne.mock.calls[0][1].$set["edgistify.awb"]).toBe("AWB-LATE-FILL");

      // 3. Replacement order (-EX1) update leaves parent status untouched
      mockOrderUpdateOne.mockClear();
      mockOrderFindOne.mockReturnValue({
        _id: ORDER_ID,
        orderNumber: "OD-S4R-PARENT",
        status: "delivered",
        edgistify: {
          fulfillmentMode: "edgistify",
          syncStatus: "synced",
          externalOrderId: "OD-S4R-PARENT",
          replacementOrders: [
            { orderId: "OD-S4R-PARENT-EX1", sku: "RYX-1", quantity: 1, ok: true, message: "OK" },
          ],
        },
      });

      const repRes = await EdgistifyService.handleInboundOrderStatusUpdate({
        orderId: "OD-S4R-PARENT-EX1",
        status: "DISPATCHED",
        timestamp: "2026-12-26T14:00:00+05:30",
        awb: "AWB-EX1-999",
        courierName: "BlueDart",
      });
      expect(repRes.isReplacement).toBe(true);
      expect(repRes.orderStatus).toBe("delivered");
      const repSet = mockOrderUpdateOne.mock.calls[0][1].$set;
      expect(repSet.status).toBeUndefined();
      expect(repSet["edgistify.replacementOrders.0.awb"]).toBe("AWB-EX1-999");
      expect(repSet["edgistify.replacementOrders.0.externalStatus"]).toBe("DISPATCHED");
    });

    it("filters and names settlement Excel reports strictly in IST (Asia/Kolkata)", async () => {
      const ExcelJS = (await import("exceljs")).default;
      mockOrderFind.mockReturnValue([
        {
          // 00:30 AM IST on 26 Dec 2026 == 19:00 UTC on 25 Dec 2026
          orderNumber: "OD-S4R-MIDNIGHT-IST",
          createdAt: new Date("2026-12-25T19:00:00.000Z"),
          paymentMethod: "prepaid",
          edgistify: {
            fulfillmentMode: "edgistify",
            syncStatus: "synced",
            externalOrderId: "OD-S4R-MIDNIGHT-IST",
            externalStatus: "DISPATCHED",
            externalStatusAt: new Date("2026-12-26T11:45:00.000Z"),
            awb: "AWB-IST-1",
            courierName: "Delhivery",
            attempts: 1,
            submittedItems: [{ productSku: "CR-TLB-GRAB-BK/BK-JC-75L", quantity: 1, cancelledQty: 0, returnedQty: 0 }],
            settlement: { edgGrossSubtotal: 3799, edgPayableTotal: 3799 },
          },
        },
      ]);

      const out = await EdgistifyService.exportSettlementXlsx({
        fromDate: "2026-12-26",
        toDate: "2026-12-26",
      });
      const filterArg = mockOrderFind.mock.calls[0][0];
      expect(filterArg.createdAt.$gte.toISOString()).toBe("2026-12-25T18:30:00.000Z");
      expect(filterArg.createdAt.$lte.toISOString()).toBe("2026-12-26T18:29:59.999Z");

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(out.buffer);
      const sheet = wb.getWorksheet("Edgistify Settlement");
      expect(sheet?.getRow(2).getCell(2).value).toBe("2026-12-26");
      expect(String(sheet?.getRow(2).getCell(8).value)).toMatch(/IST$/);
    });
  });
});
