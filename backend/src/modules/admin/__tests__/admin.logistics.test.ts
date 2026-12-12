import { describe, it, expect, vi, beforeEach } from "vitest";
import { AdminService } from "../admin.service";
import { OrderModel } from "../../order/order.model";
import { ShipmentModel } from "../../shipping/shipment.model";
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
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(0);

    const result = await AdminService.getLogisticsDashboardStats();

    // Verify countDocuments was called strictly with confirmed & processing for packing pipeline
    expect(OrderModel.countDocuments).toHaveBeenCalledWith({
      status: { $in: ["confirmed", "processing"] },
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

    // Verify NEW ("To Pack") query excludes unpaid/non-NEW order IDs via _id: { $nin: [...] }
    expect(mockFind).toHaveBeenCalledWith({
      $and: [
        { status: { $in: ["confirmed", "processing"] } },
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
});
