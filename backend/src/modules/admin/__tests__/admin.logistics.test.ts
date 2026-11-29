import { describe, it, expect, vi, beforeEach } from "vitest";
import { AdminService } from "../admin.service";
import { OrderModel } from "../../order/order.model";
import { ShipmentModel } from "../../shipping/shipment.model";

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
  });

  it("excludes pending_payment, failed, and cancelled orders from default ALL logistics view", async () => {
    const mockFind = vi.fn().mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(0);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    } as any);

    await AdminService.getLogisticsDashboardStats({ status: "ALL" });

    // Verify 24-hour intake orders query excludes failed, pending_payment, cancelled
    expect(mockFind).toHaveBeenCalledWith(
      expect.objectContaining({
        status: { $nin: ["failed", "pending_payment", "cancelled"] },
      })
    );
  });

  it("does NOT count pending_payment in pendingPackingTotal", async () => {
    const mockFind = vi.fn().mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(5);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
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
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      })
      .mockReturnValueOnce({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([unpaidOrder]),
      });

    vi.mocked(OrderModel.find).mockImplementation(mockFind);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(1);
    vi.mocked(ShipmentModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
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
});
