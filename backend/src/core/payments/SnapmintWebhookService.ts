import { ENV } from "../config/env";
import { logger } from "../utils/logger";

export interface SnapmintWebhookResult {
  sent: boolean;
  reason?: string;
  statusCode?: number;
  response?: any;
}

export interface SnapmintStatusMapping {
  orderStatus:
    | "Pick-up Pending"
    | "Pick-up Done"
    | "In Transit"
    | "Out For Delivery"
    | "Delivered"
    | "Damaged"
    | "Destroyed"
    | "Misrouted"
    | "Lost"
    | "Disposed Off"
    | "Undelivered"
    | "Cancelled"
    | "RTO Initiated"
    | "RTO In Transit"
    | "RTO Delivered";
  isFinal: boolean;
}

const FINAL_SNAPMINT_STATUSES = new Set([
  "Delivered",
  "Destroyed",
  "Lost",
  "Disposed Off",
  "Cancelled",
  "RTO Delivered",
]);

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  shiprocket: "Shiprocket",
  delhivery: "Delhivery",
  xpressbees: "Xpressbees",
};

/**
 * Outbound webhook notifier for Snapmint e-commerce integration:
 *   1. Order Tracking Status Webhook (POST /v1/ecommerce/order_tracking_status)
 *   2. Invoice Generated Webhook (POST /v1/ecommerce/invoice_generated)
 */
export class SnapmintWebhookService {
  static getWebhookConfig() {
    const token = (ENV.SNAPMINT_WEBHOOK_TOKEN || process.env.SNAPMINT_WEBHOOK_TOKEN || "").trim();
    const isLive = (ENV.SNAPMINT_MODE || process.env.SNAPMINT_MODE || "test").trim().toLowerCase() === "live";
    const baseUrl = isLive ? "https://api.snapmint.com" : "https://sandboxapi.snapmint.com";

    return {
      token,
      isLive,
      trackingUrl: `${baseUrl}/v1/ecommerce/order_tracking_status`,
      invoiceUrl: `${baseUrl}/v1/ecommerce/invoice_generated`,
    };
  }

  /**
   * Formats a Date into "YYYY-MM-DD HH:mm:ss" (Asia/Kolkata).
   * Returns "" if date is missing or invalid.
   */
  static formatSnapmintDate(value?: Date | string | null): string {
    if (!value) return "";
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return "";

    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(d);

    const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
    const hour = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")} ${hour}:${get("minute")}:${get("second")}`;
  }

  /**
   * Maps internal Shipment FSM status to Snapmint's exact order_status value.
   */
  static mapShipmentStatus(status?: string): SnapmintStatusMapping | null {
    const upper = String(status || "").trim().toUpperCase();
    switch (upper) {
      case "AWB_ASSIGNED":
      case "READY_TO_SHIP":
        return { orderStatus: "Pick-up Pending", isFinal: false };
      case "PICKED_UP":
        return { orderStatus: "Pick-up Done", isFinal: false };
      case "IN_TRANSIT":
        return { orderStatus: "In Transit", isFinal: false };
      case "OUT_FOR_DELIVERY":
        return { orderStatus: "Out For Delivery", isFinal: false };
      case "DELIVERED":
        return { orderStatus: "Delivered", isFinal: true };
      case "NDR":
        return { orderStatus: "Undelivered", isFinal: false };
      case "DAMAGED":
        return { orderStatus: "Damaged", isFinal: false };
      case "DESTROYED":
        return { orderStatus: "Destroyed", isFinal: true };
      case "MISROUTED":
        return { orderStatus: "Misrouted", isFinal: false };
      case "DISPOSED_OFF":
        return { orderStatus: "Disposed Off", isFinal: true };
      case "LOST":
        return { orderStatus: "Lost", isFinal: true };
      case "CANCELLED":
        return { orderStatus: "Cancelled", isFinal: true };
      case "RTO_INITIATED":
        return { orderStatus: "RTO Initiated", isFinal: false };
      case "RTO_IN_TRANSIT":
        return { orderStatus: "RTO In Transit", isFinal: false };
      case "RTO_DELIVERED":
        return { orderStatus: "RTO Delivered", isFinal: true };
      default:
        return null;
    }
  }

  private static resolveTrackingLink(shipment: any): string {
    if (shipment?.trackingUrl) return String(shipment.trackingUrl);
    const awb = String(shipment?.awb || "").trim();
    if (!awb) return "";
    const provider = String(shipment?.provider || "").toLowerCase();
    if (provider === "shiprocket") return `https://shiprocket.co/tracking/${awb}`;
    if (provider === "delhivery") return `https://www.delhivery.com/track/package/${awb}`;
    if (provider === "xpressbees") return `https://www.xpressbees.com/track?awb=${awb}`;
    return "";
  }

  private static resolveProviderAndCourier(shipment: any): { shippingProvider: string; courierName: string } {
    const rawProvider = String(shipment?.provider || "").trim().toLowerCase();
    const rawCourier = String(shipment?.courierName || "").trim();

    if (!rawProvider || rawProvider === "manual") {
      const courier = rawCourier || "Manual";
      return { shippingProvider: courier, courierName: courier };
    }

    const shippingProvider = PROVIDER_DISPLAY_NAMES[rawProvider] || rawProvider;
    const courierName = rawCourier || shippingProvider;
    return { shippingProvider, courierName };
  }

  private static async resolveSnapmintOrderContext(orderIdOrObj: any): Promise<{
    snapmintOrderId: string;
    merchantOrderId: string;
  } | null> {
    let order = orderIdOrObj;
    if (!order || (typeof order === "string" && order.trim())) {
      const { OrderModel } = await import("../../modules/order/order.model");
      order = await OrderModel.findById(String(orderIdOrObj))
        .select("_id orderNumber paymentMethod paymentInfo")
        .lean()
        .exec();
    }

    if (!order) return null;

    const method = String(order.paymentMethod || order.paymentInfo?.method || "").toLowerCase();
    if (method !== "snapmint") return null;

    const orderDbId = String(order._id || order.id || "");
    const merchantOrderId = String(order.orderNumber || orderDbId);

    const { PaymentModel } = await import("../../modules/payment/payment.model");
    const payment: any = await PaymentModel.findOne({
      orderId: orderDbId,
      gateway: "snapmint",
    })
      .sort({ status: 1, createdAt: -1 })
      .select("gatewayPaymentId gatewayOrderId status")
      .lean()
      .exec();

    const snapmintOrderId = String(payment?.gatewayPaymentId || "").trim();
    if (!snapmintOrderId) {
      logger.warn("[SnapmintWebhookService] Missing Snapmint gatewayPaymentId for order", {
        orderId: orderDbId,
        merchantOrderId,
      });
      return null;
    }

    return { snapmintOrderId, merchantOrderId };
  }

  private static async postWebhook(
    url: string,
    token: string,
    payload: Record<string, any>,
    context: string,
    retryMeta?: { shipmentId?: string; isFinal?: boolean; skipQueueOnFailure?: boolean }
  ): Promise<SnapmintWebhookResult & { retryable?: boolean }> {
    let shouldRetry = false;
    let failureReason = "";
    let statusCode: number | undefined;
    let responseData: any;

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          token,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });

      statusCode = response.status;
      responseData = await response.json().catch(() => ({}));
      if (response.ok) {
        logger.info(`[SnapmintWebhookService] ${context} sent successfully`, {
          orderId: payload.order_id,
          orderStatus: payload.order_status,
        });
        return { sent: true, statusCode, response: responseData };
      }

      shouldRetry = response.status >= 500 || response.status === 429;
      failureReason = "HTTP_ERROR";
      logger.error(`[SnapmintWebhookService] ${context} failed`, {
        statusCode: response.status,
        responseData,
        orderId: payload.order_id,
        retryable: shouldRetry,
      });
    } catch (error: any) {
      shouldRetry = true;
      failureReason = error.message || "NETWORK_ERROR";
      logger.error(`[SnapmintWebhookService] ${context} network error`, {
        error: failureReason,
        orderId: payload.order_id,
      });
    }

    if (shouldRetry && !retryMeta?.skipQueueOnFailure) {
      try {
        const { enqueueSnapmintWebhookRetry } = await import("../queue/snapmint-webhook.queue");
        await enqueueSnapmintWebhookRetry({
          url,
          payload,
          context,
          shipmentId: retryMeta?.shipmentId,
          isFinal: retryMeta?.isFinal,
        });
      } catch {}
    }

    return { sent: false, statusCode, response: responseData, reason: failureReason, retryable: shouldRetry };
  }

  /**
   * Executes a queued webhook retry from BullMQ. Throws on transient failures so BullMQ retries with backoff.
   */
  static async deliverQueuedWebhook(jobData: {
    url: string;
    payload: Record<string, any>;
    context: string;
    shipmentId?: string;
    isFinal?: boolean;
  }): Promise<void> {
    const { token } = this.getWebhookConfig();
    if (!token || token.startsWith("your_") || token.includes("placeholder")) {
      logger.warn("[SnapmintWebhookService] Skipping queued retry: SNAPMINT_WEBHOOK_TOKEN not configured");
      return;
    }

    const result = await this.postWebhook(jobData.url, token, jobData.payload, `${jobData.context} [retry]`, {
      skipQueueOnFailure: true,
    });

    if (result.sent) {
      if (jobData.isFinal && jobData.shipmentId) {
        try {
          const { ShipmentModel } = await import("../../modules/shipping/shipment.model");
          await ShipmentModel.findByIdAndUpdate(jobData.shipmentId, { snapmintFinalStatusSent: true });
        } catch {}
      }
      return;
    }

    if (result.retryable) {
      throw new Error(`Snapmint webhook retryable failure (${result.statusCode || result.reason})`);
    }
  }

  /**
   * Sends the full tracking status snapshot to Snapmint when AWB is assigned
   * or whenever forward shipment status changes, until a final status is reached.
   */
  static async notifyOrderTrackingStatus(shipment: any, orderObj?: any): Promise<SnapmintWebhookResult> {
    if (!shipment || shipment.shipmentType === "reverse") {
      return { sent: false, reason: "NOT_FORWARD_SHIPMENT" };
    }
    if (shipment.snapmintFinalStatusSent) {
      return { sent: false, reason: "FINAL_STATUS_ALREADY_SENT" };
    }
    if (!shipment.awb) {
      return { sent: false, reason: "MISSING_AWB" };
    }

    const mapping = this.mapShipmentStatus(shipment.status);
    if (!mapping) {
      return { sent: false, reason: "UNMAPPED_STATUS" };
    }

    const ctx = await this.resolveSnapmintOrderContext(orderObj || shipment.orderId);
    if (!ctx) {
      return { sent: false, reason: "NOT_SNAPMINT_OR_MISSING_ID" };
    }

    // Update local snapshot timestamps/counters before building payload
    const now = new Date();
    const upperStatus = String(shipment.status || "").toUpperCase();
    let dirty = false;

    if (upperStatus === "PICKED_UP" && !shipment.pickupDate) {
      shipment.pickupDate = now;
      dirty = true;
    }
    if (upperStatus === "DELIVERED" && !shipment.deliveredDate) {
      shipment.deliveredDate = now;
      dirty = true;
    }
    if (upperStatus === "NDR") {
      if (!shipment.firstAttemptDate) {
        shipment.firstAttemptDate = now;
      }
      shipment.attemptCount = (Number(shipment.attemptCount) || 0) + 1;
      dirty = true;
    } else if (upperStatus === "DELIVERED" && Number(shipment.attemptCount) > 0) {
      shipment.attemptCount = Number(shipment.attemptCount) + 1;
      dirty = true;
    }

    const { token, trackingUrl: endpoint } = this.getWebhookConfig();
    if (!token || token.startsWith("your_") || token.includes("placeholder")) {
      if (dirty && typeof shipment.save === "function") {
        await shipment.save().catch(() => {});
      }
      logger.warn("[SnapmintWebhookService] SNAPMINT_WEBHOOK_TOKEN is not configured; skipping order_tracking_status webhook", {
        orderId: ctx.snapmintOrderId,
      });
      return { sent: false, reason: "MISSING_WEBHOOK_TOKEN" };
    }

    const { shippingProvider, courierName } = this.resolveProviderAndCourier(shipment);
    const trackingUrl = this.resolveTrackingLink(shipment);

    const payload = {
      order_id: ctx.snapmintOrderId,
      merchant_order_id: ctx.merchantOrderId,
      order_status: mapping.orderStatus,
      status: "success",
      awb_no: String(shipment.awb),
      tracking_url: trackingUrl,
      shipping_provider: shippingProvider,
      courier_name: courierName,
      expected_delivery_date: this.formatSnapmintDate(shipment.estimatedDeliveryDate),
      pickup_date: this.formatSnapmintDate(shipment.pickupDate),
      delivered_date: mapping.orderStatus === "Delivered" ? this.formatSnapmintDate(shipment.deliveredDate || now) : "",
      first_attempt_date: this.formatSnapmintDate(shipment.firstAttemptDate),
      attempt_count: Number(shipment.attemptCount) || 0,
    };

    const result = await this.postWebhook(endpoint, token, payload, `order_tracking_status (${mapping.orderStatus})`, {
      shipmentId: shipment._id ? String(shipment._id) : undefined,
      isFinal: mapping.isFinal || FINAL_SNAPMINT_STATUSES.has(mapping.orderStatus),
    });

    if (result.sent && (mapping.isFinal || FINAL_SNAPMINT_STATUSES.has(mapping.orderStatus))) {
      shipment.snapmintFinalStatusSent = true;
      dirty = true;
    }

    if (dirty && typeof shipment.save === "function") {
      await shipment.save().catch((err: any) => {
        logger.warn("[SnapmintWebhookService] Failed persisting shipment snapshot fields", { error: err.message });
      });
    }

    return result;
  }

  /**
   * Sends the public HTTPS invoice PDF URL to Snapmint when an invoice is generated or revised.
   */
  static async notifyInvoiceGenerated(orderObj: any, invoiceUrl: string): Promise<SnapmintWebhookResult> {
    if (!invoiceUrl || !/^https:\/\//i.test(invoiceUrl)) {
      logger.warn("[SnapmintWebhookService] Invoice URL must be a valid HTTPS URL", { invoiceUrl });
      return { sent: false, reason: "INVALID_INVOICE_URL" };
    }

    const ctx = await this.resolveSnapmintOrderContext(orderObj);
    if (!ctx) {
      return { sent: false, reason: "NOT_SNAPMINT_OR_MISSING_ID" };
    }

    const { token, invoiceUrl: endpoint } = this.getWebhookConfig();
    if (!token || token.startsWith("your_") || token.includes("placeholder")) {
      logger.warn("[SnapmintWebhookService] SNAPMINT_WEBHOOK_TOKEN is not configured; skipping invoice_generated webhook", {
        orderId: ctx.snapmintOrderId,
      });
      return { sent: false, reason: "MISSING_WEBHOOK_TOKEN" };
    }

    const payload = {
      status: "success",
      order_id: ctx.snapmintOrderId,
      invoice_url: invoiceUrl,
    };

    return this.postWebhook(endpoint, token, payload, "invoice_generated");
  }
}
