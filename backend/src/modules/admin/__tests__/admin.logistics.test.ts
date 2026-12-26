import { describe, it, expect, vi, beforeEach } from "vitest";
import { AdminService } from "../admin.service";
import { OrderModel } from "../../order/order.model";
import { ShipmentModel } from "../../shipping/shipment.model";
import { ShippingTrackingEventModel } from "../../shipping/models/shipping-tracking-event.model";
import { PaymentModel } from "../../payment/payment.model";

vi.mock("../../order/order.model", () => ({
  OrderModel: {
    find: vi.fn(),
    countDocuments: vi.fn(),
  },
}));

vi.mock("../../shipping/shipment.model", () => ({
  ShipmentModel: {
    find: vi.fn(),
    countDocuments: vi.fn(),
  },
}));

vi.mock("../../shipping/models/shipping-tracking-event.model", () => ({
  ShippingTrackingEventModel: {
    find: vi.fn(),
  },
}));

vi.mock("../../payment/payment.model", () => ({
  PaymentModel: {
    find: vi.fn(),
  },
}));

vi.mock("../../../core/cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(true),
}));

vi.mock("../../../core/search/meilisearch", () => ({
  indexProduct: vi.fn(),
  removeProductFromIndex: vi.fn(),
}));

describe("AdminService - Logistics Dashboard Unpaid Order Guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(PaymentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);
    vi.mocked(ShippingTrackingEventModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);
  });

  it("excludes pending_payment, failed, and cancelled orders from default ALL logistics view", async () => {
    const mockFind = vi.fn().mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(0);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);

    await AdminService.getLogisticsDashboardStats({ status: "ALL" });

    // Verify 24-hour intake orders query excludes failed, pending_payment, cancelled, refunded, returned
    expect(mockFind).toHaveBeenCalledWith(
      expect.objectContaining({
        status: { $nin: ["failed", "pending_payment", "cancelled", "refunded", "returned"] },
      })
    );
  });

  it("does NOT count pending_payment in pendingPackingTotal", async () => {
    const mockFind = vi.fn().mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(5);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(0);

    const result = await AdminService.getLogisticsDashboardStats();

    // Verify countDocuments was called strictly with confirmed & processing (excluding pure Edgistify) for packing pipeline
    expect(OrderModel.countDocuments).toHaveBeenCalledWith({
      status: { $in: ["confirmed", "processing"] },
      "edgistify.fulfillmentMode": { $ne: "edgistify" },
    });
    expect(result.overallPipeline.pendingPackingTotal).toBe(5);
  });

  it("maps status: pending_payment to fulfillmentStatus: ISSUE (never NEW) and paymentStatus: pending", async () => {
    const unpaidOrder = {
      _id: "ord_unpaid_1",
      orderNumber: "OD-UNPAID-1",
      createdAt: new Date(),
      status: "pending_payment",
      paymentMethod: "payu",
      shippingAddress: { fullName: "Test Rider", phone: "9876543210" },
      pricing: { total: 4500 },
      items: [{ name: "Gloves", sku: "GLV-1", quantity: 1, unitPrice: 4500 }],
    };

    const mockFind = vi.fn()
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      })
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([unpaidOrder]),
      })
      .mockReturnValueOnce({
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(1);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(0);

    const result = await AdminService.getLogisticsDashboardStats({ search: "OD-UNPAID-1" });

    expect(result.orders).toHaveLength(1);
    const order = result.orders[0];
    expect(order.fulfillmentStatus).toBe("ISSUE"); // MUST NOT be "NEW"
    expect(order.paymentStatus).toBe("pending"); // MUST be "pending"
  });

  it("forces fulfillmentStatus: ISSUE and paymentStatus: pending when PaymentModel has no captured payment even if order.status is confirmed", async () => {
    const confirmedButUnpaidOrder = {
      _id: "ord_gateway_pending_1",
      orderNumber: "OD-S4R-2611100020",
      createdAt: new Date(),
      status: "confirmed",
      paymentMethod: "payu",
      shippingAddress: { fullName: "Test", phone: "9876543210" },
      pricing: { total: 1 },
      items: [{ name: "Test Item", sku: "TST-1", quantity: 1, unitPrice: 1 }],
    };

    const mockFind = vi.fn()
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      })
      .mockReturnValueOnce({
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([confirmedButUnpaidOrder]),
      })
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([confirmedButUnpaidOrder]),
      });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(1);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(0);
    vi.mocked(PaymentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([{ orderId: "ord_gateway_pending_1", status: "created" }]),
    } as any);

    const result = await AdminService.getLogisticsDashboardStats({ status: "NEW" });

    // Verify NEW ("To Pack") query excludes pure Edgistify and unpaid/non-NEW order IDs via _id: { $nin: [...] }
    expect(mockFind).toHaveBeenCalledWith({
      $and: [
        {
          status: { $in: ["confirmed", "processing"] },
          "edgistify.fulfillmentMode": { $ne: "edgistify" },
        },
        { _id: { $nin: ["ord_gateway_pending_1"] } },
      ],
    });
    expect(result.orders).toHaveLength(1);
    expect(result.orders[0].fulfillmentStatus).toBe("ISSUE");
    expect(result.orders[0].paymentStatus).toBe("pending");
  });

  it("allows confirmed pure COD orders (no PaymentModel record) and captured Prepaid orders as NEW", async () => {
    const pureCodOrder = {
      _id: "ord_pure_cod",
      orderNumber: "OD-COD-1",
      createdAt: new Date(),
      status: "confirmed",
      paymentMethod: "cod",
      shippingAddress: { fullName: "COD Rider", phone: "9876543210" },
      pricing: { total: 3000, codAmountToCollect: 3000 },
      items: [{ name: "Helmet", sku: "HLM-1", quantity: 1, unitPrice: 3000 }],
    };
    const capturedPrepaidOrder = {
      _id: "ord_paid_ok",
      orderNumber: "OD-PAID-1",
      createdAt: new Date(),
      status: "confirmed",
      paymentMethod: "payu",
      shippingAddress: { fullName: "Prepaid Rider", phone: "9876543210" },
      pricing: { total: 4500 },
      items: [{ name: "Jacket", sku: "JKT-1", quantity: 1, unitPrice: 4500 }],
    };

    const mockFind = vi.fn()
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      })
      .mockReturnValueOnce({
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([pureCodOrder, capturedPrepaidOrder]),
      })
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([pureCodOrder, capturedPrepaidOrder]),
      });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(2);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(0);
    vi.mocked(PaymentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([{ orderId: "ord_paid_ok", status: "captured" }]),
    } as any);

    const result = await AdminService.getLogisticsDashboardStats({ status: "NEW" });

    expect(result.orders).toHaveLength(2);
    expect(result.orders[0].fulfillmentStatus).toBe("NEW");
    expect(result.orders[0].paymentStatus).toBe("cod");
    expect(result.orders[1].fulfillmentStatus).toBe("NEW");
    expect(result.orders[1].paymentStatus).toBe("paid");
  });

  it("maps an order with a CANCELLED shipment back to fulfillmentStatus: NEW so it can be re-packed", async () => {
    const orderWithCancelledShipment = {
      _id: "ord_cxl_ship_1",
      orderNumber: "OD-S4R-CXL-1",
      createdAt: new Date(),
      status: "confirmed",
      paymentMethod: "cod",
      shippingAddress: { fullName: "Rider", phone: "9876543210" },
      pricing: { total: 2500 },
      items: [{ name: "Helmet", sku: "HLM-1", quantity: 1, unitPrice: 2500 }],
    };

    const mockFind = vi.fn()
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      })
      .mockReturnValueOnce({
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([orderWithCancelledShipment]),
      })
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([orderWithCancelledShipment]),
      });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(1);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([
        {
          _id: "ship_cxl_1",
          orderId: "ord_cxl_ship_1",
          provider: "shiprocket",
          status: "CANCELLED",
          awb: "AWB_OLD_1",
        },
      ]),
    } as any);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(0);

    const result = await AdminService.getLogisticsDashboardStats({ status: "NEW" });

    expect(result.orders).toHaveLength(1);
    expect(result.orders[0].fulfillmentStatus).toBe("NEW");
    expect(result.orders[0].shipment?.status).toBe("CANCELLED");
  });

  it("auto-syncs SHIPMENT_CREATED Shiprocket shipments without AWB when loading logistics", async () => {
    const packedOrder = {
      _id: "ord_auto_awb_1",
      orderNumber: "OD-AUTO-AWB-1",
      createdAt: new Date(),
      status: "packed",
      paymentMethod: "payu",
      shippingAddress: { fullName: "Rider", phone: "9876543210" },
      pricing: { total: 4500 },
      items: [{ name: "Helmet", sku: "HLM-1", quantity: 1, unitPrice: 4500 }],
    };

    const mockFind = vi.fn()
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      })
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([packedOrder]),
      })
      .mockReturnValue({
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(1);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([
        {
          _id: "ship_auto_awb_1",
          orderId: "ord_auto_awb_1",
          provider: "shiprocket",
          status: "SHIPMENT_CREATED",
        },
      ]),
    } as any);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(0);

    const { ShipmentService } = await import("../../shipping/shipment.service");
    const syncSpy = vi.spyOn(ShipmentService, "syncTracking").mockResolvedValue({
      _id: "ship_auto_awb_1",
      orderId: "ord_auto_awb_1",
      provider: "shiprocket",
      status: "AWB_ASSIGNED",
      awb: "SR_AUTO_AWB_777",
      courierName: "Delhivery Air",
    });

    try {
      const result = await AdminService.getLogisticsDashboardStats({ status: "PACKED" });
      expect(syncSpy).toHaveBeenCalledWith("ship_auto_awb_1");
      expect(result.orders[0].shipment?.awb).toBe("SR_AUTO_AWB_777");
      expect(result.orders[0].shipment?.status).toBe("AWB_ASSIGNED");
    } finally {
      syncSpy.mockRestore();
    }
  });

  it("prefers active forward shipment over CANCELLED or reverse shipments when an order was re-dispatched", async () => {
    const redispatchedOrder = {
      _id: "ord_redisp_1",
      orderNumber: "OD-REDISP-1",
      createdAt: new Date(),
      status: "packed",
      paymentMethod: "prepaid",
      shippingAddress: { fullName: "Rider", phone: "9876543210" },
      pricing: { total: 4500 },
      items: [{ name: "Helmet", sku: "HLM-1", quantity: 1, unitPrice: 4500 }],
    };

    const mockFind = vi.fn()
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      })
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([redispatchedOrder]),
      })
      .mockReturnValue({
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(1);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([
        {
          _id: "ship_active_sr",
          orderId: "ord_redisp_1",
          provider: "shiprocket",
          shipmentType: "forward",
          status: "AWB_ASSIGNED",
          awb: "SR_ACTIVE_AWB",
          createdAt: new Date("2026-12-18T09:00:00Z"),
        },
        {
          _id: "ship_cxl_dlv",
          orderId: "ord_redisp_1",
          provider: "delhivery",
          shipmentType: "forward",
          status: "CANCELLED",
          awb: "DLV_CXL_AWB",
          createdAt: new Date("2026-12-18T10:00:00Z"),
        },
        {
          _id: "ship_rev_ex",
          orderId: "ord_redisp_1",
          provider: "shiprocket",
          shipmentType: "reverse",
          status: "DELIVERED",
          awb: "SR_REV_AWB",
          createdAt: new Date("2026-12-18T11:00:00Z"),
        },
      ]),
    } as any);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(0);

    const result = await AdminService.getLogisticsDashboardStats({ status: "ALL" });

    expect(result.orders[0].fulfillmentStatus).toBe("PACKED");
    expect(result.orders[0].shipment?.awb).toBe("SR_ACTIVE_AWB");
    expect(result.orders[0].shipment?.provider).toBe("shiprocket");
  });

  it("returns lifetime deliveredTotal matching OrderModel delivered count and scopes counts by IST fromDate/toDate", async () => {
    const mockFind = vi.fn().mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(42);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(3);

    const result = await AdminService.getLogisticsDashboardStats({
      fromDate: "2026-12-01",
      toDate: "2026-12-22",
      status: "DELIVERED",
    });

    const expectedFrom = new Date("2026-12-01T00:00:00.000+05:30");
    const expectedTo = new Date("2026-12-22T23:59:59.999+05:30");

    expect(OrderModel.countDocuments).toHaveBeenCalledWith({
      status: "delivered",
      $or: [
        { deliveredAt: { $gte: expectedFrom, $lte: expectedTo } },
        { deliveredAt: null, updatedAt: { $gte: expectedFrom, $lte: expectedTo } },
      ],
    });
    expect(OrderModel.countDocuments).toHaveBeenCalledWith({
      $or: [{ status: "packed", updatedAt: { $gte: expectedFrom, $lte: expectedTo } }],
    });
    expect(OrderModel.countDocuments).toHaveBeenCalledWith({
      $or: [{ status: "shipped", updatedAt: { $gte: expectedFrom, $lte: expectedTo } }],
    });
    expect(result.overallPipeline.deliveredTotal).toBe(42);
    expect(result.overallPipeline.deliveredTodayTotal).toBe(42);
    expect(result.appliedDateRange).toEqual({
      fromDate: "2026-12-01",
      toDate: "2026-12-22",
    });
  });

  it("shows a shipment created on 23 Dec and picked up on 24 Dec in 24 Dec IN_TRANSIT (both pickupDate and tracking-event fallback)", async () => {
    const mockOrderQuery = vi.fn().mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    });

    vi.mocked(OrderModel.find).mockImplementation(mockOrderQuery);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(2);

    // Shipment A: explicit pickupDate on 24 Dec
    // Shipment B: legacy (no pickupDate), updatedAt drifted to 25 Dec, real PICKED_UP event on 24 Dec
    // Shipment C: picked up on 23 Dec (must NOT appear on 24 Dec even if order.updatedAt bumped)
    const transitShipments = [
      {
        _id: "sh_a",
        orderId: "ord_a",
        status: "IN_TRANSIT",
        pickupDate: new Date("2026-12-24T05:30:00.000Z"), // 11:00 AM IST on 24 Dec
        createdAt: new Date("2026-12-23T06:00:00.000Z"),
        updatedAt: new Date("2026-12-24T12:00:00.000Z"),
      },
      {
        _id: "sh_b",
        orderId: "ord_b",
        status: "IN_TRANSIT",
        createdAt: new Date("2026-12-23T06:00:00.000Z"),
        updatedAt: new Date("2026-12-25T10:00:00.000Z"),
      },
      {
        _id: "sh_c",
        orderId: "ord_c",
        status: "IN_TRANSIT",
        pickupDate: new Date("2026-12-23T08:00:00.000Z"), // 1:30 PM IST on 23 Dec
        createdAt: new Date("2026-12-22T06:00:00.000Z"),
        updatedAt: new Date("2026-12-24T14:00:00.000Z"),
      },
    ];

    vi.mocked(ShipmentModel.find).mockImplementation((query: any) => {
      const statuses = query?.status?.$in || [];
      const rows = statuses.includes("PICKED_UP") ? transitShipments : [];
      return {
        select: vi.fn().mockReturnThis(),
        sort: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue(rows),
      } as any;
    });

    vi.mocked(ShippingTrackingEventModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([
        {
          shipmentId: "sh_b",
          internalState: "PICKED_UP",
          eventTimestamp: new Date("2026-12-24T09:00:00.000Z"), // 2:30 PM IST on 24 Dec
        },
      ]),
    } as any);

    await AdminService.getLogisticsDashboardStats({
      fromDate: "2026-12-24",
      toDate: "2026-12-24",
      status: "IN_TRANSIT",
    });

    const expectedFrom = new Date("2026-12-24T00:00:00.000+05:30");
    const expectedTo = new Date("2026-12-24T23:59:59.999+05:30");

    // Matched order IDs include ord_a (pickupDate 24 Dec) and ord_b (event 24 Dec), NOT ord_c (picked up 23 Dec)
    // And all 3 shipment order IDs are excluded from the manual order.updatedAt fallback so ord_c cannot leak!
    expect(OrderModel.countDocuments).toHaveBeenCalledWith({
      $or: [
        {
          status: "shipped",
          updatedAt: { $gte: expectedFrom, $lte: expectedTo },
          _id: { $nin: ["ord_a", "ord_b", "ord_c"] },
        },
        {
          _id: { $in: ["ord_a", "ord_b"] },
        },
      ],
    });
  });
});
