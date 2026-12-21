import { describe, it, expect, vi, beforeEach } from "vitest";
import { SnapmintGateway } from "../SnapmintGateway";
import { AppError } from "../../errors/AppError";

vi.mock("../../config/env", () => ({
  ENV: {
    SNAPMINT_MERCHANT_ID: "nLRGPKDo",
    SNAPMINT_SECRET: "WiG-6A3P",
    SNAPMINT_MID: "2025",
    SNAPMINT_MODE: "test",
    NEXT_PUBLIC_API_URL: "http://localhost:4000",
    API_URL: "http://localhost:4000",
    FRONTEND_URL: "http://localhost:3000",
  },
}));

describe("SnapmintGateway — Checkout 3.0 S2S Integration", () => {
  let gateway: SnapmintGateway;

  beforeEach(() => {
    gateway = new SnapmintGateway();
    vi.clearAllMocks();
  });

  const mockOrder: any = {
    orderNumber: "ORD-2026-0001",
    id: "ord_mongo_123",
    userEmail: "rider@store4riders.com",
    snapmintMinOrderValue: 1500,
    shippingAddress: {
      fullName: "Vikram Kumar",
      phone: "+91 9876543210",
      street: "123 Riders Lane",
      city: "Bengaluru",
      state: "Karnataka",
      pincode: "560001",
    },
    items: [
      {
        sku: "HLMT-AGV-K6",
        name: "AGV K6 S Helmet",
        quantity: 1,
        unitPrice: 45000,
      },
    ],
  };

  describe("createOrder — S2S Session Creation", () => {
    it("should POST to Snapmint carts API and return checkout redirect URL", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "Success",
          url: "https://pay.snapmint.com?id=153842263&token=testToken&merchantId=2025",
          redirect_url: "https://pay.snapmint.com?id=153842263&token=testToken&merchantId=2025",
        }),
      } as any);

      const result = await gateway.createOrder(mockOrder, 45000);

      expect(result.gatewayOrderId).toBe("ORD-2026-0001");
      expect(result.gatewayResponse.redirectUrl).toBe(
        "https://pay.snapmint.com?id=153842263&token=testToken&merchantId=2025"
      );

      // Verify S2S request format
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, options] = fetchSpy.mock.calls[0]!;
      expect(url).toBe("https://pay.sandbox.snapmint.com/api/pub/carts");
      expect(options!.method).toBe("POST");

      const body = JSON.parse(options!.body as string);
      expect(body.merchantId).toBe(2025);
      expect(body.merchantPassword).toBe("WiG-6A3P");
      expect(body.merchantOrderId).toBe("ORD-2026-0001");
      expect(body.orderValue).toBe("45000");
      expect(body.mobile).toBe("9876543210");
      expect(body.firstName).toBe("Vikram");
      expect(body.lastName).toBe("Kumar");
      expect(body.shippingAddress).toEqual({
        addressLine1: "123 Riders Lane",
        zip: 560001,
        city: "Bengaluru",
        state: "Karnataka",
      });
      expect(body.billingAddress).toEqual(body.shippingAddress);
      expect(body.products).toHaveLength(1);
      expect(body.products[0].sku).toBe("HLMT-AGV-K6");
      expect(body.products[0].unitPrice).toBe(45000);
      expect(body.products[0].quantity).toBe(1);
      expect(body.merchantConfirmationUrl).toContain("/webhook/snapmint/success");
      expect(body.merchantFailureUrl).toContain("/webhook/snapmint/failure");

      fetchSpy.mockRestore();
    });

    it("should reject checkout if customer phone number is invalid / missing", async () => {
      const invalidOrder = {
        ...mockOrder,
        shippingAddress: {
          ...mockOrder.shippingAddress,
          phone: "123", // Invalid phone
        },
      };

      await expect(gateway.createOrder(invalidOrder, 45000)).rejects.toThrow(
        "A valid 10-digit Indian mobile number is mandatory"
      );
    });

    it("should handle ORDER_VALUE_LT_MIN error gracefully", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          status: "Failed",
          code: "ORDER_VALUE_LT_MIN",
          message: "Order value is less than minimum eligible amount",
        }),
      } as any);

      await expect(gateway.createOrder(mockOrder, 3000)).rejects.toThrow(
        /less than minimum eligible amount/
      );

      fetchSpy.mockRestore();
    });

    it("should handle DUPLICATE_MERCHANT_OID conflict", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({
          status: "Failed",
          code: "DUPLICATE_MERCHANT_OID",
          message: "Order with this merchant order id already exists",
        }),
      } as any);

      await expect(gateway.createOrder(mockOrder, 45000)).rejects.toThrow(
        /already been submitted to Snapmint/
      );

      fetchSpy.mockRestore();
    });

    it("should handle network exception gracefully", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockRejectedValue(new Error("Connection refused"));

      await expect(gateway.createOrder(mockOrder, 45000)).rejects.toThrow(
        /Snapmint service unavailable/
      );

      fetchSpy.mockRestore();
    });
  });

  describe("verifyPayment — Callback Verification", () => {
    it("should succeed when status is Success", async () => {
      const mockPayment: any = { amount: 45000 };
      const verificationData = {
        status: "Success",
        id: "153842263",
        token: "snap_token_123",
        message: "Success",
      };

      const result = await gateway.verifyPayment(mockPayment, verificationData);
      expect(result.success).toBe(true);
      expect(result.gatewayPaymentId).toBe("153842263");
      expect(result.message).toBe("Payment verified successfully");
    });

    it("should fail when status is Failed", async () => {
      const mockPayment: any = { amount: 45000 };
      const verificationData = {
        status: "Failed",
        id: "153842263",
        message: "Customer rejected EMI terms",
      };

      const result = await gateway.verifyPayment(mockPayment, verificationData);
      expect(result.success).toBe(false);
      expect(result.message).toContain("Payment rejected with status: Failed");
    });

    it("should fail when status is missing", async () => {
      const mockPayment: any = { amount: 45000 };
      const result = await gateway.verifyPayment(mockPayment, {});
      expect(result.success).toBe(false);
      expect(result.message).toBe("Missing Snapmint payment status");
    });

    it("should verify successfully when status is AUTHORIZED", async () => {
      const mockPayment: any = { amount: 45000 };
      const result = await gateway.verifyPayment(mockPayment, { order_status: "AUTHORIZED", id: "snap_auth_123" });
      expect(result.success).toBe(true);
      expect(result.gatewayPaymentId).toBe("snap_auth_123");
    });

    it("should reject verification if amount is tampered", async () => {
      const mockPayment: any = { amount: 45000 };
      const result = await gateway.verifyPayment(mockPayment, { status: "Success", id: "snap_123", orderValue: "100" });
      expect(result.success).toBe(false);
      expect(result.message).toBe("Amount mismatch detected");
    });
  });

  describe("handleWebhook — Callback & Webhook Processing", () => {
    it("should emit payment.captured when webhook status is AUTHORIZED", async () => {
      const webhookBody = {
        order_status: "AUTHORIZED",
        merchantOrderId: "ORD-2026-0001",
        id: "153842263",
        orderValue: "45000",
      };

      const result = await gateway.handleWebhook({}, JSON.stringify(webhookBody));
      expect(result.event).toBe("payment.captured");
      expect(result.gatewayOrderId).toBe("ORD-2026-0001");
    });

    it("should emit payment.captured on successful JSON payload", async () => {
      const webhookBody = {
        status: "Success",
        merchantOrderId: "ORD-2026-0001",
        id: "153842263",
        token: "tok_xyz",
        orderValue: "45000",
        message: "Success",
      };

      const result = await gateway.handleWebhook({}, JSON.stringify(webhookBody));
      expect(result.event).toBe("payment.captured");
      expect(result.gatewayOrderId).toBe("ORD-2026-0001");
      expect(result.id).toBe("153842263");
      expect(result.payload.amount).toBe(45000);
    });

    it("should handle URL-encoded query parameters from redirect callback", async () => {
      const queryParams = "status=Success&merchant_order_id=ORD-2026-0001&id=153842263&order_value=45000&message=Success";

      const result = await gateway.handleWebhook({}, queryParams);
      expect(result.event).toBe("payment.captured");
      expect(result.gatewayOrderId).toBe("ORD-2026-0001");
      expect(result.id).toBe("153842263");
      expect(result.payload.amount).toBe(45000);
    });

    it("should emit payment.failed when transaction status is not successful", async () => {
      const webhookBody = {
        status: "Failed",
        merchantOrderId: "ORD-2026-0001",
        id: "153842263",
        message: "Cardless EMI declined",
      };

      const result = await gateway.handleWebhook({}, JSON.stringify(webhookBody));
      expect(result.event).toBe("payment.failed");
      expect(result.gatewayOrderId).toBe("ORD-2026-0001");
      expect(result.id).toBe("153842263:payment.failed");
      expect(result.payload.isCancelled).toBe(false);
    });

    it("should emit payment.pending when Snapmint webhook is in_progress or pending", async () => {
      const webhookBody = {
        status: "in_progress",
        merchantOrderId: "ORD-2026-0001",
        id: "153842264",
        message: "Loan under bank review",
      };

      const result = await gateway.handleWebhook({}, JSON.stringify(webhookBody));
      expect(result.event).toBe("payment.pending");
      expect(result.id).toBe("153842264:payment.pending");
      expect(result.payload.isCancelled).toBe(false);
    });

    it("should flag isCancelled=true when Snapmint webhook status is cancelled", async () => {
      const webhookBody = {
        status: "cancelled",
        merchantOrderId: "ORD-2026-0001",
        id: "153842265",
        message: "Cancelled by customer",
      };

      const result = await gateway.handleWebhook({}, JSON.stringify(webhookBody));
      expect(result.event).toBe("payment.failed");
      expect(result.id).toBe("153842265:payment.failed");
      expect(result.payload.isCancelled).toBe(true);
    });

    it("should reject malformed JSON webhook body cleanly", async () => {
      await expect(gateway.handleWebhook({}, "{broken-json")).rejects.toThrow("Malformed Snapmint webhook payload");
    });

    it("should preserve NaN when Snapmint webhook amount is non-numeric so tampering guard rejects it", async () => {
      const result = await gateway.handleWebhook(
        {},
        JSON.stringify({ status: "Success", merchantOrderId: "ORD-TAMPER", id: "153899", orderValue: "not-a-number" })
      );
      expect(Number.isNaN(result.payload.amount)).toBe(true);
    });

    it("should throw AppError when payload is missing order ID and transaction ID", async () => {
      const emptyPayload = { status: "Success" };
      await expect(gateway.handleWebhook({}, JSON.stringify(emptyPayload))).rejects.toThrow(
        "Invalid Snapmint webhook payload"
      );
    });
  });

  describe("getPaymentStatus & initiateRefund", () => {
    it("should handle network exception during getPaymentStatus gracefully", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockRejectedValue(new Error("Network timeout"));

      const result = await gateway.getPaymentStatus("ORD-2026-0001");
      expect(result.status).toBe("network_error");
      expect(result.error).toBe("Network timeout");

      fetchSpy.mockRestore();
    });

    it("should execute refund via S2S API and return refund ID", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          status: "refunded",
          refund_id: "snap_ref_777",
          message: "Refund processed successfully",
        }),
      } as any);

      const mockPayment: any = {
        amount: 45000,
        gatewayOrderId: "ORD-2026-0001",
      };

      const result = await gateway.initiateRefund(mockPayment, 15000);
      expect(result.success).toBe(true);
      expect(result.refundId).toBe("snap_ref_777");

      // Verify refund request (v20250722 p.12)
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, options] = fetchSpy.mock.calls[0]!;
      expect(url).toBe("https://sandboxapi.snapmint.com/v1/merchants/orders/refund_order");
      const body = JSON.parse(options!.body as string);
      expect(body.order_id).toBe("ORD-2026-0001");
      expect(body.refund_amount).toBe("15000.00");
      expect(body.merchant_refund_id).toMatch(/^ref_ORD-2026-0001_/);

      fetchSpy.mockRestore();
    });

    it("should call v20250722 order_status endpoint with query param order_id", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        text: async () =>
          JSON.stringify({
            status: "success",
            order_status: "CAPTURED",
            order_id: "ORD-2026-0001",
            snapmint_id: 2497,
          }),
      } as any);

      const status = await gateway.getPaymentStatus("ORD-2026-0001");
      expect(status.order_status).toBe("CAPTURED");
      expect(status.snapmint_id).toBe(2497);
      const [url, options] = fetchSpy.mock.calls[0]!;
      expect(url).toBe("https://sandboxapi.snapmint.com/v1/merchants/orders/order_status?order_id=ORD-2026-0001");
      expect((options!.headers as any).Authorization).toBe("Bearer WiG-6A3P");
      fetchSpy.mockRestore();
    });

    it("should verify SHA-512 checksum_hash and accept snapmint_id on v20250722 webhooks", async () => {
      const crypto = await import("crypto");
      const payload: any = {
        status: "success",
        order_id: "ORD-2026-0001",
        order_value: 45000,
        full_name: "Vikram Kumar",
        email: "rider@store4riders.com",
        snapmint_id: 2392821,
      };
      payload.checksum_hash = crypto
        .createHash("sha512")
        .update(
          `WiG-6A3P|${payload.status}|${payload.order_id}|${payload.order_value}|${payload.full_name}|${payload.email}|nLRGPKDo`
        )
        .digest("hex");

      const valid = await gateway.handleWebhook({}, JSON.stringify(payload));
      expect(valid.event).toBe("payment.captured");
      expect(valid.id).toBe("2392821");

      await expect(
        gateway.handleWebhook({}, JSON.stringify({ ...payload, order_value: 1 }))
      ).rejects.toThrow("Invalid Snapmint webhook checksum");
    });

    it("should normalize x-forwarded-for IP, reject empty products, and handle non-JSON 403 responses", async () => {
      await expect(gateway.createOrder({ ...mockOrder, items: [] }, 45000)).rejects.toThrow(
        "At least one product is required"
      );

      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        text: async () => JSON.stringify({ url: "https://pay.sandbox.snapmint.com?id=1&token=t" }),
      } as any);
      await gateway.createOrder({ ...mockOrder, clientIp: "::ffff:103.21.58.10, 10.0.0.1" }, 45000);
      const sentBody = JSON.parse(fetchSpy.mock.calls[0]![1]!.body as string);
      expect(sentBody.ip).toBe("103.21.58.10");

      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 403,
        text: async () => "<html>403 Forbidden</html>",
      } as any);
      await expect(gateway.createOrder(mockOrder, 45000)).rejects.toThrow(/IP whitelisting/i);

      fetchSpy.mockRestore();
    });

    it("should handle refund rejection from gateway", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: false,
        json: async () => ({
          success: false,
          message: "Transaction already refunded",
        }),
      } as any);

      const mockPayment: any = {
        amount: 45000,
        gatewayOrderId: "ORD-2026-0001",
      };

      const result = await gateway.initiateRefund(mockPayment);
      expect(result.success).toBe(false);
      expect(result.message).toBe("Transaction already refunded");

      fetchSpy.mockRestore();
    });

    it("should emit refund.processed for Snapmint refunded webhook and pass real clientIp on createOrder", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        json: async () => ({ status: "Success", url: "https://pay.snapmint.com/session" }),
      } as any);

      await gateway.createOrder({ ...mockOrder, clientIp: "103.21.58.10" }, 45000);
      const sentBody = JSON.parse(fetchSpy.mock.calls[0]![1]!.body as string);
      expect(sentBody.ip).toBe("103.21.58.10");
      fetchSpy.mockRestore();

      const refundEvent = await gateway.handleWebhook(
        {},
        JSON.stringify({ status: "refunded", merchantOrderId: "ORD-2026-0001", id: "153842269", orderValue: "15000" })
      );
      expect(refundEvent.event).toBe("refund.processed");
      expect(refundEvent.payload.amount).toBe(15000);
    });
  });

  describe("v20250722 Optional APIs (Refund Status, Visibility, Plans)", () => {
    it("should query refund_status API with order_id and Bearer token (§6.4)", async () => {
      await expect(gateway.getRefundStatus({})).rejects.toThrow(/At least one/);

      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        text: async () =>
          JSON.stringify({
            status: "Success",
            order_id: "ORD-2026-0001",
            order_status: "REFUNDED",
            refund_array: [{ refund_id: 129, refund_amount: 10000, status: "completed" }],
          }),
      } as any);

      const res = await gateway.getRefundStatus({ orderId: "ORD-2026-0001" });
      expect(res.order_status).toBe("REFUNDED");
      const [url, options] = fetchSpy.mock.calls[0]!;
      expect(url).toBe("https://sandboxapi.snapmint.com/v1/merchants/orders/refund_status?order_id=ORD-2026-0001");
      expect((options!.headers as any).Authorization).toBe("Bearer WiG-6A3P");
      fetchSpy.mockRestore();
    });

    it("should call check_visibility with numeric mobile/zip and cap order_value at 10000 (§8)", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        text: async () => JSON.stringify({ status: "success", visible: true }),
      } as any);

      const res = await gateway.checkVisibility({
        mobile: "+91 7069251357",
        orderValue: 45000,
        fullName: "John Doe",
        email: "john@snapmint.com",
        shippingZip: "395006",
        shippingAddressLine1: "Flat 101, Sector 123",
        shippingCity: "Mumbai",
        shippingState: "Maharashtra",
      });

      expect(res).toEqual({ status: "success", visible: true });
      const [url, options] = fetchSpy.mock.calls[0]!;
      expect(url).toBe("https://sandboxapi.snapmint.com/v1/merchants/orders/check_visibility?mobile=7069251357");
      const body = JSON.parse(options!.body as string);
      expect(body.mobile).toBe(7069251357);
      expect(body.order_value).toBe(10000);
      expect(body.shipping_zip).toBe(395006);
      fetchSpy.mockRestore();
    });

    it("should call merchant_plans v2 on sandbox with token header (§9)", async () => {
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        text: async () =>
          JSON.stringify({
            status: "Success",
            merchant_id: 2025,
            plans: [{ tenure: 2, dp_rate: 0.333333, dp_type: "fixed", min_order_value: 10, max_order_value: 200000 }],
          }),
      } as any);

      const res = await gateway.getMerchantPlans();
      expect(res.status).toBe("Success");
      expect(res.plans).toHaveLength(1);
      const [url, options] = fetchSpy.mock.calls[0]!;
      expect(url).toBe("https://sandboxapi.snapmint.com/v2/public/merchant_plans?merchant_id=2025");
      expect((options!.headers as any).token).toBe("WiG-6A3P");
      fetchSpy.mockRestore();
    });
  });
});
