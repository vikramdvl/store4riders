import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { generateTokens } from "../../../core/utils/jwt";
import { orderRouter } from "../order.route";
import { shippingRouter } from "../../shipping/shipping.route";
import { OrderRepository } from "../order.repository";
import { OrderModel } from "../order.model";
import { PaymentRepository } from "../../payment/payment.repository";
import { ProductRepository } from "../../product/product.repository";
import { CouponService } from "../../coupon/coupon.service";
import { UserRepository } from "../../user/user.repository";
import { UserService } from "../../user/user.service";
import { SettingRepository } from "../../settings/setting.repository";
import { ShipmentRepository } from "../../shipping/shipment.repository";
import { ShipmentModel } from "../../shipping/shipment.model";
import { ShippingProviderFactory } from "../../../core/shipping/ShippingProviderFactory";
import { PaymentGatewayFactory } from "../../../core/payments/PaymentGatewayFactory";
import { AuditLogService } from "../../audit-log/audit-log.service";

vi.mock("../../../core/cache/redis", () => ({
  redisClient: null,
  isRedisConnected: false,
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
  setCacheIfAbsent: vi.fn().mockResolvedValue(true),
  incrementCacheCounter: vi.fn().mockResolvedValue(1),
  consumeCacheOnce: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../../core/database/transaction", () => ({
  withTransactionSafe: vi.fn(async (fn: any) => fn(undefined)),
}));

vi.mock("../../../core/middlewares/rateLimiter", () => ({
  checkRateLimit: vi.fn().mockResolvedValue(undefined),
  checkOrderRateLimit: vi.fn().mockResolvedValue(undefined),
  checkUploadRateLimit: vi.fn().mockResolvedValue(undefined),
  checkPaymentSyncRateLimit: vi.fn().mockResolvedValue(undefined),
  checkGeneralApiRateLimit: vi.fn().mockResolvedValue(undefined),
  checkGeneralWriteRateLimit: vi.fn().mockResolvedValue(undefined),
  checkShippingServiceabilityRateLimit: vi.fn().mockResolvedValue(undefined),
  checkShippingRatesRateLimit: vi.fn().mockResolvedValue(undefined),
  resolveRateLimitKey: vi.fn((_req: unknown, ip: string) => ip),
}));

vi.mock("../../../core/queue/email.queue", () => ({
  addEmailJob: vi.fn(),
}));

vi.mock("../../audit-log/audit-log.service", () => ({
  AuditLogService: {
    record: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("../../product/product.repository");
vi.mock("../../coupon/coupon.service", () => ({
  CouponService: {
    incrementUsage: vi.fn().mockResolvedValue(true),
    decrementUsage: vi.fn().mockResolvedValue(true),
  },
}));

vi.mock("../../settings/setting.repository", () => ({
  SettingRepository: {
    getSettings: vi.fn(),
  },
}));

vi.mock("../../../core/payments/PaymentGatewayFactory", () => ({
  PaymentGatewayFactory: {
    create: vi.fn(),
  },
}));

vi.mock("../../../core/shipping/ShippingProviderFactory", () => ({
  ShippingProviderFactory: {
    create: vi.fn(),
    getAllProviders: vi.fn().mockReturnValue([]),
  },
}));

describe("Order, Cancellation, Refund & Courier Tracking — End-to-End HTTP Regression Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(UserService, "getRole").mockImplementation(async (uid: string) => {
      if (uid === "super_1") return "super_admin";
      if (uid === "admin_1") return "admin";
      if (uid === "cc_1") return "customer_care";
      if (uid === "log_1") return "logistic";
      return "customer";
    });
    vi.spyOn(UserRepository, "findById").mockResolvedValue({
      _id: "cust_1",
      email: "rider@store4riders.com",
    } as any);
    vi.mocked(SettingRepository.getSettings).mockResolvedValue({
      returnWindowDays: 2,
      exchangeShippingFee: 299,
    } as any);
    vi.spyOn(OrderRepository, "addNote").mockResolvedValue({} as any);
    vi.spyOn(PaymentRepository, "addRefund").mockResolvedValue({} as any);
    vi.spyOn(PaymentRepository, "atomicStatusTransition").mockResolvedValue({} as any);
  });

  function jsonReq(url: string, method: string, body: any, token?: string) {
    return new NextRequest(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  it("1. Customer self-cancel via POST /orders/:id/cancel refunds Partial COD online advance only and restores stock", async () => {
    const custToken = generateTokens("cust_1", "customer", 0).accessToken;
    const initiateRefundMock = vi.fn().mockResolvedValue({ success: true, refundId: "PAYU_ADV_620" });
    vi.mocked(PaymentGatewayFactory.create).mockReturnValue({ initiateRefund: initiateRefundMock } as any);

    vi.spyOn(OrderRepository, "findById").mockResolvedValue({
      _id: "ord_e2e_pcod",
      orderNumber: "OD-E2E-1",
      userId: "cust_1",
      status: "confirmed",
      paymentMethod: "cod",
      gatewayOrderId: "TXN_E2E_1",
      items: [{ productId: "prod_h1", variantId: "v_L", quantity: 1 }],
      pricing: { total: 6200, codPartialPaymentAmount: 620, codHandlingFee: 200, couponCode: "RIDE10" },
    } as any);
    vi.spyOn(OrderRepository, "atomicStatusTransition").mockResolvedValue({
      _id: "ord_e2e_pcod",
      orderNumber: "OD-E2E-1",
      status: "cancelled",
      items: [{ productId: "prod_h1", variantId: "v_L", quantity: 1 }],
      pricing: { total: 6200, couponCode: "RIDE10" },
    } as any);
    vi.spyOn(ShipmentRepository, "findByOrderId").mockResolvedValue([]);
    vi.spyOn(PaymentRepository, "findByGatewayOrderId").mockResolvedValue({
      _id: "pay_e2e_1",
      gateway: "payu",
      gatewayOrderId: "TXN_E2E_1",
      gatewayPaymentId: "MIH_E2E_1",
      amount: 620,
      status: "captured",
      refunds: [],
    } as any);
    vi.spyOn(PaymentRepository, "findById").mockResolvedValue(null);

    const res = await orderRouter(
      jsonReq("https://api.store4riders.com/api/v1/orders/ord_e2e_pcod/cancel", "POST", { reason: "Ordered wrong size" }, custToken),
      ["ord_e2e_pcod", "cancel"]
    );

    expect(res?.status).toBe(200);
    const body = await res?.json();
    expect(body.data.refundStatus).toBe("auto_initiated");
    expect(body.data.refundAmount).toBe(620);
    expect(initiateRefundMock).toHaveBeenCalledWith(expect.objectContaining({ gateway: "payu" }), 620);
    expect(ProductRepository.incrementStock).toHaveBeenCalledWith("prod_h1", "v_L", 1, undefined);
    expect(CouponService.decrementUsage).toHaveBeenCalledWith("RIDE10", undefined);
    expect(AuditLogService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ORDER_CANCELLED_BY_CUSTOMER" })
    );
  });

  it("2. Blocks customer self-cancel as soon as Logistic/Admin packs order or creates forward shipment", async () => {
    const custToken = generateTokens("cust_1", "customer", 0).accessToken;

    vi.spyOn(OrderRepository, "findById").mockResolvedValue({
      _id: "ord_e2e_pack",
      userId: "cust_1",
      status: "packed",
      items: [],
    } as any);

    await expect(
      orderRouter(
        jsonReq("https://api.store4riders.com/api/v1/orders/ord_e2e_pack/cancel", "POST", { reason: "Changed mind" }, custToken),
        ["ord_e2e_pack", "cancel"]
      )
    ).rejects.toThrow(/already been packed or dispatched/i);

    vi.spyOn(OrderRepository, "findById").mockResolvedValue({
      _id: "ord_e2e_sr",
      userId: "cust_1",
      status: "processing",
      items: [],
    } as any);
    vi.spyOn(ShipmentRepository, "findByOrderId").mockResolvedValue([
      { _id: "ship_sr_1", shipmentType: "forward", status: "SHIPMENT_CREATED", provider: "shiprocket" } as any,
    ]);

    await expect(
      orderRouter(
        jsonReq("https://api.store4riders.com/api/v1/orders/ord_e2e_sr/cancel", "POST", { reason: "Changed mind" }, custToken),
        ["ord_e2e_sr", "cancel"]
      )
    ).rejects.toThrow(/already manifested or handed over/i);
  });

  it("3. Customer Care can cancel order (flagged for refund review) but CANNOT issue refund; Admin/Super Admin can issue partial CCAvenue refund", async () => {
    const ccToken = generateTokens("cc_1", "customer_care", 0).accessToken;
    const logToken = generateTokens("log_1", "logistic", 0).accessToken;
    const adminToken = generateTokens("admin_1", "admin", 0).accessToken;

    // Customer Care cannot mark packed
    await expect(
      orderRouter(
        jsonReq("https://api.store4riders.com/api/v1/orders/admin/ord_cc_1/status", "PUT", { status: "packed" }, ccToken),
        ["admin", "ord_cc_1", "status"]
      )
    ).rejects.toThrow(/Customer Care can only cancel orders/i);

    // Customer Care cancels an online CCAvenue order
    vi.spyOn(OrderRepository, "findById").mockResolvedValue({
      _id: "ord_cc_1",
      orderNumber: "OD-CC-1",
      status: "confirmed",
      paymentMethod: "ccavenue",
      gatewayOrderId: "CC_ORD_1",
      items: [{ productId: "prod_cc_1", quantity: 1 }],
    } as any);
    vi.spyOn(OrderRepository, "updateStatus").mockResolvedValue({
      _id: "ord_cc_1",
      orderNumber: "OD-CC-1",
      status: "cancelled",
    } as any);
    vi.spyOn(PaymentRepository, "findByGatewayOrderId").mockResolvedValue({
      _id: "pay_cc_1",
      gateway: "ccavenue",
      gatewayOrderId: "CC_ORD_1",
      gatewayPaymentId: "TRK_CC_1",
      amount: 2000,
      status: "captured",
      refunds: [],
    } as any);

    const ccCancelRes = await orderRouter(
      jsonReq("https://api.store4riders.com/api/v1/orders/admin/ord_cc_1/status", "PUT", { status: "cancelled" }, ccToken),
      ["admin", "ord_cc_1", "status"]
    );
    expect(ccCancelRes?.status).toBe(200);
    expect(OrderRepository.addNote).toHaveBeenCalledWith(
      "ord_cc_1",
      expect.objectContaining({ text: expect.stringContaining("Admin must click 'Issue Refund'") })
    );

    // Customer Care and Logistic are strictly blocked from initiating gateway refunds
    await expect(
      orderRouter(
        jsonReq("https://api.store4riders.com/api/v1/orders/admin/ord_cc_1/refund", "POST", { amount: 1800, reason: "Deduct 200" }, ccToken),
        ["admin", "ord_cc_1", "refund"]
      )
    ).rejects.toThrow(/Only Admins can initiate payment refunds/i);

    await expect(
      orderRouter(
        jsonReq("https://api.store4riders.com/api/v1/orders/admin/ord_cc_1/refund", "POST", { amount: 1800, reason: "Deduct 200" }, logToken),
        ["admin", "ord_cc_1", "refund"]
      )
    ).rejects.toThrow(/Only Admins can initiate payment refunds/i);

    // Admin issues partial CCAvenue refund (1800 out of 2000)
    const ccRefundMock = vi.fn().mockResolvedValue({ success: true, refundId: "CC_REF_1800" });
    vi.mocked(PaymentGatewayFactory.create).mockReturnValue({ initiateRefund: ccRefundMock } as any);
    vi.spyOn(OrderRepository, "findById").mockResolvedValue({
      _id: "ord_cc_1",
      orderNumber: "OD-CC-1",
      status: "cancelled",
      paymentMethod: "ccavenue",
      gatewayOrderId: "CC_ORD_1",
      items: [],
    } as any);
    vi.spyOn(PaymentRepository, "findById").mockResolvedValue({
      _id: "pay_cc_1",
      gateway: "ccavenue",
      gatewayOrderId: "CC_ORD_1",
      gatewayPaymentId: "TRK_CC_1",
      amount: 2000,
      status: "captured",
      refunds: [],
    } as any);

    const adminRefundRes = await orderRouter(
      jsonReq(
        "https://api.store4riders.com/api/v1/orders/admin/ord_cc_1/refund",
        "POST",
        { amount: 1800, reason: "RTO shipping INR 200 deducted" },
        adminToken
      ),
      ["admin", "ord_cc_1", "refund"]
    );
    expect(adminRefundRes?.status).toBe(200);
    const refundBody = await adminRefundRes?.json();
    expect(refundBody.data.status).toBe("partially_refunded");
    expect(ccRefundMock).toHaveBeenCalledWith(expect.objectContaining({ gateway: "ccavenue" }), 1800);
  });

  it("4. Multi-courier webhook updates transit + live ETD, preserves deliveredAt, and enforces dynamic 2-day exchange window", async () => {
    const custToken = generateTokens("cust_1", "customer", 0).accessToken;

    vi.mocked(ShippingProviderFactory.create).mockReturnValue({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    } as any);

    const mockShipment: any = {
      _id: "ship_e2e_1",
      orderId: "ord_e2e_del",
      provider: "shiprocket",
      awb: "AWB_E2E_1",
      status: "READY_TO_SHIP",
      save: vi.fn().mockResolvedValue(true),
    };
    const mockOrder: any = {
      _id: "ord_e2e_del",
      orderNumber: "OD-E2E-DEL",
      userId: "cust_1",
      status: "packed",
      items: [{ _id: "itm_1", productId: "prod_1", name: "Jacket", quantity: 1 }],
    };

    vi.spyOn(OrderModel, "findOne").mockResolvedValue(mockOrder);
    vi.spyOn(ShipmentModel, "findOne").mockResolvedValue(mockShipment);
    vi.spyOn(OrderModel, "findByIdAndUpdate").mockResolvedValue(mockOrder);

    const webhookReq = new NextRequest("https://api.store4riders.com/api/v1/shipments/webhooks/courier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        awb: "AWB_E2E_1",
        order_id: "OD-E2E-DEL",
        current_status: "In Transit",
        etd: "2026-12-08T15:00:00.000Z",
      }),
    });

    const whRes = await shippingRouter(webhookReq, ["webhooks", "courier"]);
    expect(whRes.status).toBe(200);
    expect(mockShipment.status).toBe("IN_TRANSIT");
    expect(mockShipment.estimatedDeliveryDate).toEqual(new Date("2026-12-08T15:00:00.000Z"));
    expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith("ord_e2e_del", { status: "shipped" });

    // Customer submits exchange within Admin's 2-day window from deliveredAt -> 200 OK
    vi.spyOn(OrderRepository, "findById").mockResolvedValue({
      _id: "ord_e2e_del",
      orderNumber: "OD-E2E-DEL",
      userId: "cust_1",
      status: "delivered",
      deliveredAt: new Date(Date.now() - 1.2 * 24 * 60 * 60 * 1000).toISOString(),
      items: [{ _id: "itm_1", productId: "prod_1", name: "Jacket", quantity: 1 }],
    } as any);
    vi.spyOn(OrderRepository, "updateExchangeDetails").mockResolvedValue({ status: "return_requested" } as any);

    const exOkRes = await orderRouter(
      jsonReq(
        "https://api.store4riders.com/api/v1/orders/ord_e2e_del/return",
        "POST",
        { reason: "Size Too Small — need XL replacement" },
        custToken
      ),
      ["ord_e2e_del", "return"]
    );
    expect(exOkRes?.status).toBe(200);

    // 3 days after deliveredAt -> blocked by dynamic 2-day policy
    vi.spyOn(OrderRepository, "findById").mockResolvedValue({
      _id: "ord_e2e_del",
      orderNumber: "OD-E2E-DEL",
      userId: "cust_1",
      status: "delivered",
      deliveredAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
      items: [{ _id: "itm_1", productId: "prod_1", name: "Jacket", quantity: 1 }],
    } as any);

    await expect(
      orderRouter(
        jsonReq(
          "https://api.store4riders.com/api/v1/orders/ord_e2e_del/return",
          "POST",
          { reason: "Size Too Small — need XL replacement" },
          custToken
        ),
        ["ord_e2e_del", "return"]
      )
    ).rejects.toThrow(/Exchange window of 2 days has expired/i);
  });
});
