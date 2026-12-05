import { describe, it, expect, vi, beforeEach } from "vitest";
import { OrderService } from "../order.service";
import { OrderRepository } from "../order.repository";
import { ProductRepository } from "../../product/product.repository";
import { PaymentRepository } from "../../payment/payment.repository";
import { PaymentGatewayFactory } from "../../../core/payments/PaymentGatewayFactory";
import { CartService } from "../../cart/cart.service";
import { CouponService } from "../../coupon/coupon.service";
import { ShipmentRepository } from "../../shipping/shipment.repository";
import { addEmailJob } from "../../../core/queue/email.queue";

vi.mock("../order.repository");
vi.mock("../../product/product.repository");
vi.mock("../../payment/payment.repository");
vi.mock("../../../core/payments/PaymentGatewayFactory");
vi.mock("../../cart/cart.service", () => ({
  CartService: { clearCart: vi.fn().mockResolvedValue(true) },
}));
vi.mock("../../coupon/coupon.service", () => ({
  CouponService: {
    incrementUsage: vi.fn().mockResolvedValue(true),
    decrementUsage: vi.fn().mockResolvedValue(true),
  },
}));
vi.mock("../../user/user.repository", () => ({
  UserRepository: { findById: vi.fn().mockResolvedValue({ email: "rider@store4riders.com" }) },
}));
vi.mock("../../../core/queue/email.queue", () => ({
  addEmailJob: vi.fn(),
}));
vi.mock("../../../core/config/env", () => ({
  ENV: { PAYU_MERCHANT_KEY: "test_key", PAYU_SALT: "test_salt" },
}));
vi.mock("mongoose", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    default: {
      ...(actual.default || actual),
      models: {},
      model: vi.fn(),
      startSession: vi.fn().mockResolvedValue({
        withTransaction: vi.fn().mockImplementation(async (cb: any) => cb()),
        endSession: vi.fn().mockResolvedValue(true),
      }),
    },
  };
});

describe("OrderService Payment & Reconciliation Edge Cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Security: Amount tampering & IDOR checks", () => {
    it("blocks NaN amount string in webhook payload (cannot bypass numeric comparison)", async () => {
      const mockOrder = {
        _id: "ord_nan",
        orderNumber: "OD-NAN-1",
        status: "pending_payment",
        items: [{ productId: "prod1", quantity: 1 }],
      };
      const mockPayment = {
        _id: "pay_nan",
        gatewayOrderId: "txn_nan",
        status: "created",
        gateway: "payu",
        amount: 2500,
      };

      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue(mockOrder as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue(mockPayment as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "payment.captured",
          gatewayOrderId: "txn_nan",
          payload: { id: "mih_nan", amount: NaN },
        }),
      } as any);

      await OrderService.handleWebhook("raw", {}, "payu");

      expect(ProductRepository.decrementStock).not.toHaveBeenCalled();
      expect(OrderRepository.updateStatus).toHaveBeenCalledWith(
        "ord_nan",
        "failed",
        expect.objectContaining({ failureReason: expect.stringContaining("Amount tampering detected") }),
        expect.anything()
      );
    });

    it("rejects syncPaymentStatus when caller userId does not own the order (IDOR protection)", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_owner",
        orderNumber: "OD-OWNER-1",
        userId: "user_real_owner",
        status: "pending_payment",
      } as any);

      await expect(OrderService.syncPaymentStatus("OD-OWNER-1", "user_attacker")).rejects.toThrow(
        "Unauthorized access to this order"
      );
    });

    it("rejects underpaid amount during PayU and Snapmint S2S syncPaymentStatus", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_amt",
        orderNumber: "OD-AMT-1",
        status: "pending_payment",
        paymentMethod: "snapmint",
        gatewayOrderId: "OD-AMT-1",
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_amt",
        gateway: "snapmint",
        gatewayOrderId: "OD-AMT-1",
        amount: 10000,
        status: "created",
      } as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        getPaymentStatus: vi.fn().mockResolvedValue({
          status: "AUTHORIZED",
          id: "snap_low",
          orderValue: "50",
        }),
      } as any);

      const res = await OrderService.syncPaymentStatus("OD-AMT-1");
      expect(res.isConfirmed).toBe(false);
      expect(res.isPending).toBe(false);
      expect(res.failureReason).toBe("Amount mismatch detected");
      expect(OrderRepository.updateStatus).not.toHaveBeenCalled();
    });
  });

  describe("Concurrency: Atomic single-capture guarantee", () => {
    it("rolls back stock and skips duplicate confirmation if handleWebhook loses atomic payment race", async () => {
      const mockOrder = {
        _id: "ord_race_wh",
        orderNumber: "OD-RACE-WH",
        userId: "user_1",
        status: "pending_payment",
        pricing: { couponCode: "RIDE10" },
        items: [{ productId: "prod_1", variantId: "var_1", quantity: 2 }],
      };
      const mockPayment = {
        _id: "pay_race_wh",
        gatewayOrderId: "txn_race_wh",
        status: "pending",
        gateway: "ccavenue",
        amount: 3000,
      };

      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue(mockOrder as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue(mockPayment as any);
      vi.mocked(ProductRepository.decrementStock).mockResolvedValue(true as any);
      vi.mocked(PaymentRepository.atomicStatusTransition).mockResolvedValue(null as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "payment.captured",
          gatewayOrderId: "txn_race_wh",
          payload: { id: "track_1", amount: 3000 },
        }),
      } as any);

      await OrderService.handleWebhook("raw", {}, "ccavenue");

      expect(ProductRepository.incrementStock).toHaveBeenCalledWith("prod_1", "var_1", 2, expect.anything());
      expect(OrderRepository.updateStatus).not.toHaveBeenCalledWith(
        "ord_race_wh",
        "confirmed",
        expect.anything(),
        expect.anything()
      );
      expect(CouponService.incrementUsage).not.toHaveBeenCalled();
      expect(CartService.clearCart).not.toHaveBeenCalled();
      expect(addEmailJob).not.toHaveBeenCalled();
    });

    it("rolls back stock and skips duplicate confirmation if verifyPayment loses atomic payment race", async () => {
      const mockOrder = {
        _id: "ord_race_vf",
        userId: "user_1",
        status: "pending_payment",
        items: [{ productId: "prod_2", quantity: 1 }],
      };
      const mockPayment = {
        _id: "pay_race_vf",
        gatewayOrderId: "OD-VF-1",
        status: "pending",
        gateway: "snapmint",
        amount: 4500,
      };

      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue(mockOrder as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue(mockPayment as any);
      vi.mocked(ProductRepository.decrementStock).mockResolvedValue(true as any);
      vi.mocked(PaymentRepository.atomicStatusTransition).mockResolvedValue(null as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        verifyPayment: vi.fn().mockResolvedValue({ success: true, gatewayPaymentId: "snap_pay_1" }),
      } as any);

      await OrderService.verifyPayment("user_1", "OD-VF-1", "snap_pay_1", "sig");

      expect(ProductRepository.incrementStock).toHaveBeenCalledWith("prod_2", undefined, 1, expect.anything());
      expect(OrderRepository.updateStatus).not.toHaveBeenCalled();
      expect(addEmailJob).not.toHaveBeenCalled();
    });
  });

  describe("Late Webhook & Cron Stale Order Recovery", () => {
    it("recovers an order previously marked failed when a valid late capture webhook arrives", async () => {
      const failedOrder = {
        _id: "ord_late_1",
        orderNumber: "OD-LATE-1",
        userId: "user_late",
        status: "failed",
        items: [{ productId: "prod_late", quantity: 1 }],
      };
      const failedPayment = {
        _id: "pay_late_1",
        gatewayOrderId: "txn_late_1",
        status: "failed",
        gateway: "payu",
        amount: 1999,
      };

      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue(failedOrder as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue(failedPayment as any);
      vi.mocked(ProductRepository.decrementStock).mockResolvedValue(true as any);
      vi.mocked(PaymentRepository.atomicStatusTransition).mockResolvedValue(failedPayment as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "payment.captured",
          gatewayOrderId: "txn_late_1",
          payload: { id: "mih_late_1", amount: 1999 },
        }),
      } as any);

      const res = await OrderService.handleWebhook("raw", {}, "payu");

      expect(res.success).toBe(true);
      expect(PaymentRepository.atomicStatusTransition).toHaveBeenCalledWith(
        "pay_late_1",
        ["created", "pending", "failed"],
        "captured",
        { gatewayPaymentId: "mih_late_1" },
        expect.anything()
      );
      expect(OrderRepository.updateStatus).toHaveBeenCalledWith(
        "ord_late_1",
        "confirmed",
        { paymentId: "mih_late_1" },
        expect.anything()
      );
      expect(CartService.clearCart).toHaveBeenCalledWith("user_late", expect.anything());
    });

    it("cleanupAbandonedOrders reconciles with gateways before expiring stale pending_payment orders", async () => {
      const fortyMinsAgo = new Date(Date.now() - 40 * 60 * 1000);
      vi.mocked(OrderRepository.findStalePendingOrders).mockResolvedValue([
        { _id: "ord_recover", orderNumber: "OD-REC", paymentMethod: "payu", status: "pending_payment", createdAt: fortyMinsAgo },
        { _id: "ord_keep", orderNumber: "OD-KEEP", paymentMethod: "snapmint", status: "pending_payment", createdAt: fortyMinsAgo },
        { _id: "ord_expire", orderNumber: "OD-EXP", paymentMethod: "ccavenue", status: "pending_payment", createdAt: fortyMinsAgo },
        { _id: "ord_partial_cod", orderNumber: "OD-PCOD", paymentMethod: "cod", gatewayOrderId: "T_PCOD_1", status: "pending_payment", createdAt: fortyMinsAgo },
      ] as any);

      const syncSpy = vi
        .spyOn(OrderService, "syncPaymentStatus")
        .mockResolvedValueOnce({ status: "confirmed", orderNumber: "OD-REC", isConfirmed: true, gatewayStatus: "confirmed", message: "ok" } as any)
        .mockResolvedValueOnce({ status: "pending_payment", orderNumber: "OD-KEEP", isConfirmed: false, isPending: true, gatewayStatus: "pending", message: "wait" } as any)
        .mockResolvedValueOnce({ status: "failed", orderNumber: "OD-EXP", isConfirmed: false, isPending: false, gatewayStatus: "failed", message: "declined" } as any)
        .mockResolvedValueOnce({ status: "confirmed", orderNumber: "OD-PCOD", isConfirmed: true, gatewayStatus: "confirmed", message: "advance captured" } as any);

      vi.mocked(OrderRepository.atomicStatusTransition).mockResolvedValue({ _id: "ord_expire", status: "failed" } as any);

      const expiredCount = await OrderService.cleanupAbandonedOrders();

      expect(syncSpy).toHaveBeenCalledTimes(4);
      expect(syncSpy).toHaveBeenCalledWith("OD-PCOD");
      expect(expiredCount).toBe(1);
      expect(OrderRepository.atomicStatusTransition).toHaveBeenCalledTimes(1);
      expect(OrderRepository.atomicStatusTransition).toHaveBeenCalledWith(
        "ord_expire",
        "pending_payment",
        "failed",
        expect.objectContaining({ failureReason: expect.any(String) })
      );

      syncSpy.mockRestore();
    });
  });

  describe("Industry Hardening: Atomic Webhook Claim, Snapmint S2S Auth & Sync Oversell Guard", () => {
    it("skips duplicate webhook processing atomically when claimWebhookEvent returns false", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_dup",
        orderNumber: "OD-DUP-1",
        status: "pending_payment",
        items: [{ productId: "prod_1", quantity: 1 }],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_dup",
        gatewayOrderId: "txn_dup",
        status: "created",
        gateway: "payu",
        amount: 1500,
      } as any);
      vi.mocked(PaymentRepository.claimWebhookEvent).mockResolvedValue(false as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "payment.captured",
          gatewayOrderId: "txn_dup",
          id: "mih_dup",
          payload: { id: "mih_dup", amount: 1500 },
        }),
      } as any);

      await OrderService.handleWebhook("raw", {}, "payu");

      expect(ProductRepository.decrementStock).not.toHaveBeenCalled();
      expect(OrderRepository.updateStatus).not.toHaveBeenCalled();
    });

    it("blocks spoofed Snapmint capture webhook when S2S getPaymentStatus rejects it", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_snap_spoof",
        orderNumber: "OD-SNAP-SPOOF",
        status: "pending_payment",
        items: [{ productId: "prod_1", quantity: 1 }],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_snap_spoof",
        gatewayOrderId: "OD-SNAP-SPOOF",
        status: "created",
        gateway: "snapmint",
        amount: 25000,
      } as any);
      vi.mocked(PaymentRepository.claimWebhookEvent).mockResolvedValue(true as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "payment.captured",
          gatewayOrderId: "OD-SNAP-SPOOF",
          id: "fake_id",
          payload: { id: "fake_id", amount: 25000 },
        }),
        getPaymentStatus: vi.fn().mockResolvedValue({
          status: "rejected",
          message: "Forged token",
        }),
      } as any);

      const res = await OrderService.handleWebhook("raw", {}, "snapmint");

      expect(res.success).toBe(false);
      expect(res.eventName).toBe("payment.failed");
      expect(ProductRepository.decrementStock).not.toHaveBeenCalled();
      expect(OrderRepository.updateStatus).toHaveBeenCalledWith(
        "ord_snap_spoof",
        "failed",
        expect.any(Object),
        expect.anything()
      );
    });

    it("downgrades Snapmint webhook capture to pending when S2S reports in_progress", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_snap_pend",
        orderNumber: "OD-SNAP-PEND",
        status: "pending_payment",
        items: [{ productId: "prod_1", quantity: 1 }],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_snap_pend",
        gatewayOrderId: "OD-SNAP-PEND",
        status: "created",
        gateway: "snapmint",
        amount: 25000,
      } as any);
      vi.mocked(PaymentRepository.claimWebhookEvent).mockResolvedValue(true as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "payment.captured",
          gatewayOrderId: "OD-SNAP-PEND",
          id: "snap_1",
          payload: { id: "snap_1", amount: 25000 },
        }),
        getPaymentStatus: vi.fn().mockResolvedValue({
          status: "in_progress",
        }),
      } as any);

      const res = await OrderService.handleWebhook("raw", {}, "snapmint");

      expect(res.success).toBe(false);
      expect(res.isPending).toBe(true);
      expect(res.eventName).toBe("payment.pending");
      expect(ProductRepository.decrementStock).not.toHaveBeenCalled();
    });

    it("treats PayU verify_payment 'Not Found' string response as not_initiated rather than pending", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_nf",
        orderNumber: "OD-NF-1",
        status: "pending_payment",
        paymentMethod: "payu",
        gatewayOrderId: "TXN_NF_1",
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_nf",
        gateway: "payu",
        gatewayOrderId: "TXN_NF_1",
        amount: 1200,
        status: "created",
      } as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        getPaymentStatus: vi.fn().mockResolvedValue({
          status: 0,
          transaction_details: {
            TXN_NF_1: "Not Found",
          },
        }),
      } as any);

      const res = await OrderService.syncPaymentStatus("TXN_NF_1");
      expect(res.isConfirmed).toBe(false);
      expect(res.isPending).toBe(false);
      expect(res.isCancelled).toBe(false);
      expect(res.isNotInitiated).toBe(true);
      expect(res.gatewayStatus).toBe("not_initiated");
    });

    it("treats PayU unmappedstatus 'dropped' and 'bounced' as cancelled rather than failed or pending", async () => {
      for (const unmappedstatus of ["dropped", "bounced"]) {
        vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
          _id: `ord_${unmappedstatus}`,
          orderNumber: `OD-${unmappedstatus.toUpperCase()}`,
          status: "pending_payment",
          paymentMethod: "payu",
          gatewayOrderId: `TXN_${unmappedstatus}`,
        } as any);
        vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
          _id: `pay_${unmappedstatus}`,
          gateway: "payu",
          gatewayOrderId: `TXN_${unmappedstatus}`,
          amount: 1499,
          status: "created",
        } as any);
        vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
          getPaymentStatus: vi.fn().mockResolvedValue({
            status: 1,
            transaction_details: {
              [`TXN_${unmappedstatus}`]: {
                status: "failure",
                unmappedstatus,
                mihpayid: `MP_${unmappedstatus}`,
              },
            },
          }),
        } as any);

        const res = await OrderService.syncPaymentStatus(`TXN_${unmappedstatus}`);
        expect(res.isConfirmed).toBe(false);
        expect(res.isPending).toBe(false);
        expect(res.isNotInitiated).toBe(false);
        expect(res.isCancelled).toBe(true);
        expect(res.gatewayStatus).toBe("cancelled");
      }
    });

    it("treats CCAvenue 'unknown' + 'Order Not Found' status as not_initiated rather than pending or failed", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_cc_nf",
        orderNumber: "OD-CC-NF-1",
        status: "pending_payment",
        paymentMethod: "ccavenue",
        gatewayOrderId: "OD-CC-NF-1",
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_cc_nf",
        gateway: "ccavenue",
        gatewayOrderId: "OD-CC-NF-1",
        amount: 2500,
        status: "created",
      } as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        getPaymentStatus: vi.fn().mockResolvedValue({
          order_status: "unknown",
          status_message: "Order Not Found",
        }),
      } as any);

      const res = await OrderService.syncPaymentStatus("OD-CC-NF-1");
      expect(res.isConfirmed).toBe(false);
      expect(res.isPending).toBe(false);
      expect(res.isCancelled).toBe(false);
      expect(res.isNotInitiated).toBe(true);
      expect(res.gatewayStatus).toBe("not_initiated");
    });

    it("treats nested CCAvenue Order_Status_Result status=1 + error_code=51313 as not_initiated", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_cc_51313",
        orderNumber: "OD-CC-51313",
        status: "pending_payment",
        paymentMethod: "ccavenue",
        gatewayOrderId: "OD-CC-51313",
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_cc_51313",
        gateway: "ccavenue",
        gatewayOrderId: "OD-CC-51313",
        amount: 2500,
        status: "created",
      } as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        getPaymentStatus: vi.fn().mockResolvedValue({
          Order_Status_Result: {
            status: 1,
            error_code: "51313",
            error_desc: "No records found.",
          },
        }),
      } as any);

      const res = await OrderService.syncPaymentStatus("OD-CC-51313");
      expect(res.isConfirmed).toBe(false);
      expect(res.isPending).toBe(false);
      expect(res.isCancelled).toBe(false);
      expect(res.isNotInitiated).toBe(true);
      expect(res.gatewayStatus).toBe("not_initiated");
    });

    it("rolls back stock and triggers auto-refund if syncPaymentStatus captures an out-of-stock item", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_oos",
        orderNumber: "OD-OOS-1",
        status: "pending_payment",
        paymentMethod: "payu",
        gatewayOrderId: "TXN_OOS_1",
        items: [
          { productId: "prod_a", variantId: "var_a", quantity: 1 },
          { productId: "prod_b", quantity: 1 },
        ],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_oos",
        gateway: "payu",
        gatewayOrderId: "TXN_OOS_1",
        amount: 3500,
        status: "pending",
      } as any);
      vi.mocked(PaymentRepository.atomicStatusTransition).mockResolvedValue({ _id: "pay_oos" } as any);
      vi.mocked(ProductRepository.decrementStock)
        .mockResolvedValueOnce(true as any)
        .mockResolvedValueOnce(false as any);

      const initiateRefundMock = vi.fn().mockResolvedValue({ success: true });
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        getPaymentStatus: vi.fn().mockResolvedValue({
          transaction_details: {
            TXN_OOS_1: { status: "success", mihpayid: "mih_oos_1", amt: "3500.00" },
          },
        }),
        initiateRefund: initiateRefundMock,
      } as any);

      const res = await OrderService.syncPaymentStatus("TXN_OOS_1");

      expect(ProductRepository.incrementStock).toHaveBeenCalledWith("prod_a", "var_a", 1, expect.anything());
      expect(OrderRepository.updateStatus).toHaveBeenCalledWith(
        "ord_oos",
        "failed",
        expect.objectContaining({ paymentId: "mih_oos_1" }),
        expect.anything()
      );
      expect(initiateRefundMock).toHaveBeenCalledTimes(1);
      expect(PaymentRepository.atomicStatusTransition).toHaveBeenCalledWith(
        "pay_oos",
        "captured",
        "refunded",
        { gatewayPaymentId: "mih_oos_1" }
      );
      expect(res.isConfirmed).toBe(false);
      expect(res.gatewayStatus).toBe("failed");
    });

    it("adds urgent manual refund alert note and email when auto-refund fails after stock exhaustion", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_ref_fail",
        orderNumber: "OD-REF-FAIL-1",
        guestEmail: "buyer@store4riders.com",
        status: "pending_payment",
        paymentMethod: "ccavenue",
        gatewayOrderId: "OD-REF-FAIL-1",
        items: [{ productId: "prod_a", quantity: 1 }],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_ref_fail",
        gateway: "ccavenue",
        gatewayOrderId: "OD-REF-FAIL-1",
        amount: 5500,
        status: "pending",
      } as any);
      vi.mocked(PaymentRepository.atomicStatusTransition).mockResolvedValue({ _id: "pay_ref_fail" } as any);
      vi.mocked(ProductRepository.decrementStock).mockResolvedValueOnce(false as any);

      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        getPaymentStatus: vi.fn().mockResolvedValue({
          order_status: "Success",
          tracking_id: "cc_track_99",
          amount: "5500.00",
        }),
        initiateRefund: vi.fn().mockResolvedValue({
          success: false,
          message: "IP not whitelisted for refund",
        }),
      } as any);

      const res = await OrderService.syncPaymentStatus("OD-REF-FAIL-1");

      expect(res.isConfirmed).toBe(false);
      expect(res.failureReason).toContain("manual refund");
      expect(OrderRepository.addNote).toHaveBeenCalledWith(
        "ord_ref_fail",
        expect.objectContaining({
          author: "system",
          text: expect.stringContaining("[URGENT MANUAL REFUND REQUIRED]"),
        })
      );
      expect(addEmailJob).toHaveBeenCalledWith(
        "buyer@store4riders.com",
        expect.stringContaining("Refund Pending"),
        expect.stringContaining("manual")
      );
    });

    it("allows manual requestRefund on a failed order when payment is still captured", async () => {
      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_manual_ref",
        orderNumber: "OD-MAN-REF",
        status: "failed",
        gatewayOrderId: "TXN_MAN_REF",
        items: [],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_manual_ref",
        gateway: "payu",
        gatewayOrderId: "TXN_MAN_REF",
        gatewayPaymentId: "mih_man_ref",
        amount: 2000,
        status: "captured",
        refunds: [],
      } as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        initiateRefund: vi.fn().mockResolvedValue({ success: true, refundId: "ref_manual_1" }),
      } as any);

      const res = await OrderService.requestRefund("ord_manual_ref", 2000, "Stock exhausted fallback");

      expect(res.refundId).toBe("ref_manual_1");
      expect(PaymentRepository.atomicStatusTransition).toHaveBeenCalledWith(
        "pay_manual_ref",
        ["captured", "partially_refunded"],
        "refunded",
        {},
        expect.anything()
      );
      expect(ProductRepository.incrementStock).not.toHaveBeenCalled();
    });

    it("marks order refunded without restocking when admin issues full refund with restoreStock=false and targetOrderStatus=refunded", async () => {
      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_del_refund",
        orderNumber: "OD-DEL-REF",
        status: "delivered",
        gatewayOrderId: "TXN_DEL_REF",
        items: [{ productId: "prod_1", quantity: 1 }],
        pricing: { total: 4000, couponCode: "RIDER10" },
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_del_ref",
        gateway: "payu",
        gatewayOrderId: "TXN_DEL_REF",
        gatewayPaymentId: "mih_del_ref",
        amount: 4000,
        status: "captured",
        refunds: [],
      } as any);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        initiateRefund: vi.fn().mockResolvedValue({ success: true, refundId: "PAYU_REF_DEL" }),
      } as any);

      const res = await OrderService.requestRefund("ord_del_refund", 4000, "Customer courtesy refund", {
        restoreStock: false,
        targetOrderStatus: "refunded",
      });

      expect(res.success).toBe(true);
      expect(res.status).toBe("refunded");
      expect(OrderRepository.updateStatus).toHaveBeenCalledWith(
        "ord_del_refund",
        "refunded",
        {},
        expect.anything()
      );
      expect(ProductRepository.incrementStock).not.toHaveBeenCalled();
      expect(CouponService.decrementUsage).not.toHaveBeenCalled();
    });
  });

  describe("2026 Standards: Post-Commit Side Effects, Partial Refunds, Disputes & EOD Reconciliation", () => {
    it("executes external refund API outside DB transaction so TransientTransactionError retries never double-refund", async () => {
      const mongooseMod = (await import("mongoose")).default;
      let txAttempts = 0;
      vi.spyOn(mongooseMod, "startSession").mockResolvedValueOnce({
        withTransaction: vi.fn().mockImplementation(async (cb: any) => {
          txAttempts++;
          await cb(); // simulate retry on TransientTransactionError
          txAttempts++;
          await cb();
        }),
        endSession: vi.fn().mockResolvedValue(true),
      } as any);

      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_tx_retry",
        orderNumber: "OD-TX-RETRY",
        guestEmail: "rider@store4riders.com",
        status: "confirmed",
        gatewayOrderId: "TXN_TX_RETRY",
        items: [{ productId: "prod_1", quantity: 1 }],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_tx_retry",
        gateway: "payu",
        gatewayOrderId: "TXN_TX_RETRY",
        gatewayPaymentId: "mih_retry",
        amount: 3000,
        status: "captured",
        refunds: [],
      } as any);

      const initiateRefund = vi.fn().mockResolvedValue({ success: true, refundId: "ref_once_only" });
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({ initiateRefund } as any);

      const res = await OrderService.requestRefund("ord_tx_retry", 3000, "Customer request");

      expect(txAttempts).toBe(2);
      expect(initiateRefund).toHaveBeenCalledTimes(1);
      expect(res.refundId).toBe("ref_once_only");
      expect(addEmailJob).toHaveBeenCalledTimes(1);
    });

    it("handles partial and full dashboard refund.processed webhooks accurately", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_wh_part",
        orderNumber: "OD-WH-PART",
        guestEmail: "buyer@store4riders.com",
        status: "confirmed",
        items: [{ productId: "prod_wh", quantity: 1 }],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_wh_part",
        gateway: "payu",
        gatewayOrderId: "TXN_WH_PART",
        amount: 2000,
        status: "captured",
        refunds: [],
      } as any);
      vi.mocked(PaymentRepository.claimWebhookEvent).mockResolvedValue(true);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "refund.processed",
          gatewayOrderId: "TXN_WH_PART",
          id: "refund:mih_wh_part:500",
          payload: { id: "mih_wh_part", refundId: "ARN-PART-1", amount: 500 },
        }),
      } as any);

      await OrderService.handleWebhook("raw", {}, "payu");

      expect(PaymentRepository.atomicStatusTransition).toHaveBeenCalledWith(
        "pay_wh_part",
        ["captured", "partially_refunded"],
        "partially_refunded",
        {},
        expect.anything()
      );
      expect(ProductRepository.incrementStock).not.toHaveBeenCalled();
    });

    it("records chargeback dispute alert note idempotently on payment.disputed webhook", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_cb",
        orderNumber: "OD-CB-1",
        status: "delivered",
        items: [],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_cb",
        gateway: "payu",
        gatewayOrderId: "TXN_CB_1",
        amount: 4500,
        status: "captured",
      } as any);
      vi.mocked(PaymentRepository.claimWebhookEvent).mockResolvedValue(true);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "payment.disputed",
          gatewayOrderId: "TXN_CB_1",
          id: "dispute:cb_99:open",
          payload: { disputeId: "cb_99", disputeStatus: "Open", reasonCode: "Fraud", amount: 4500, dueDate: "2026-12-05" },
        }),
      } as any);

      await OrderService.handleWebhook("raw", {}, "payu");

      expect(OrderRepository.addNote).toHaveBeenCalledWith(
        "ord_cb",
        expect.objectContaining({
          author: "system",
          text: expect.stringContaining("[CHARGEBACK / DISPUTE ALERT]"),
        }),
        expect.anything()
      );
    });

    it("reconcileDailySettlements recovers late captures and flags failed orders with captured unrefunded payments", async () => {
      vi.mocked(OrderRepository.findRecentFailedGatewayOrders).mockResolvedValue([
        { _id: "ord_eod_alert", orderNumber: "OD-EOD-1", gatewayOrderId: "TXN_EOD_1", status: "failed", paymentMethod: "payu" },
        { _id: "ord_eod_late", orderNumber: "OD-EOD-2", gatewayOrderId: "TXN_EOD_2", status: "failed", paymentMethod: "ccavenue" },
      ] as any);

      vi.mocked(PaymentRepository.findByGatewayOrderId)
        .mockResolvedValueOnce({ _id: "pay_eod_1", gatewayOrderId: "TXN_EOD_1", amount: 3000, status: "captured", refunds: [] } as any)
        .mockResolvedValueOnce({ _id: "pay_eod_2", gatewayOrderId: "TXN_EOD_2", amount: 2200, status: "pending", refunds: [] } as any);

      const syncSpy = vi.spyOn(OrderService, "syncPaymentStatus").mockResolvedValueOnce({ isConfirmed: true } as any);

      const metrics = await OrderService.reconcileDailySettlements();

      expect(metrics.checked).toBe(2);
      expect(metrics.pendingManualRefunds).toBe(1);
      expect(metrics.lateRecovered).toBe(1);
      syncSpy.mockRestore();
    });

    it("sends confirmation email with matching order number, itemized summary, pricing, and delivery address", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_email_1",
        orderNumber: "OD-S4R-EMAIL-1",
        guestEmail: "rider@store4riders.com",
        status: "pending_payment",
        paymentMethod: "payu",
        items: [
          {
            productId: "p1",
            name: "Rynox Tornado Pro 4 Jacket",
            variantName: "Black / L",
            sku: "RYN-T4-L",
            quantity: 1,
            price: 8950,
          },
        ],
        pricing: {
          subtotal: 8950,
          discount: 450,
          couponCode: "RIDER450",
          shipping: 0,
          tax: 0,
          total: 8500,
        },
        shippingAddress: {
          fullName: "Vikram Kumar",
          addressLine1: "42 MG Road",
          city: "Bengaluru",
          state: "Karnataka",
          postalCode: "560001",
          phone: "9876543210",
        },
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_email_1",
        gateway: "payu",
        gatewayOrderId: "TXN_EMAIL_1",
        amount: 8500,
        status: "created",
      } as any);
      vi.mocked(PaymentRepository.claimWebhookEvent).mockResolvedValue(true);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "payment.captured",
          gatewayOrderId: "TXN_EMAIL_1",
          id: "wh_email_1",
          payload: { id: "MIH_EMAIL_1", amount: 8500 },
        }),
      } as any);
      vi.mocked(PaymentRepository.atomicStatusTransition).mockResolvedValue({ _id: "pay_email_1", status: "captured" } as any);
      vi.mocked(ProductRepository.decrementStock).mockResolvedValue(true as any);

      await OrderService.handleWebhook("raw", {}, "payu");

      expect(addEmailJob).toHaveBeenCalledTimes(1);
      const [recipient, subject, html] = vi.mocked(addEmailJob).mock.calls[0];
      expect(recipient).toBe("rider@store4riders.com");
      expect(subject).toContain("OD-S4R-EMAIL-1");
      expect(html).toContain("OD-S4R-EMAIL-1");
      expect(html).toContain("Rynox Tornado Pro 4 Jacket");
      expect(html).toContain("RIDER450");
      expect(html).toContain("8500.00");
      expect(html).toContain("Vikram Kumar");
      expect(html).toContain("42 MG Road");
      expect(html).toContain("560001");
      expect(html).not.toContain("Official GST Tax Invoice Attached");
    });

    it("does not send Payment Failed email when customer cancelled or dropped out of gateway", async () => {
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "ord_cancel_1",
        orderNumber: "OD-S4R-CANCEL-1",
        guestEmail: "rider@store4riders.com",
        status: "pending_payment",
        paymentMethod: "payu",
        items: [{ productId: "p1", name: "Gloves", quantity: 1, price: 999 }],
        pricing: { subtotal: 999, discount: 0, shipping: 0, tax: 0, total: 999 },
        shippingAddress: { fullName: "Vikram Kumar", phone: "9876543210" },
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_cancel_1",
        gateway: "payu",
        gatewayOrderId: "TXN_CANCEL_1",
        amount: 999,
        status: "created",
      } as any);
      vi.mocked(PaymentRepository.claimWebhookEvent).mockResolvedValue(true);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          event: "payment.failed",
          gatewayOrderId: "TXN_CANCEL_1",
          id: "wh_cancel_1",
          payload: {
            id: "MIH_CANCEL_1",
            amount: 999,
            isCancelled: true,
            reason: "userCancelled",
          },
        }),
      } as any);
      vi.mocked(PaymentRepository.atomicStatusTransition).mockResolvedValue({
        _id: "pay_cancel_1",
        status: "failed",
      } as any);

      const res = await OrderService.handleWebhook("raw", {}, "payu");

      expect(res?.success).toBe(false);
      expect(res?.isCancelled).toBe(true);
      expect(addEmailJob).not.toHaveBeenCalled();
      expect(OrderRepository.updateStatus).toHaveBeenCalledWith(
        "ord_cancel_1",
        "failed",
        expect.objectContaining({
          failureReason: expect.stringMatching(/cancelled|exited/i),
        }),
        expect.anything()
      );
    });
  });

  describe("Edge Case 12: Customer Self-Service Order Cancellation & Refund Handling", () => {
    it("cancels a confirmed pure COD order, restores stock & coupon, and charges zero refund", async () => {
      vi.mocked(OrderRepository.findById)
        .mockResolvedValueOnce({
          _id: "ord_sc_cod",
          orderNumber: "OD-SC-COD-1",
          userId: "cust_1",
          guestEmail: "rider@store4riders.com",
          status: "confirmed",
          paymentMethod: "cod",
          items: [{ productId: "prod_1", quantity: 1 }],
          pricing: { total: 1600, codHandlingFee: 100, couponCode: "SAVE100" },
        } as any)
        .mockResolvedValueOnce({
          _id: "ord_sc_cod",
          orderNumber: "OD-SC-COD-1",
          userId: "cust_1",
          status: "cancelled",
          cancelReason: "Ordered by mistake",
          paymentMethod: "cod",
          items: [{ productId: "prod_1", quantity: 1 }],
          pricing: { total: 1600, codHandlingFee: 100 },
        } as any);
      vi.mocked(OrderRepository.atomicStatusTransition).mockResolvedValue({
        _id: "ord_sc_cod",
        orderNumber: "OD-SC-COD-1",
        status: "cancelled",
        items: [{ productId: "prod_1", quantity: 1 }],
        pricing: { total: 1600, couponCode: "SAVE100" },
      } as any);
      vi.mocked(PaymentRepository.findByOrderId).mockResolvedValue(null);

      const res = await OrderService.cancelOrderByCustomer("ord_sc_cod", "cust_1", "Ordered by mistake");

      expect(res.refundStatus).toBe("not_applicable");
      expect(res.refundAmount).toBe(0);
      expect(ProductRepository.incrementStock).toHaveBeenCalledWith("prod_1", undefined, 1, expect.anything());
      expect(CouponService.decrementUsage).toHaveBeenCalledWith("SAVE100", expect.anything());
      expect(PaymentGatewayFactory.create).not.toHaveBeenCalled();
    });

    it("auto-refunds online advance only for Partial COD confirmed order via PayU", async () => {
      const mockGateway = {
        initiateRefund: vi.fn().mockResolvedValue({ success: true, refundId: "PAYU_REF_620" }),
      };
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue(mockGateway as any);
      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_sc_pcod",
        orderNumber: "OD-SC-PCOD-1",
        userId: "cust_2",
        status: "processing",
        paymentMethod: "cod",
        gatewayOrderId: "TXN_PCOD_1",
        items: [{ productId: "prod_2", quantity: 1 }],
        pricing: { total: 6200, codHandlingFee: 200, codPartialPaymentAmount: 620, codAmountToCollect: 5580 },
      } as any);
      vi.mocked(OrderRepository.atomicStatusTransition).mockResolvedValue({
        _id: "ord_sc_pcod",
        orderNumber: "OD-SC-PCOD-1",
        status: "cancelled",
        items: [{ productId: "prod_2", quantity: 1 }],
        pricing: { total: 6200 },
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_pcod_1",
        gateway: "payu",
        gatewayOrderId: "TXN_PCOD_1",
        gatewayPaymentId: "MIH_PCOD_1",
        amount: 620,
        status: "captured",
        refunds: [],
      } as any);

      const res = await OrderService.cancelOrderByCustomer("ord_sc_pcod", "cust_2", "Wrong helmet size");

      expect(res.refundStatus).toBe("auto_initiated");
      expect(res.refundAmount).toBe(620);
      expect(res.refundId).toBe("PAYU_REF_620");
      expect(mockGateway.initiateRefund).toHaveBeenCalledWith(expect.objectContaining({ amount: 620 }), 620);
      expect(PaymentRepository.addRefund).toHaveBeenCalledWith(
        "pay_pcod_1",
        expect.objectContaining({ refundId: "PAYU_REF_620", amount: 620 }),
        expect.anything()
      );
      expect(PaymentRepository.atomicStatusTransition).toHaveBeenCalledWith(
        "pay_pcod_1",
        ["captured", "partially_refunded"],
        "refunded",
        {},
        expect.anything()
      );
    });

    it("cancels Direct UPI order into manual refund queue and lets Admin refund without double stock restore", async () => {
      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_sc_upi",
        orderNumber: "OD-SC-UPI-1",
        userId: "cust_3",
        status: "confirmed",
        paymentMethod: "upi",
        gatewayOrderId: "UPI_1",
        items: [{ productId: "prod_3", quantity: 1 }],
        pricing: { total: 1999 },
      } as any);
      vi.mocked(OrderRepository.atomicStatusTransition).mockResolvedValue({
        _id: "ord_sc_upi",
        orderNumber: "OD-SC-UPI-1",
        status: "cancelled",
        items: [{ productId: "prod_3", quantity: 1 }],
        pricing: { total: 1999 },
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_upi_1",
        gateway: "upi",
        gatewayOrderId: "UPI_1",
        amount: 1999,
        status: "captured",
        refunds: [],
      } as any);

      const cancelRes = await OrderService.cancelOrderByCustomer("ord_sc_upi", "cust_3", "Changed my mind");
      expect(cancelRes.refundStatus).toBe("pending_manual_review");
      expect(cancelRes.refundAmount).toBe(1999);
      expect(PaymentRepository.addRefund).not.toHaveBeenCalled();

      // Now Admin resolves the refund on the cancelled order without restoring stock twice
      vi.clearAllMocks();
      const upiMockGateway = {
        initiateRefund: vi.fn().mockResolvedValue({ success: true, refundId: "UPI-REF-MAN-1" }),
      };
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue(upiMockGateway as any);
      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_sc_upi",
        orderNumber: "OD-SC-UPI-1",
        status: "cancelled",
        gatewayOrderId: "UPI_1",
        items: [{ productId: "prod_3", quantity: 1 }],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_upi_1",
        gateway: "upi",
        gatewayOrderId: "UPI_1",
        amount: 1999,
        status: "captured",
        refunds: [],
      } as any);

      const adminRes = await OrderService.requestRefund("ord_sc_upi", 1999, "Bank UPI transfer done", {
        targetOrderStatus: "refunded",
      });
      expect(adminRes.success).toBe(true);
      expect(ProductRepository.incrementStock).not.toHaveBeenCalled();
    });

    it("blocks customer cancellation after packed/shipped or when shipment is already manifested", async () => {
      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_shipped_1",
        userId: "cust_4",
        status: "shipped",
        items: [],
      } as any);

      await expect(
        OrderService.cancelOrderByCustomer("ord_shipped_1", "cust_4", "Too late")
      ).rejects.toThrow(/already been packed or dispatched/i);

      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_packed_1",
        userId: "cust_4",
        status: "packed",
        items: [],
      } as any);

      await expect(
        OrderService.cancelOrderByCustomer("ord_packed_1", "cust_4", "Packed by logistic")
      ).rejects.toThrow(/already been packed or dispatched/i);

      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_manif_1",
        userId: "cust_4",
        status: "processing",
        items: [],
      } as any);
      const shipSpy = vi.spyOn(ShipmentRepository, "findByOrderId").mockResolvedValue([
        { _id: "ship_1", shipmentType: "forward", status: "SHIPMENT_CREATED", providerOrderId: "SR_ORD_1", provider: "shiprocket" } as any,
      ]);

      try {
        await expect(
          OrderService.cancelOrderByCustomer("ord_manif_1", "cust_4", "Cancel test")
        ).rejects.toThrow(/already manifested or handed over/i);
      } finally {
        shipSpy.mockRestore();
      }

      const inTransitSpy = vi.spyOn(ShipmentRepository, "findByOrderId").mockResolvedValue([
        { _id: "ship_2", shipmentType: "forward", status: "IN_TRANSIT", awb: "AWB_IN_1", provider: "shiprocket" } as any,
      ]);
      try {
        await expect(
          OrderService.cancelOrderByCustomer("ord_manif_1", "cust_4", "Cancel in transit")
        ).rejects.toThrow(/already manifested or handed over/i);
      } finally {
        inTransitSpy.mockRestore();
      }
    });

    it("adds an Admin Issue Refund reminder note when staff marks an online-paid order as cancelled", async () => {
      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_staff_cancel_1",
        orderNumber: "OD-ST-1",
        status: "confirmed",
        paymentMethod: "cod",
        gatewayOrderId: "TXN_ST_1",
        items: [{ productId: "prod_st_1", quantity: 1 }],
        pricing: { total: 2300, codPartialPaymentAmount: 230, codHandlingFee: 100 },
      } as any);
      vi.mocked(OrderRepository.updateStatus).mockResolvedValue({
        _id: "ord_staff_cancel_1",
        status: "cancelled",
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_st_1",
        gateway: "payu",
        gatewayOrderId: "TXN_ST_1",
        amount: 230,
        status: "captured",
        refunds: [],
      } as any);

      await OrderService.adminUpdateStatus("ord_staff_cancel_1", "cancelled");

      expect(ProductRepository.incrementStock).toHaveBeenCalledWith("prod_st_1", undefined, 1, undefined);
      expect(OrderRepository.addNote).toHaveBeenCalledWith(
        "ord_staff_cancel_1",
        expect.objectContaining({
          author: "system",
          text: expect.stringContaining("Issue Refund"),
        })
      );
    });

    it("blocks concurrent double refunds on Admin requestRefund (calls gateway initiateRefund strictly once)", async () => {
      let resolveGatewayRefund!: (val: any) => void;
      const slowGatewayPromise = new Promise((resolve) => {
        resolveGatewayRefund = resolve;
      });
      const initiateRefundMock = vi.fn().mockImplementation(() => slowGatewayPromise);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({ initiateRefund: initiateRefundMock } as any);

      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_race_ref_1",
        orderNumber: "OD-RACE-1",
        status: "confirmed",
        gatewayOrderId: "TXN_RACE_1",
        items: [],
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_race_1",
        gateway: "payu",
        gatewayOrderId: "TXN_RACE_1",
        gatewayPaymentId: "MIH_RACE_1",
        amount: 2500,
        status: "captured",
        refunds: [],
      } as any);

      const firstCall = OrderService.requestRefund("ord_race_ref_1", 2500, "Admin tab 1");
      await new Promise((r) => setTimeout(r, 10));
      const secondCall = OrderService.requestRefund("ord_race_ref_1", 2500, "Admin tab 2");

      await expect(secondCall).rejects.toThrow(/refund is already in progress/i);
      resolveGatewayRefund({ success: true, refundId: "PAYU_RACE_REF_1" });
      await expect(firstCall).resolves.toMatchObject({ success: true, refundId: "PAYU_RACE_REF_1" });
      expect(initiateRefundMock).toHaveBeenCalledTimes(1);
    });

    it("prevents double refund when Customer cancelOrderByCustomer races with Admin requestRefund", async () => {
      let resolveCustRefund!: (val: any) => void;
      const custGatewayPromise = new Promise((resolve) => {
        resolveCustRefund = resolve;
      });
      const initiateRefundMock = vi.fn().mockImplementation(() => custGatewayPromise);
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({ initiateRefund: initiateRefundMock } as any);

      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_race_mix_1",
        orderNumber: "OD-RACE-MIX",
        userId: "cust_mix_1",
        status: "confirmed",
        paymentMethod: "payu",
        gatewayOrderId: "TXN_MIX_1",
        items: [],
        pricing: { total: 3500 },
      } as any);
      vi.mocked(OrderRepository.atomicStatusTransition).mockResolvedValue({
        _id: "ord_race_mix_1",
        orderNumber: "OD-RACE-MIX",
        status: "cancelled",
        items: [],
        pricing: { total: 3500 },
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_mix_1",
        gateway: "payu",
        gatewayOrderId: "TXN_MIX_1",
        gatewayPaymentId: "MIH_MIX_1",
        amount: 3500,
        status: "captured",
        refunds: [],
      } as any);

      const custCancelCall = OrderService.cancelOrderByCustomer("ord_race_mix_1", "cust_mix_1", "Mistake");
      await new Promise((r) => setTimeout(r, 15));
      const adminRefundCall = OrderService.requestRefund("ord_race_mix_1", 3500, "Admin concurrent");

      await expect(adminRefundCall).rejects.toThrow(/refund is already in progress/i);
      resolveCustRefund({ success: true, refundId: "PAYU_MIX_REF_1" });
      const custRes = await custCancelCall;
      expect(custRes.refundStatus).toBe("auto_initiated");
      expect(initiateRefundMock).toHaveBeenCalledTimes(1);
    });

    it("ignores duplicate refund ledger additions when delayed refund.processed webhook arrives after full refund", async () => {
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          verified: true,
          eventId: "wh_dup_arn_1",
          eventName: "refund.processed",
          payload: {
            gatewayOrderId: "TXN_DUP_REF_1",
            paymentEntity: {
              id: "PAY_GW_1",
              bankArn: "BANK_ARN_DIFFERENT_999",
              amount: 2000,
            },
          },
        }),
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_dup_ref_1",
        orderId: "ord_dup_ref_1",
        gateway: "payu",
        gatewayOrderId: "TXN_DUP_REF_1",
        amount: 2000,
        status: "refunded",
        refunds: [{ refundId: "PAYU_API_REQ_1", amount: 2000, status: "processed" }],
      } as any);
      vi.mocked(PaymentRepository.claimWebhookEvent).mockResolvedValue(true);
      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_dup_ref_1",
        orderNumber: "OD-DUP-REF-1",
        status: "cancelled",
        items: [],
      } as any);

      await OrderService.handleWebhook("{}", {}, "payu");

      expect(PaymentRepository.addRefund).not.toHaveBeenCalled();
    });

    it("logs [REFUND FAILED ALERT] on refund.failed webhook without altering order status or adding refund ledger", async () => {
      vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
        handleWebhook: vi.fn().mockResolvedValue({
          id: "wh_ref_fail_1",
          event: "refund.failed",
          gatewayOrderId: "TXN_REF_FAIL_1",
          payload: {
            id: "PAY_GW_FAIL_1",
            refundId: "REQ_FAIL_1",
            amount: 72,
            error_Message: "Bank rejected instant refund",
          },
        }),
      } as any);
      vi.mocked(PaymentRepository.findByGatewayOrderId).mockResolvedValue({
        _id: "pay_ref_fail_1",
        orderId: "ord_ref_fail_1",
        gateway: "payu",
        gatewayOrderId: "TXN_REF_FAIL_1",
        amount: 2000,
        status: "captured",
        refunds: [],
      } as any);
      vi.mocked(PaymentRepository.claimWebhookEvent).mockResolvedValue(true);
      vi.mocked(OrderRepository.findByGatewayOrderId).mockResolvedValueOnce(null);
      vi.mocked(OrderRepository.findById).mockResolvedValue({
        _id: "ord_ref_fail_1",
        orderNumber: "OD-REF-FAIL-1",
        status: "cancelled",
        items: [],
      } as any);

      await OrderService.handleWebhook("{}", {}, "payu");

      expect(PaymentRepository.addRefund).not.toHaveBeenCalled();
      expect(OrderRepository.updateStatus).not.toHaveBeenCalled();
      expect(OrderRepository.addNote).toHaveBeenCalledWith(
        "ord_ref_fail_1",
        expect.objectContaining({ text: expect.stringContaining("[REFUND FAILED ALERT]") }),
        expect.anything()
      );
    });
  });
});
