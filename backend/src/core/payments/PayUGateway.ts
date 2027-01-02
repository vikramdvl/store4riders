import crypto from "crypto";
import { PaymentGateway, GatewayOrderResult, VerifyPaymentResult, RefundResult } from "./PaymentGateway";
import { IOrder, IPayment } from "@store4riders/shared-types";
import { ENV } from "../config/env";
import { AppError } from "../errors/AppError";
import { logger } from "../utils/logger";
import { getNormalizedHeader } from "../utils/webhookAuth";
import { extractValidCustomerEmail } from "@store4riders/shared-utils";

function timingSafeCompare(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a.toLowerCase());
  const bufB = Buffer.from(b.toLowerCase());
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const PENDING_UNMAPPED_STATUSES = new Set([
  "pending",
  "in progress",
  "in_progress",
  "auth",
]);

function parseWebhookBody(rawBody: string): Record<string, string> {
  const trimmed = (rawBody || "").trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed);
    const out: Record<string, string> = {};
    // Handle PayU Refund ARN Bulk Callback: { "<txnid>": [{ PayuID, RequestID, RefundToken, Amount, Status, bank_arn, ... }] }
    const entries = Object.entries(parsed || {});
    const arnEntry = entries.find(([, val]) => Array.isArray(val) && val.length > 0 && typeof val[0] === "object");
    if (arnEntry) {
      const [txnKey, arr] = arnEntry as [string, Array<Record<string, any>>];
      const item = arr[0] || {};
      if (item.PayuID || item.RequestID || item.bank_arn) {
        out.txnid = txnKey;
        out.action = "refund";
        if (item.PayuID) out.mihpayid = String(item.PayuID);
        if (item.RequestID) out.request_id = String(item.RequestID);
        if (item.RefundToken) out.token = String(item.RefundToken);
        if (item.Amount !== undefined) out.amt = String(item.Amount);
        if (item.Status) out.status = String(item.Status);
        if (item.bank_arn) out.bank_arn = String(item.bank_arn);
        if (item.bank_ref_no) out.bank_ref_num = String(item.bank_ref_no);
        return out;
      }
    }
    for (const [k, v] of entries) {
      if (v !== undefined && v !== null) {
        out[k] = String(v);
      }
    }
    return out;
  }
  const params = new URLSearchParams(rawBody);
  const out: Record<string, string> = {};
  params.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

const PAYU_TXNID_MAX_LENGTH = 25;
const PAYU_PRODUCT_INFO_MAX_LENGTH = 100;
const PAYU_UDF_MAX_LENGTH = 255;

function sanitizePayuText(value: unknown, maxLen: number): string {
  return String(value ?? "")
    .replace(/[^A-Za-z0-9\-_@()/. ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function buildPayuTxnId(rawOrderRef: string): string {
  const trimmed = rawOrderRef.trim();
  const cleaned = trimmed
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");

  if (!cleaned) {
    // PayU txnid MUST be non-empty and strictly <= 25 chars.
    return `T${Date.now()}${crypto.randomBytes(2).toString("hex")}`;
  }

  if (cleaned.length <= PAYU_TXNID_MAX_LENGTH) {
    return cleaned;
  }

  // Compact exchange-fee refs (e.g. OD-S4R-2612100347-EXF-1234 -> OD-S4R-2612100347-E1234)
  // so they stay human-readable and within PayU's 25-character txnid limit.
  const exchangeMatch = cleaned.match(/^(.+)-EXF-([A-Za-z0-9]+)$/i);
  if (exchangeMatch) {
    const compacted = `${exchangeMatch[1]}-E${exchangeMatch[2]}`;
    if (compacted.length <= PAYU_TXNID_MAX_LENGTH) {
      return compacted;
    }
  }

  // Future-proof deterministic cap for any ID > 25 chars while preventing truncation collisions.
  const hashSuffix = crypto.createHash("sha256").update(trimmed).digest("hex").slice(0, 8);
  const prefixMax = PAYU_TXNID_MAX_LENGTH - 1 - hashSuffix.length;
  const prefix = cleaned.slice(0, prefixMax).replace(/[-_]+$/g, "");
  return prefix ? `${prefix}-${hashSuffix}` : `T${hashSuffix}`;
}

export class PayUGateway implements PaymentGateway {
  
  async createOrder(order: IOrder, amount: number): Promise<GatewayOrderResult> {
    const key = (ENV.PAYU_MERCHANT_KEY || process.env.PAYU_MERCHANT_KEY || "").trim();
    const salt = (ENV.PAYU_SALT || process.env.PAYU_SALT || "").trim();

    const isPlaceholder = (val: string) => !val || val.startsWith("your_") || val === "your_payu_key" || val === "your_payu_salt";
    if (isPlaceholder(key) || isPlaceholder(salt)) {
      throw new AppError("PayU credentials in backend/.env are missing or set to placeholder values ('your_payu_key'). Please update backend/.env with your real PayU Merchant Key and Salt.", 400);
    }
    
    const mode = (ENV.PAYU_MODE || process.env.PAYU_MODE || "test").trim().toLowerCase();
    const firstNameMaxLen = mode === "live" ? 60 : 20;

    // Use our real order number as PayU txnid (displayed as Merchant Reference ID on PayU),
    // keeping it strictly <= 25 chars and [A-Za-z0-9_-]. Full reference is also stored in udf1/productinfo.
    const rawOrderRef = String(order.orderNumber || (order as any)._id || order.id || "").trim();
    const txnid = buildPayuTxnId(rawOrderRef);
    const udf1 = sanitizePayuText(rawOrderRef, PAYU_UDF_MAX_LENGTH);
    const productInfo = sanitizePayuText(
      udf1 ? `Store4Riders Order ${udf1}` : "Store4Riders Order",
      PAYU_PRODUCT_INFO_MAX_LENGTH
    );
    const firstName =
      ((order.shippingAddress?.fullName?.split(" ")[0] || "Customer").replace(/\|/g, "").trim() || "Customer").slice(
        0,
        firstNameMaxLen
      );
    const resolvedEmail = extractValidCustomerEmail(order);
    if (!resolvedEmail) {
      throw new AppError("A valid customer email address is required to initiate PayU payment.", 400);
    }
    const email = resolvedEmail
      .replace(/\|/g, "")
      .trim()
      .slice(0, 50);
    
    // PayU expects amount formatted with 2 decimal places (e.g. 5002.26)
    const formattedAmount = Number(amount).toFixed(2);
    const phone = (order.shippingAddress?.phone || (order as any).phone || "").replace(/\D/g, "").slice(-10);

    // PayU Hash formula: sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||salt)
    const hashString = [
      key,
      txnid,
      formattedAmount,
      productInfo,
      firstName,
      email,
      udf1,
      "", // udf2
      "", // udf3
      "", // udf4
      "", // udf5
      "", // udf6
      "", // udf7
      "", // udf8
      "", // udf9
      "", // udf10
      salt,
    ].join("|");
    const hash = crypto.createHash("sha512").update(hashString).digest("hex");

    const rawApiUrl = (ENV.API_URL || ENV.NEXT_PUBLIC_API_URL || ENV.FRONTEND_URL || "").trim();
    if (!rawApiUrl) {
      throw new AppError("API_URL or FRONTEND_URL is not configured. PayU surl/furl cannot be generated.", 500);
    }
    const cleanApiBase = rawApiUrl.replace(/\/api\/v1\/?$/, "").replace(/\/$/, "");

    const actionUrl = mode === "live"
      ? "https://secure.payu.in/_payment"
      : "https://test.payu.in/_payment";

    const shipping = order.shippingAddress;
    const address1 = String(shipping?.street || shipping?.addressLine1 || "").replace(/\|/g, " ").trim().slice(0, 100);
    const city = String(shipping?.city || "").replace(/\|/g, " ").trim().slice(0, 50);
    const state = String(shipping?.state || "").replace(/\|/g, " ").trim().slice(0, 50);
    const country = String(shipping?.country || "").replace(/\|/g, " ").trim().slice(0, 50);
    const zipcode = String(shipping?.pincode || "").replace(/\|/g, "").trim().slice(0, 20);

    const payuPayload: Record<string, string> = {
      key,
      txnid,
      amount: formattedAmount,
      productinfo: productInfo,
      firstname: firstName,
      email,
      phone,
      ...(udf1 ? { udf1 } : {}),
      ...(address1 ? { address1 } : {}),
      ...(city ? { city } : {}),
      ...(state ? { state } : {}),
      ...(country ? { country } : {}),
      ...(zipcode ? { zipcode } : {}),
      hash,
      surl: `${cleanApiBase}/api/v1/orders/webhook/payu/success`,
      furl: `${cleanApiBase}/api/v1/orders/webhook/payu/failure`,
      curl: `${cleanApiBase}/api/v1/orders/webhook/payu/cancel`,
      actionUrl,
    };

    // IMPORTANT: We MUST return the raw payload and let the browser's HTML form submit it.
    // If we use a server-side fetch to capture the 302 redirect here, PayU's backend 
    // will lock the transaction token to the Server's IP address. When the user's browser
    // loads the URL, the IP mismatch causes the token to be rejected, and the PayU 
    // React App will display a generic "No payment ID found in URL" error.
    return {
      gatewayOrderId: txnid,
      gatewayResponse: payuPayload
    };
  }

  private verifyReverseHash(params: Record<string, any>, key: string, salt: string): boolean {
    const receivedHash = String(params.hash || "").trim();
    if (!receivedHash) return false;

    const statusCandidates = Array.from(
      new Set([String(params.status || ""), String(params.unmappedstatus || "")].filter((v, i) => i === 0 || Boolean(v)))
    );
    const firstnameRaw = String(params.firstname || "");
    const lastnameRaw = String(params.lastname || "");
    const firstnameCandidates = lastnameRaw
      ? Array.from(new Set([firstnameRaw, `${firstnameRaw} ${lastnameRaw}`.trim(), `${firstnameRaw}${lastnameRaw}`]))
      : [firstnameRaw];
    const amountRaw = String(params.amount || "");
    const netAmountRaw = String(params.net_amount_debit || "");
    const amountCandidates =
      netAmountRaw && netAmountRaw !== amountRaw ? [amountRaw, netAmountRaw] : [amountRaw];
    const additionalCharges = params.additionalCharges ?? params.additional_charges;
    const splitInfo = params.splitInfo ? String(params.splitInfo) : "";

    const udfTail = [
      params.udf10 || "",
      params.udf9 || "",
      params.udf8 || "",
      params.udf7 || "",
      params.udf6 || "",
      params.udf5 || "",
      params.udf4 || "",
      params.udf3 || "",
      params.udf2 || "",
      params.udf1 || "",
    ];

    for (const statusVal of statusCandidates) {
      for (const fnameVal of firstnameCandidates) {
        for (const amtVal of amountCandidates) {
          const tail = [
            ...udfTail,
            String(params.email || ""),
            fnameVal,
            String(params.productinfo || ""),
            amtVal,
            String(params.txnid || params.txn_id || ""),
            key || "",
          ];
          const baseElements = [salt, statusVal, ...tail];
          const candidates: string[][] = [baseElements];

          if (additionalCharges) {
            candidates.push([String(additionalCharges), ...baseElements]);
          }
          if (splitInfo) {
            candidates.push([salt, statusVal, splitInfo, ...tail]);
          }
          if (additionalCharges && splitInfo) {
            candidates.push([String(additionalCharges), salt, statusVal, splitInfo, ...tail]);
          }
          // Web Checkout Pro occasional 7-empty-pipe variant
          candidates.push([salt, statusVal, "", ...tail]);

          for (const elements of candidates) {
            const digest = crypto.createHash("sha512").update(elements.join("|")).digest("hex").toLowerCase();
            if (timingSafeCompare(digest, receivedHash)) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  async verifyPayment(payment: IPayment, verificationData: any): Promise<VerifyPaymentResult> {
    const key = (verificationData.key || ENV.PAYU_MERCHANT_KEY || process.env.PAYU_MERCHANT_KEY || "").trim();
    const salt = (ENV.PAYU_SALT || process.env.PAYU_SALT || "").trim();

    if (!key || !salt) {
      throw new AppError("PayU credentials are not configured", 500);
    }

    const { status, txnid, amount } = verificationData;

    if (payment.gatewayOrderId && String(txnid || "") !== payment.gatewayOrderId) {
      logger.warn(`PayU txnid mismatch: expected ${payment.gatewayOrderId}, got ${txnid}`);
      return { success: false, message: "Transaction ID mismatch detected" };
    }

    if (!this.verifyReverseHash(verificationData, key, salt)) {
      logger.warn(`PayU signature mismatch for txnid ${txnid || "unknown"}`);
      return { success: false, message: "Invalid PayU signature" };
    }

    // CRITICAL SECURITY: Verify the amount paid matches the amount in our database!
    const paidAmount = parseFloat(amount);
    if (isNaN(paidAmount) || Math.round(paidAmount * 100) < Math.round(payment.amount * 100)) {
      logger.error(`Amount tampering detected! Expected ${payment.amount}, got ${paidAmount}`);
      return { success: false, message: "Amount mismatch detected" };
    }

    return {
      success: String(status || "").trim().toLowerCase() === "success",
      gatewayPaymentId: verificationData.mihpayid,
    };
  }

  async handleWebhook(headers: any, rawBody: string): Promise<any> {
    let params: Record<string, string>;
    try {
      params = parseWebhookBody(rawBody);
    } catch {
      throw new AppError("Malformed PayU webhook payload", 400);
    }

    // PayU sends webhook as form-urlencoded (or JSON depending on webhook configuration)
    const status = params.status || "";
    const actionRaw = params.action || params.type || "";
    const unmappedStatusRaw = params.unmappedstatus || "";
    const pickMeaningfulError = (raw?: string) => {
      const cleaned = (raw || "").trim();
      const lower = cleaned.toLowerCase();
      return cleaned && lower !== "no error" && lower !== "-" && lower !== "--" ? cleaned : "";
    };
    const errorMessage =
      pickMeaningfulError(params.error_Message) ||
      pickMeaningfulError(params.field9) ||
      pickMeaningfulError(params.remark);
    const txnid = (params.txnid || params.txn_id || params.merchantTxnId || "").trim();
    const amount = params.amount || params.amt || params.cb_amount || "";
    const productinfo = params.productinfo || "";
    const firstname = params.firstname || "";
    const email = params.email || "";
    const hash = params.hash || "";
    const mihpayid = (params.mihpayid || params.payu_id || "").trim();
    const bankArn = (params.bank_arn || "").trim();
    const additionalCharges = params.additionalCharges;
    const configuredKey = (ENV.PAYU_MERCHANT_KEY || process.env.PAYU_MERCHANT_KEY || "").trim();
    const key = configuredKey || (params.key || "").trim();
    const salt = (ENV.PAYU_SALT || process.env.PAYU_SALT || "").trim();
    const mode = (ENV.PAYU_MODE || process.env.PAYU_MODE || "test").trim().toLowerCase();

    const isDisputePayload =
      String(params.event || "").trim().toLowerCase() === "dispute" ||
      Boolean(params.cb_id);

    // PayU Refund Status Callback sends action="refund", merchantTxnId, amt, mihpayid, request_id/token without hash
    const isRefundCallbackWithoutHash =
      String(actionRaw).trim().toLowerCase() === "refund" &&
      !hash &&
      Boolean(mihpayid) &&
      Boolean(params.request_id || params.token);

    if (!txnid || (!isDisputePayload && !isRefundCallbackWithoutHash && !hash)) {
      throw new AppError("Invalid PayU webhook payload", 400);
    }

    if (!key || !salt) {
      throw new AppError("PayU credentials are not configured", 500);
    }

    if (mode === "live" && configuredKey && params.key && params.key.trim() !== configuredKey) {
      logger.warn(`PayU webhook key mismatch: expected configured merchant key, got ${params.key}`);
      throw new AppError("Invalid PayU webhook signature", 400);
    }

    const disputeSignature =
      getNormalizedHeader(headers || {}, "x-payu-dispute-webhook-signature-v1") ||
      getNormalizedHeader(headers || {}, "x-payu-dispute-webhook-signature-v2");

    if (isDisputePayload && !hash) {
      if (disputeSignature) {
        // Official PayU Dispute Webhook V1/V2 SHA-512 verification:
        // SHA512(merchantKey|txn_id|cb_amount|cb_id|cb_type|cb_status|merchantSalt)
        const disputeRawString = [
          key,
          params.txn_id || params.txnid || "",
          params.cb_amount || params.amount || "",
          params.cb_id || "",
          params.cb_type || "",
          params.cb_status || status || "",
          salt,
        ].join("|");
        const expectedDisputeHash = crypto
          .createHash("sha512")
          .update(disputeRawString, "utf8")
          .digest("hex")
          .toLowerCase();

        if (!timingSafeCompare(expectedDisputeHash, disputeSignature)) {
          logger.warn("PayU dispute webhook signature mismatch");
          if (mode === "live") {
            throw new AppError("Invalid PayU webhook signature", 400);
          }
        }
      } else {
        const requireDisputeSig =
          String(
            ENV.PAYU_REQUIRE_DISPUTE_SIGNATURE || process.env.PAYU_REQUIRE_DISPUTE_SIGNATURE || ""
          )
            .trim()
            .toLowerCase() === "true";
        if (mode === "live" && requireDisputeSig) {
          logger.warn("PayU dispute webhook missing required signature header");
          throw new AppError("Invalid PayU webhook signature", 400);
        }
        logger.warn("PayU dispute webhook received without X-PayU-Dispute-Webhook-Signature header");
      }
    }

    if ((!isDisputePayload && !isRefundCallbackWithoutHash) || hash) {
      const isValid = this.verifyReverseHash(params, key, salt);

      if (!isValid) {
        logger.warn(`PayU webhook signature mismatch for txnid ${txnid}`);
        // In live mode, strictly reject invalid signatures. In test mode, log and allow.
        if (mode === "live") {
          throw new AppError("Invalid PayU webhook signature", 400);
        }
      }
    }

    const headerEventId = headers?.["x-payu-event-id"];

    if (isDisputePayload) {
      const cbId = String(params.cb_id || txnid);
      const cbStatus = String(params.cb_status || status || "Open").trim();
      const dedupId =
        headerEventId ||
        `dispute:${cbId}:${cbStatus.toLowerCase().replace(/\s+/g, "_")}`;

      return {
        event: "payment.disputed",
        gatewayOrderId: txnid,
        id: dedupId,
        payload: {
          id: mihpayid,
          disputeId: cbId,
          disputeStatus: cbStatus,
          reasonCode: params.reason_code || "",
          dueDate: params.due_date || "",
          amount: parseFloat(amount || "0"),
          status: cbStatus,
          isCancelled: false,
        },
      };
    }

    const normalizedStatus = status.trim().toLowerCase();
    const normalizedAction = actionRaw.trim().toLowerCase();
    const normalizedUnmapped = unmappedStatusRaw.trim().toLowerCase();

    const isRefund =
      normalizedAction === "refund" ||
      normalizedStatus === "refund" ||
      normalizedStatus === "refunded" ||
      normalizedUnmapped === "refund" ||
      normalizedUnmapped === "refunded";
    const isRefundFailure = isRefund && (normalizedStatus === "failure" || normalizedStatus === "failed");

    const errLower = errorMessage.toLowerCase();
    const isCancelled =
      !isRefund &&
      normalizedStatus !== "success" &&
      (normalizedUnmapped.includes("cancel") ||
        normalizedUnmapped === "dropped" ||
        normalizedUnmapped === "bounced" ||
        normalizedUnmapped === "abandoned" ||
        errLower.includes("cancel") ||
        errLower.includes("dropped") ||
        errLower.includes("abandoned") ||
        normalizedStatus === "cancel" ||
        normalizedStatus === "cancelled" ||
        normalizedStatus === "canceled" ||
        normalizedStatus === "dropped" ||
        normalizedStatus === "bounced" ||
        normalizedStatus === "aborted");

    const isPending =
      !isRefund &&
      !isCancelled &&
      normalizedStatus !== "success" &&
      (normalizedStatus === "pending" || PENDING_UNMAPPED_STATUSES.has(normalizedUnmapped));

    // Preserve distinct deduplication IDs for pending/failed vs captured so a pending callback never blocks a later capture webhook
    const eventName = isRefund
      ? isRefundFailure
        ? "refund.failed"
        : "refund.processed"
      : normalizedStatus === "success"
      ? "payment.captured"
      : isPending
      ? "payment.pending"
      : "payment.failed";
    const deterministicDigest = crypto
      .createHash("sha256")
      .update(`payu:${txnid}:${eventName}:${normalizedStatus}:${amount}:${bankArn}`)
      .digest("hex")
      .slice(0, 24);
    const dedupId =
      headerEventId ||
      (isRefund
        ? `refund:${mihpayid || bankArn || deterministicDigest}:${amount}`
        : mihpayid
        ? eventName === "payment.captured"
          ? mihpayid
          : `${mihpayid}:${eventName}`
        : `payu_${deterministicDigest}`);

    return {
      event: eventName,
      gatewayOrderId: txnid,
      id: dedupId,
      payload: {
        id: mihpayid,
        refundId: params.request_id || bankArn || mihpayid,
        bankArn,
        amount: parseFloat(amount || "0"),
        status: normalizedStatus,
        unmappedStatus: normalizedUnmapped,
        error_Message: errorMessage,
        isCancelled,
      },
    };
  }

  async initiateRefund(payment: IPayment, amount?: number): Promise<RefundResult> {
    try {
      const key = (ENV.PAYU_MERCHANT_KEY || process.env.PAYU_MERCHANT_KEY || "").trim();
      const salt = (ENV.PAYU_SALT || process.env.PAYU_SALT || "").trim();
      if (!key || !salt) {
        throw new AppError("PayU credentials are not configured", 500);
      }
      const refundAmount = amount || payment.amount;
      
      const command = "cancel_refund_transaction";
      const var1 = payment.gatewayPaymentId; // PayU's mihpayid
      // PayU var2 token length MUST be <= 23 chars ("ref_" + 13ms + "_" + 4 hex = 22 chars)
      const refundToken = `ref_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`;
      
      if (!var1) {
         throw new AppError("Gateway Payment ID missing for refund", 400);
      }

      // Hash: sha512(key|command|var1|salt)
      const hashString = `${key}|${command}|${var1}|${salt}`;
      const hash = crypto.createHash("sha512").update(hashString).digest("hex");

      const rawApiUrl = (ENV.API_URL || ENV.NEXT_PUBLIC_API_URL || ENV.FRONTEND_URL || "").trim();
      const cleanApiBase = rawApiUrl ? rawApiUrl.replace(/\/api\/v1\/?$/, "").replace(/\/$/, "") : "";

      const params = new URLSearchParams();
      params.append("key", key);
      params.append("command", command);
      params.append("hash", hash);
      params.append("var1", var1);
      params.append("var2", refundToken); // Unique merchant refund token ID (<= 23 chars)
      params.append("var3", Number(refundAmount).toFixed(2)); // Refund amount
      if (cleanApiBase) {
        params.append("var5", `${cleanApiBase}/api/v1/orders/webhook/payu/s2s`);
      }

      const mode = (ENV.PAYU_MODE || process.env.PAYU_MODE || "test").trim().toLowerCase();
      const payuUrl = mode === "live"
        ? "https://info.payu.in/merchant/postservice.php?form=2"
        : "https://test.payu.in/merchant/postservice.php?form=2";

      const response = await fetch(payuUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
        signal: AbortSignal.timeout(15000),
      });

      const result = await response.json();
      const errCode = result?.error_code !== undefined && result?.error_code !== null ? String(result.error_code) : "";
      const isOkCode = !errCode || errCode === "102";

      if ((result.status === 1 || result.status === "1") && isOkCode) {
         return {
           success: true,
           refundId: result.request_id || result.txn_update_id || refundToken,
           message: result.msg || "Refund successful",
         };
      }

      const baseMsg = result.msg || "Refund failed at gateway";
      return {
        success: false,
        message: errCode && !isOkCode ? `${baseMsg} (${errCode})` : baseMsg,
      };
    } catch (error: any) {
      logger.error("PayU Refund Error", { error: error.message });
      return { success: false, message: error.message || "PayU Refund API Error" };
    }
  }

  async getPaymentStatus(gatewayOrderId: string): Promise<any> {
    try {
      const key = (ENV.PAYU_MERCHANT_KEY || process.env.PAYU_MERCHANT_KEY || "").trim();
      const salt = (ENV.PAYU_SALT || process.env.PAYU_SALT || "").trim();
      if (!key || !salt) {
        throw new AppError("PayU credentials are not configured", 500);
      }
      const command = "verify_payment";
      const var1 = gatewayOrderId;

      const hashString = `${key}|${command}|${var1}|${salt}`;
      const hash = crypto.createHash("sha512").update(hashString).digest("hex");

      const params = new URLSearchParams();
      params.append("key", key);
      params.append("command", command);
      params.append("hash", hash);
      params.append("var1", var1);

      const mode = (ENV.PAYU_MODE || process.env.PAYU_MODE || "test").trim().toLowerCase();
      const payuUrl = (mode === "live")
        ? "https://info.payu.in/merchant/postservice.php?form=2"
        : "https://test.payu.in/merchant/postservice.php?form=2";

      const response = await fetch(payuUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
        signal: AbortSignal.timeout(15000),
      });

      return await response.json();
    } catch (error: any) {
      logger.error("PayU Status Error", { error: error.message });
      throw new AppError("Failed to fetch PayU payment status", 500);
    }
  }
}
