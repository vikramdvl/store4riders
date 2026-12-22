import { describe, it, expect, vi, beforeEach } from "vitest";
import { AdminService } from "../admin.service";
import { OrderModel } from "../../order/order.model";
import { UserModel } from "../../user/user.model";
import { ProductModel } from "../../product/product.model";
import { ShipmentModel } from "../../shipping/shipment.model";
import { PaymentModel } from "../../payment/payment.model";

vi.mock("../../order/order.model", () => ({
  OrderModel: {
    find: vi.fn(),
    countDocuments: vi.fn(),
    aggregate: vi.fn(),
  },
}));

vi.mock("../../user/user.model", () => ({
  UserModel: {
    countDocuments: vi.fn(),
  },
}));

vi.mock("../../product/product.model", () => ({
  ProductModel: {
    countDocuments: vi.fn(),
  },
}));

vi.mock("../../shipping/shipment.model", () => ({
  ShipmentModel: {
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

describe("AdminService - Dashboard Revenue & Order Stats Guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(UserModel.countDocuments).mockResolvedValue(10 as any);
    vi.mocked(ProductModel.countDocuments).mockResolvedValue(50 as any);
    vi.mocked(ShipmentModel.countDocuments).mockResolvedValue(2 as any);
    vi.mocked(OrderModel.countDocuments).mockResolvedValue(5 as any);
    vi.mocked(OrderModel.aggregate).mockResolvedValue([{ totalRevenue: 12000 }] as any);
  });

  function mockCandidateOrders(orders: Array<{ _id: string }>) {
    vi.mocked(OrderModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue(orders),
    } as any);
  }

  function mockPayments(
    allPayments: Array<{ orderId: string; status: string; refunds?: Array<{ amount: number }> }>,
    partialRefundPayments: Array<{ orderId: string; status: string; refunds?: Array<{ amount: number }> }> = []
  ) {
    vi.mocked(PaymentModel.find)
      .mockReturnValueOnce({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue(allPayments),
      } as any)
      .mockReturnValueOnce({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue(partialRefundPayments),
      } as any);
  }

  it("restricts totalRevenue aggregation to revenue-eligible statuses (excludes pending, pending_payment, failed, cancelled, refunded, returned)", async () => {
    mockCandidateOrders([{ _id: "ord_ok_1" }]);
    mockPayments([{ orderId: "ord_ok_1", status: "captured" }]);

    const stats = await AdminService.getDashboardStats("admin");

    expect(stats.totalRevenue).toBe(12000);
    const pipeline = vi.mocked(OrderModel.aggregate).mock.calls[0][0] as any[];
    expect(pipeline[0].$match.status).toEqual({
      $in: ["confirmed", "processing", "packed", "shipped", "delivered", "return_requested"],
    });
  });

  it("excludes orders with pending, created, failed, or refunded gateway payments from totalRevenue and totalOrders", async () => {
    mockCandidateOrders([
      { _id: "ord_paid" },
      { _id: "ord_pending_gw" },
      { _id: "ord_failed_gw" },
      { _id: "ord_refunded_gw" },
    ]);
    mockPayments([
      { orderId: "ord_paid", status: "captured" },
      { orderId: "ord_pending_gw", status: "pending" },
      { orderId: "ord_failed_gw", status: "failed" },
      { orderId: "ord_refunded_gw", status: "refunded" },
    ]);

    await AdminService.getDashboardStats("admin");

    const pipeline = vi.mocked(OrderModel.aggregate).mock.calls[0][0] as any[];
    expect(pipeline[0].$match._id).toEqual({
      $nin: ["ord_pending_gw", "ord_failed_gw", "ord_refunded_gw"],
    });

    expect(OrderModel.countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        status: { $nin: ["failed", "pending_payment", "pending"] },
        _id: { $nin: ["ord_pending_gw", "ord_failed_gw", "ord_refunded_gw"] },
      })
    );
  });

  it("keeps an order in totalRevenue if a failed payment was followed by a captured retry", async () => {
    mockCandidateOrders([{ _id: "ord_retried" }]);
    mockPayments([
      { orderId: "ord_retried", status: "failed" },
      { orderId: "ord_retried", status: "captured" },
    ]);

    await AdminService.getDashboardStats("admin");

    const pipeline = vi.mocked(OrderModel.aggregate).mock.calls[0][0] as any[];
    expect(pipeline[0].$match._id).toBeUndefined();
  });

  it("applies the same status whitelist and unsettled payment exclusion in getRevenueChart", async () => {
    mockCandidateOrders([{ _id: "ord_ok" }, { _id: "ord_unsettled" }]);
    mockPayments([
      { orderId: "ord_ok", status: "captured" },
      { orderId: "ord_unsettled", status: "created" },
    ]);
    vi.mocked(OrderModel.aggregate).mockResolvedValue([
      { _id: "2026-12-01", revenue: 5000 },
    ] as any);

    const chart = await AdminService.getRevenueChart();

    expect(chart).toEqual([{ date: "2026-12-01", revenue: 5000 }]);
    const pipeline = vi.mocked(OrderModel.aggregate).mock.calls[0][0] as any[];
    expect(pipeline[0].$match.status).toEqual({
      $in: ["confirmed", "processing", "packed", "shipped", "delivered", "return_requested"],
    });
    expect(pipeline[0].$match._id).toEqual({ $nin: ["ord_unsettled"] });
  });

  it("subtracts partially_refunded payment amounts from totalRevenue and getRevenueChart", async () => {
    vi.mocked(OrderModel.find).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([
        { _id: "ord_partial_ref", createdAt: new Date("2026-12-01T10:00:00.000Z") },
      ]),
    } as any);

    mockPayments(
      [{ orderId: "ord_partial_ref", status: "partially_refunded" }],
      [{ orderId: "ord_partial_ref", status: "partially_refunded", refunds: [{ amount: 1500 }] }]
    );

    vi.mocked(OrderModel.aggregate).mockResolvedValue([{ totalRevenue: 5000 }] as any);
    const stats = await AdminService.getDashboardStats("admin");
    expect(stats.totalRevenue).toBe(3500);

    mockPayments(
      [{ orderId: "ord_partial_ref", status: "partially_refunded" }],
      [{ orderId: "ord_partial_ref", status: "partially_refunded", refunds: [{ amount: 1500 }] }]
    );
    vi.mocked(OrderModel.aggregate).mockResolvedValue([{ _id: "2026-12-01", revenue: 5000 }] as any);
    const chart = await AdminService.getRevenueChart();
    expect(chart).toEqual([{ date: "2026-12-01", revenue: 3500 }]);
  });

  it("counts out-of-stock parent products using the shared AdminProducts stock filter (excluding backorders and child variants)", async () => {
    mockCandidateOrders([]);
    mockPayments([]);
    vi.mocked(ProductModel.countDocuments)
      .mockResolvedValueOnce(166 as any)
      .mockResolvedValueOnce(28 as any);

    const stats = await AdminService.getDashboardStats("admin");

    expect(stats.products).toBe(166);
    expect(stats.outOfStockCount).toBe(28);
    expect(stats.lowStockCount).toBe(28);

    const oosQuery = vi.mocked(ProductModel.countDocuments).mock.calls[1][0] as any;
    expect(oosQuery.$and).toBeDefined();
    const serialized = JSON.stringify(oosQuery);
    expect(serialized).toContain('"allowBackorders":{"$ne":true}');
    expect(serialized).toContain('"visibility":{"$ne":"1"}');
    expect(serialized).toContain('"variants.0":{"$exists":true}');
    expect(serialized).toContain('"variants.0":{"$exists":false}');
  });
});
