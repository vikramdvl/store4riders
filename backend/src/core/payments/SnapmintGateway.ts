import crypto from "crypto";
import { PaymentGateway, GatewayOrderResult, VerifyPaymentResult, RefundResult } from "./PaymentGateway";
import { IOrder, IPayment } from "@store4riders/shared-types";
import { ENV } from "../config/env";
import { AppError } from "../errors/AppError";
import { logger } from "../utils/logger";
import { extractValidCustomerEmail } from "@store4riders/shared-utils";

/**
 * Snapmint Cardless EMI — Server-to-Server Integration (Document Version 20250722)
 *
 * Flow:
 *   1. Backend POSTs JSON to `https://pay.snapmint.com/api/pub/carts` (live)
 *      or `https://pay.sandbox.snapmint.com/api/pub/carts` (sandbox).
 *      Accessible only from merchant's whitelisted server IP.
 *   2. Snapmint returns `{ url }`.
 *   3. Frontend redirects the user to `url`.
 *   4. After payment, Snapmint redirects user to merchantConfirmationUrl / merchantFailureUrl
 *      and posts S2S webhook (with SHA-512 `checksum_hash`) to the configured webhook URL.
 *
 * Post-authorization APIs (`Authorization: Bearer <token>`):
 *   - Order Status: GET /v1/merchants/orders/order_status?order_id=...
 *   - Refund: POST /v1/merchants/orders/refund_order
 *   - Refund Status: GET /v1/merchants/orders/refund_status
 *   - Visibility: POST /v1/merchants/orders/check_visibility?mobile=...
 *   - Plans: GET /v2/public/merchant_plans (sandbox) | /v1/public/merchant_plans (live)
 */
export class SnapmintGateway implements PaymentGateway {

  private getCredentials() {
    // SNAPMINT_MERCHANT_ID = Merchant Key (e.g. nLRGPKDo) — used as merchantId in the old naming
    const merchantKey = (ENV.SNAPMINT_MERCHANT_ID || process.env.SNAPMINT_MERCHANT_ID || "").trim();
    // SNAPMINT_SECRET = Merchant Token (e.g. WiG-6A3P) — used as merchantPassword in V3
    const merchantToken = (ENV.SNAPMINT_SECRET || process.env.SNAPMINT_SECRET || "").trim();
    // SNAPMINT_MID = Numeric MID (e.g. 2025) — the actual merchantId for V3 S2S API
    // Fall back to SNAPMINT_MERCHANT_ID if SNAPMINT_MID is not explicitly set
    const mid = (ENV.SNAPMINT_MID || process.env.SNAPMINT_MID || ENV.SNAPMINT_MERCHANT_ID || process.env.SNAPMINT_MERCHANT_ID || "").trim();

    const isPlaceholder = (val: string) => !val || val.startsWith("your_") || val.includes("placeholder");
    if (isPlaceholder(mid) || isPlaceholder(merchantToken)) {
      throw new AppError("Snapmint credentials (SNAPMINT_MID, SNAPMINT_SECRET) in backend/.env are missing or unconfigured.", 400);
    }

    const isLive = (ENV.SNAPMINT_MODE || process.env.SNAPMINT_MODE || "test").trim().toLowerCase() === "live";

    // Checkout 3.0 S2S endpoints (Cardless EMI Integration Document v20250722)
    const s2sApiUrl = isLive
      ? "https://pay.snapmint.com/api/pub/carts"
      : "https://pay.sandbox.snapmint.com/api/pub/carts";
    const apiBaseUrl = isLive
      ? "https://api.snapmint.com"
      : "https://sandboxapi.snapmint.com";

    return { merchantKey, merchantToken, mid, isLive, s2sApiUrl, apiBaseUrl };
  }

  /**
   * Creates a Snapmint Checkout 3.0 session via S2S API.
   * Returns the checkout redirect URL for the frontend.
   */
  async createOrder(order: IOrder, amount: number): Promise<GatewayOrderResult> {
    const { merchantToken, mid, s2sApiUrl } = this.getCredentials();

    // Minimum order value — strictly from admin panel (DB settings passed via order)
    const configuredMin = Number((order as any)?.snapmintMinOrderValue) || 0;
    if (configuredMin > 0 && amount < configuredMin) {
      throw new AppError(
        `Snapmint Cardless EMI is applicable on orders above ₹${configuredMin.toLocaleString("en-IN")} (Current order: ₹${Math.round(amount)}). Please choose another payment method or add more items to your cart.`,
        400
      );
    }

    const orderId = String(order.orderNumber || (order as any)._id || order.id);

    const shipping = order.shippingAddress;

    const nameParts = (shipping?.fullName || "").trim().split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || "Valued";
    const middleName = nameParts.length >= 3 ? nameParts.slice(1, -1).join(" ") : "";
    const lastName = nameParts.length >= 2 ? nameParts[nameParts.length - 1]! : "Customer";
    const email = extractValidCustomerEmail(order) || "";
    const billing = (order as any).billingAddress || shipping;
    const addressLine1 = ((shipping as any)?.addressLine1 || shipping?.street || "").trim();
    const addressLine2 = ((shipping as any)?.addressLine2 || "").trim();
    const city = (shipping?.city || "").trim();
    const state = (shipping?.state || "").trim();
    const zip = (shipping?.pincode || "").replace(/\D/g, "").slice(0, 6);

    if (!addressLine1 || !city || !state || zip.length !== 6) {
      throw new AppError(
        "Complete shipping address (street address, city, state, and 6-digit PIN code) is mandatory for Snapmint Cardless EMI.",
        400
      );
    }

    const billingLine1 = ((billing as any)?.addressLine1 || billing?.street || addressLine1).trim();
    const billingLine2 = ((billing as any)?.addressLine2 || "").trim();
    const billingCity = (billing?.city || city).trim();
    const billingState = (billing?.state || state).trim();
    const billingZipRaw = (billing?.pincode || zip).replace(/\D/g, "").slice(0, 6);
    const billingZip = billingZipRaw.length === 6 ? Number(billingZipRaw) : Number(zip);

    // Mobile number is mandatory for Snapmint credit scoring & OTP verification
    const rawPhone = (shipping?.phone || (order as any).phone || "").replace(/\D/g, "");
    const phoneNumber = rawPhone.slice(-10);
    if (!phoneNumber || phoneNumber.length !== 10) {
      throw new AppError("A valid 10-digit Indian mobile number is mandatory for Snapmint Cardless EMI verification.", 400);
    }

    const rawApiUrl = (ENV.API_URL || ENV.NEXT_PUBLIC_API_URL || ENV.FRONTEND_URL || "").trim();
    if (!rawApiUrl) {
      throw new AppError("API_URL or FRONTEND_URL is not configured for Snapmint callbacks.", 500);
    }
    const cleanApiBase = rawApiUrl.replace(/\/api\/v1\/?$/, "").replace(/\/$/, "");

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new AppError("Invalid order amount for Snapmint checkout.", 400);
    }

    // Prepare line items for Snapmint risk underwriting (v20250722: unitPrice & quantity are numbers)
    const products = (order.items || []).map((item) => {
      const imageUrl = String((item as any).image || "").trim();
      return {
        sku: item.sku || "SKU",
        name: (item.name || "Product").slice(0, 100),
        quantity: Number(item.quantity || 1),
        unitPrice: Number(item.unitPrice || (item as any).price || 0),
        itemUrl: `${cleanApiBase}/products/${(item as any).slug || item.sku || "product"}`,
        ...(imageUrl ? { imageUrl } : {}),
      };
    });

    if (products.length === 0) {
      throw new AppError("At least one product is required for Snapmint checkout.", 400);
    }

    const numericMid = Number(mid);
    const parsedZip = Number(zip);
    const shippingAddressPayload = {
      addressLine1,
      ...(addressLine2 ? { addressLine2 } : {}),
      zip: parsedZip,
      city,
      state,
    };
    const billingAddressPayload = {
      addressLine1: billingLine1,
      ...(billingLine2 ? { addressLine2: billingLine2 } : {}),
      zip: billingZip,
      city: billingCity,
      state: billingState,
    };

    const firstIpToken = String((order as any).clientIp || "").split(",")[0]?.trim() || "";
    const normalizedIp = firstIpToken.replace(/^::ffff:/i, "");
    const clientIp = normalizedIp && normalizedIp !== "::1" ? normalizedIp : "127.0.0.1";

    // Checkout 3.0 S2S payload (v20250722: camelCase JSON, numeric merchantId & zip)
    const snapmintPayload = {
      merchantId: Number.isFinite(numericMid) && numericMid > 0 ? numericMid : mid,
      ...(merchantToken ? { merchantPassword: merchantToken } : {}),
      merchantOrderId: orderId,
      orderValue: String(Math.round(amount)),
      mobile: phoneNumber,
      firstName,
      middleName,
      lastName,
      email: email || undefined,
      billingAddress: billingAddressPayload,
      shippingAddress: shippingAddressPayload,
      ip: clientIp,
      merchantConfirmationUrl: `${cleanApiBase}/api/v1/orders/webhook/snapmint/success`,
      merchantFailureUrl: `${cleanApiBase}/api/v1/orders/webhook/snapmint/failure`,
      products,
    };

    logger.info("Snapmint V3 S2S createOrder request", {
      orderId,
      amount,
      mid,
      s2sApiUrl,
    });

    try {
      const response = await fetch(s2sApiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify(snapmintPayload),
        signal: AbortSignal.timeout(15000),
      });

      const rawText = typeof response.text === "function" ? await response.text() : JSON.stringify(await response.json());
      let result: any = {};
      try {
        result = rawText ? JSON.parse(rawText) : {};
      } catch {
        logger.error("Snapmint V3 S2S returned non-JSON response", {
          orderId,
          status: response.status,
          snippet: rawText.slice(0, 200),
        });
        throw new AppError(
          `Snapmint returned an unexpected response (HTTP ${response.status}). Please verify server IP whitelisting.`,
          response.status >= 500 ? 502 : 400
        );
      }

      if (response.ok && result.url) {
        logger.info("Snapmint V3 S2S session created", {
          orderId,
          checkoutUrl: result.url,
        });

        return {
          gatewayOrderId: orderId,
          gatewayResponse: {
            redirectUrl: result.url,
            snapmintOrderUrl: result.redirect_url || result.url,
          },
        };
      }

      // Handle known error codes (v20250722 p.7–8)
      const errorCode = result.code || "";
      const errorMsg = result.message || "Snapmint checkout creation failed";

      if (errorCode === "ORDER_VALUE_LT_MIN") {
        throw new AppError(
          `Snapmint Gateway: ${errorMsg}`,
          400
        );
      }

      if (errorCode === "DUPLICATE_MERCHANT_OID" || errorCode === "DUP_MERCHANT_OID") {
        throw new AppError(
          "This order has already been submitted to Snapmint. Please use a unique order ID.",
          409
        );
      }

      if (errorCode === "INVALID_MID") {
        throw new AppError(
          "Snapmint merchantId (SNAPMINT_MID) is invalid or inactive. Please verify numeric MID in backend/.env.",
          400
        );
      }

      logger.error("Snapmint V3 S2S createOrder rejected", { result, orderId });

      // If Snapmint API returns its own min-order error (their platform limit)
      const lowerMsg = errorMsg.toLowerCase();
      if (lowerMsg.includes("minimum") || lowerMsg.includes("min order") || lowerMsg.includes("order value") || lowerMsg.includes("below")) {
        throw new AppError(`Snapmint: ${errorMsg}`, 400);
      }

      throw new AppError(`Snapmint: ${errorMsg}`, response.status >= 500 ? 502 : 400);

    } catch (error: any) {
      if (error instanceof AppError) throw error;
      logger.error("Snapmint V3 S2S createOrder network error", { error: error.message, orderId });
      throw new AppError(`Snapmint service unavailable: ${error.message}`, 502);
    }
  }

  /**
   * Verifies payment callback from Snapmint redirect (merchantConfirmationUrl / merchantFailureUrl).
   * Checkout 3.0 redirects include query params: id, message, status, token.
   */
  async verifyPayment(payment: IPayment, verificationData: any): Promise<VerifyPaymentResult> {
    const { status, id, message, order_id, token } = verificationData;

    const statusVal = status || verificationData.order_status || "";
    if (!statusVal) {
      return { success: false, message: "Missing Snapmint payment status" };
    }

    const rawStatus = String(statusVal).toLowerCase();
    const rawMessage = String(message || "").toLowerCase();

    const isSuccess = rawStatus === "success" ||
                      rawStatus === "completed" ||
                      rawStatus === "authorized" ||
                      rawMessage === "success" ||
                      rawMessage === "authorized";

    const reportedAmount = verificationData.orderValue || verificationData.order_value || verificationData.amount;
    if (reportedAmount !== undefined && reportedAmount !== null && reportedAmount !== "") {
      const parsedAmount = Number(reportedAmount);
      if (!isNaN(parsedAmount) && Math.round(parsedAmount * 100) < Math.round(payment.amount * 100)) {
        logger.error(`Snapmint amount mismatch: expected ${payment.amount}, got ${parsedAmount}`);
        return { success: false, message: "Amount mismatch detected" };
      }
    }

    return {
      success: isSuccess,
      gatewayPaymentId: id ? String(id) : token ? String(token) : undefined,
      message: isSuccess
        ? "Payment verified successfully"
        : `Payment rejected with status: ${status} — ${message || ""}`,
    };
  }

  /**
   * Handles asynchronous webhooks from Snapmint.
   * Checkout 3.0 callbacks are form-urlencoded POST or query params on redirect.
   */
  async handleWebhook(headers: any, body: any): Promise<any> {
    let parsed: any = {};
    if (typeof body === "string") {
      try {
        if (body.trim().startsWith("{")) {
          parsed = JSON.parse(body);
        } else {
          const params = new URLSearchParams(body);
          parsed = Object.fromEntries(params.entries());
        }
      } catch (err: any) {
        throw new AppError("Malformed Snapmint webhook payload", 400);
      }
    } else {
      parsed = body;
    }

    // Verify SHA-512 checksum when Snapmint S2S webhook provides checksum_hash (v20250722 p.18)
    if (parsed.checksum_hash) {
      const merchantToken = (ENV.SNAPMINT_SECRET || process.env.SNAPMINT_SECRET || "").trim();
      const merchantKey = (ENV.SNAPMINT_MERCHANT_ID || process.env.SNAPMINT_MERCHANT_ID || "").trim();
      if (merchantToken && merchantKey) {
        const hashInput = [
          merchantToken,
          parsed.status ?? "",
          parsed.order_id ?? parsed.merchantOrderId ?? "",
          parsed.order_value ?? parsed.orderValue ?? "",
          parsed.full_name ?? "",
          parsed.email ?? "",
          merchantKey,
        ].join("|");
        const expectedHex = crypto.createHash("sha512").update(hashInput).digest("hex").toLowerCase();
        const receivedHex = String(parsed.checksum_hash).trim().toLowerCase();
        const expectedBuf = Buffer.from(expectedHex, "utf8");
        const receivedBuf = Buffer.from(receivedHex, "utf8");
        if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
          logger.error("Snapmint webhook checksum mismatch", {
            orderId: parsed.order_id || parsed.merchantOrderId,
            hasToken: Boolean(merchantToken),
            hasMerchantKey: Boolean(merchantKey),
          });
          throw new AppError("Invalid Snapmint webhook checksum", 401);
        }
      }
    }

    const { status, id, message, amount } = parsed;
    const resolvedOrderId =
      parsed.merchantOrderId ||
      parsed.merchant_order_id ||
      parsed.merchant_oid ||
      parsed.order_id ||
      parsed.orderId ||
      parsed.orderNumber ||
      "";

    const resolvedPaymentId = id
      ? String(id)
      : parsed.snapmint_id !== undefined && parsed.snapmint_id !== null && String(parsed.snapmint_id).trim()
      ? String(parsed.snapmint_id)
      : parsed.token
      ? String(parsed.token)
      : undefined;

    if (!resolvedOrderId && !resolvedPaymentId) {
      throw new AppError("Invalid Snapmint webhook payload: missing order_id or id", 400);
    }

    const statusVal = parsed.order_status || parsed.status || parsed.payment_status || "";
    const rawStatus = String(statusVal).trim().toLowerCase();
    const rawMessage = String(message || "").trim().toLowerCase();

    const isRefund =
      rawStatus === "refunded" ||
      rawStatus === "refund" ||
      rawStatus === "partially_refunded" ||
      rawMessage.includes("refund");

    const isDisputed =
      !isRefund &&
      (rawStatus.includes("chargeback") || rawStatus.includes("dispute"));

    const isSuccessful =
      !isRefund &&
      !isDisputed &&
      (rawStatus === "success" ||
        rawStatus === "completed" ||
        rawStatus === "authorized" ||
        rawStatus === "captured" ||
        rawStatus === "settled" ||
        rawMessage === "success" ||
        rawMessage === "authorized");

    const isPending =
      !isRefund &&
      !isDisputed &&
      !isSuccessful &&
      (!rawStatus ||
        rawStatus === "pending" ||
        rawStatus === "pending_status" ||
        rawStatus === "initiated" ||
        rawStatus === "in_progress" ||
        rawStatus === "in progress" ||
        rawStatus === "processing" ||
        rawStatus === "awaited" ||
        rawMessage.includes("pending") ||
        rawMessage.includes("in progress"));

    const isCancelled =
      !isRefund &&
      !isDisputed &&
      !isSuccessful &&
      !isPending &&
      (rawStatus === "cancelled" ||
        rawStatus === "canceled" ||
        rawStatus === "voided" ||
        rawStatus === "aborted" ||
        rawStatus === "dropped" ||
        rawStatus === "abandoned" ||
        rawMessage.includes("cancel") ||
        rawMessage.includes("abort") ||
        rawMessage.includes("drop"));

    const eventName = isRefund
      ? "refund.processed"
      : isDisputed
      ? "payment.disputed"
      : isSuccessful
      ? "payment.captured"
      : isPending
      ? "payment.pending"
      : "payment.failed";

    const deterministicHash = crypto
      .createHash("sha256")
      .update(`snap:${resolvedOrderId}:${eventName}:${rawStatus}:${amount ?? ""}`)
      .digest("hex")
      .slice(0, 20);
    // Namespace non-captured event IDs so an early pending/failed notification never blocks a later capture
    const baseEventId = resolvedPaymentId || (resolvedOrderId ? `snap_${resolvedOrderId}_${deterministicHash}` : `snap_${deterministicHash}`);
    const eventId =
      eventName === "payment.captured"
        ? baseEventId
        : isRefund
        ? `refund:${baseEventId}:${parsed.orderValue ?? parsed.order_value ?? amount ?? ""}`
        : `${baseEventId}:${eventName}`;

    const rawAmountVal = parsed.orderValue ?? parsed.order_value ?? amount;
    const parsedAmount =
      rawAmountVal !== undefined && rawAmountVal !== null && rawAmountVal !== ""
        ? Number(rawAmountVal)
        : 0;

    return {
      event: eventName,
      gatewayOrderId: resolvedOrderId ? String(resolvedOrderId) : `snap_${resolvedPaymentId}`,
      id: eventId,
      payload: {
        id: resolvedPaymentId,
        refundId: isRefund ? parsed.refund_id || resolvedPaymentId : undefined,
        disputeId: isDisputed ? parsed.dispute_id || resolvedPaymentId || resolvedOrderId : undefined,
        amount: parsedAmount,
        status: status ?? statusVal,
        message: message,
        isCancelled,
      },
    };
  }

  /**
   * Queries Snapmint Server-to-Server Order Status API (v20250722 p.10–11).
   */
  async getPaymentStatus(gatewayOrderId: string): Promise<any> {
    const { merchantToken, apiBaseUrl } = this.getCredentials();

    try {
      const response = await fetch(
        `${apiBaseUrl}/v1/merchants/orders/order_status?order_id=${encodeURIComponent(gatewayOrderId)}`,
        {
          method: "GET",
          headers: {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Authorization": `Bearer ${merchantToken}`,
          },
          signal: AbortSignal.timeout(10000),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        logger.error("Snapmint S2S order status query failed", { status: response.status, errorText });
        return { status: response.status === 404 ? "not_found" : "unknown", error: errorText };
      }

      const rawText = typeof response.text === "function" ? await response.text() : JSON.stringify(await response.json());
      try {
        return rawText ? JSON.parse(rawText) : {};
      } catch {
        return { status: "unknown", error: "Non-JSON response from Snapmint order status API" };
      }
    } catch (error: any) {
      logger.error("Snapmint S2S status check network exception", { error: error.message });
      return { status: "network_error", error: error.message };
    }
  }

  /**
   * Initiates full or partial refunds via Snapmint S2S Refund API (v20250722 p.12–13).
   */
  async initiateRefund(payment: IPayment, amount?: number): Promise<RefundResult> {
    const { merchantToken, apiBaseUrl } = this.getCredentials();

    const refundAmount = amount !== undefined ? amount : payment.amount;
    const orderId = payment.gatewayOrderId;

    if (!orderId) {
      throw new AppError("Gateway Order ID is required for Snapmint refund", 400);
    }

    const merchantRefundId = `ref_${orderId}_${Date.now()}`;

    try {
      const response = await fetch(`${apiBaseUrl}/v1/merchants/orders/refund_order`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
          "Authorization": `Bearer ${merchantToken}`,
        },
        body: JSON.stringify({
          order_id: orderId,
          refund_amount: Number(refundAmount).toFixed(2),
          merchant_refund_id: merchantRefundId,
        }),
        signal: AbortSignal.timeout(15000),
      });

      const rawText = typeof response.text === "function" ? await response.text() : JSON.stringify(await response.json());
      let result: any = {};
      try {
        result = rawText ? JSON.parse(rawText) : {};
      } catch {
        logger.error("Snapmint refund returned non-JSON response", { status: response.status, snippet: rawText.slice(0, 200) });
        return { success: false, message: `Unexpected Snapmint refund response (HTTP ${response.status})` };
      }

      const normalizedStatus = String(result.status || "").toLowerCase();
      const normalizedRefundStatus = String(result.refund_status || "").toLowerCase();
      if (
        response.ok &&
        normalizedRefundStatus !== "rejected" &&
        (result.success || normalizedStatus === "refunded" || normalizedStatus === "success")
      ) {
        return {
          success: true,
          refundId: result.refund_id !== undefined ? String(result.refund_id) : merchantRefundId,
          message: result.message || "Snapmint refund processed successfully",
        };
      }

      logger.error("Snapmint refund rejected by gateway", { result, orderId, refundAmount });
      const errCodeSuffix = result.code ? ` [${result.code}]` : "";
      return {
        success: false,
        message: `${result.message || result.error || "Snapmint refund declined"}${errCodeSuffix}`,
      };
    } catch (error: any) {
      logger.error("Snapmint refund network error", { error: error.message });
      return {
        success: false,
        message: error.message || "Failed to communicate with Snapmint refund service",
      };
    }
  }

  /**
   * Queries Snapmint Refund Status API (v20250722 §6.4).
   * Accepts any one of orderId, refundId, or merchantRefundId.
   */
  async getRefundStatus(params: {
    orderId?: string;
    refundId?: string;
    merchantRefundId?: string;
  }): Promise<any> {
    const { merchantToken, apiBaseUrl } = this.getCredentials();

    const query = new URLSearchParams();
    if (params.orderId?.trim()) {
      query.set("order_id", params.orderId.trim());
    } else if (params.refundId?.trim()) {
      query.set("refund_id", params.refundId.trim());
    } else if (params.merchantRefundId?.trim()) {
      query.set("merchant_refund_id", params.merchantRefundId.trim());
    } else {
      throw new AppError("At least one of orderId, refundId, or merchantRefundId is required.", 400);
    }

    const endpoint = `${apiBaseUrl}/v1/merchants/orders/refund_status?${query.toString()}`;
    try {
      const response = await fetch(endpoint, {
        method: "GET",
        headers: {
          "Accept": "application/json",
          "Content-Type": "application/json",
          "Authorization": `Bearer ${merchantToken}`,
        },
        signal: AbortSignal.timeout(10000),
      });

      const rawText = typeof response.text === "function" ? await response.text() : JSON.stringify(await response.json());
      let result: any = {};
      try {
        result = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new AppError(`Unexpected Snapmint refund status response (HTTP ${response.status})`, 502);
      }

      if (!response.ok) {
        logger.error("Snapmint refund status query failed", { status: response.status, result });
        throw new AppError(
          result.message || `Snapmint refund status error (HTTP ${response.status})`,
          response.status >= 500 ? 502 : response.status
        );
      }

      return result;
    } catch (error: any) {
      if (error instanceof AppError) throw error;
      logger.error("Snapmint refund status network error", { error: error.message });
      throw new AppError(`Snapmint refund status unavailable: ${error.message}`, 502);
    }
  }

  /**
   * Checks customer eligibility via Snapmint Visibility API (v20250722 §8).
   * Note per §8.1: For order values above 10,000, pass 10,000.
   */
  async checkVisibility(input: {
    mobile: string;
    orderValue: number;
    fullName: string;
    email: string;
    shippingZip: string;
    shippingAddressLine1: string;
    shippingAddressLine2?: string;
    shippingCity: string;
    shippingState: string;
  }): Promise<{ status: string; visible: boolean; message?: string }> {
    const { merchantToken, apiBaseUrl } = this.getCredentials();

    const phoneDigits = String(input.mobile || "").replace(/\D/g, "").slice(-10);
    if (phoneDigits.length !== 10) {
      throw new AppError("Mobile number must be 10 digits.", 400);
    }

    const zipDigits = String(input.shippingZip || "").replace(/\D/g, "").slice(0, 6);
    if (zipDigits.length !== 6) {
      throw new AppError("Shipping ZIP code must be 6 digits.", 400);
    }

    const orderVal = Number(input.orderValue);
    if (!Number.isFinite(orderVal) || orderVal <= 0) {
      throw new AppError("Order value must be a positive number.", 400);
    }

    // §8.1: API is designed for OV < 10000; cap at 10000 for higher carts
    const effectiveOrderValue = Math.min(Math.round(orderVal), 10000);

    const endpoint = `${apiBaseUrl}/v1/merchants/orders/check_visibility?mobile=${encodeURIComponent(phoneDigits)}`;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
          "Authorization": `Bearer ${merchantToken}`,
        },
        body: JSON.stringify({
          mobile: Number(phoneDigits),
          order_value: effectiveOrderValue,
          full_name: String(input.fullName || "").trim(),
          email: String(input.email || "").trim(),
          shipping_zip: Number(zipDigits),
          shipping_address_line1: String(input.shippingAddressLine1 || "").trim(),
          ...(input.shippingAddressLine2?.trim()
            ? { shipping_address_line2: input.shippingAddressLine2.trim() }
            : {}),
          shipping_city: String(input.shippingCity || "").trim(),
          shipping_state: String(input.shippingState || "").trim(),
        }),
        signal: AbortSignal.timeout(10000),
      });

      const rawText = typeof response.text === "function" ? await response.text() : JSON.stringify(await response.json());
      let result: any = {};
      try {
        result = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new AppError(`Unexpected Snapmint visibility response (HTTP ${response.status})`, 502);
      }

      if (!response.ok || String(result.status || "").toLowerCase() === "error") {
        logger.warn("Snapmint visibility check failed", { status: response.status, result });
        throw new AppError(
          result.message || "Snapmint visibility check failed",
          response.status >= 500 ? 502 : response.ok ? 400 : response.status
        );
      }

      return {
        status: String(result.status || "success"),
        visible: Boolean(result.visible),
        ...(result.message ? { message: String(result.message) } : {}),
      };
    } catch (error: any) {
      if (error instanceof AppError) throw error;
      logger.error("Snapmint visibility network error", { error: error.message });
      throw new AppError(`Snapmint visibility service unavailable: ${error.message}`, 502);
    }
  }

  /**
   * Fetches available EMI plans via Snapmint Plans API (v20250722 §9).
   * Uses v2 on sandbox and v1 on production per §9.1.
   */
  async getMerchantPlans(): Promise<any> {
    const { merchantToken, mid, isLive, apiBaseUrl } = this.getCredentials();

    const plansPath = isLive ? "/v1/public/merchant_plans" : "/v2/public/merchant_plans";
    const endpoint = `${apiBaseUrl}${plansPath}?merchant_id=${encodeURIComponent(mid)}`;

    try {
      const response = await fetch(endpoint, {
        method: "GET",
        headers: {
          "Accept": "application/json",
          "token": merchantToken,
        },
        signal: AbortSignal.timeout(10000),
      });

      const rawText = typeof response.text === "function" ? await response.text() : JSON.stringify(await response.json());
      let result: any = {};
      try {
        result = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new AppError(`Unexpected Snapmint plans response (HTTP ${response.status})`, 502);
      }

      if (!response.ok || String(result.status || "").toLowerCase() === "error") {
        logger.error("Snapmint plans fetch failed", { status: response.status, result });
        throw new AppError(
          result.message || "Failed to fetch Snapmint EMI plans",
          response.status >= 500 ? 502 : response.ok ? 400 : response.status
        );
      }

      return result;
    } catch (error: any) {
      if (error instanceof AppError) throw error;
      logger.error("Snapmint plans network error", { error: error.message });
      throw new AppError(`Snapmint plans service unavailable: ${error.message}`, 502);
    }
  }
}
