import { logger } from "../utils/logger";

export type WhatsAppProvider = "meta" | "aisensy";

export interface WhatsAppTemplatePayload {
  phone: string;
  templateName: string;
  userName?: string;
  templateParams: string[];
  media?: {
    url: string;
    filename?: string;
  };
}

export interface WhatsAppSendResult {
  sent: boolean;
  skipped?: boolean;
  provider?: WhatsAppProvider;
  reason?: string;
}

const DEFAULT_META_GRAPH_VERSION = "v21.0";
const DEFAULT_AISENSY_API_URL = "https://backend.aisensy.com/campaign/t1/api/v2";

/**
 * Normalizes an Indian or E.164 phone number to digits-only with country code (e.g. 919876543210).
 * Returns null if the phone number is missing or invalid.
 */
export function normalizeWhatsAppPhone(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const digits = String(rawPhone).replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0") && /^0[6-9]/.test(digits)) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return null;
}

/**
 * Sends a WhatsApp template message via Meta Cloud API or AiSensy, configured purely via .env.
 * Never uses mock tokens or dummy fallbacks: skips cleanly if provider/credentials are unconfigured.
 */
export async function sendWhatsAppTemplate(
  payload: WhatsAppTemplatePayload
): Promise<WhatsAppSendResult> {
  const providerRaw = (process.env.WHATSAPP_PROVIDER || "").trim().toLowerCase();
  if (providerRaw !== "meta" && providerRaw !== "aisensy") {
    return { sent: false, skipped: true, reason: "WHATSAPP_PROVIDER is not configured" };
  }

  const templateName = payload.templateName.trim();
  if (!templateName) {
    return { sent: false, skipped: true, provider: providerRaw, reason: "Template name is not configured" };
  }

  const normalizedPhone = normalizeWhatsAppPhone(payload.phone);
  if (!normalizedPhone) {
    return { sent: false, skipped: true, provider: providerRaw, reason: "Invalid recipient phone number" };
  }

  if (providerRaw === "meta") {
    const phoneNumberId = (process.env.WHATSAPP_META_PHONE_NUMBER_ID || "").trim();
    const accessToken = (process.env.WHATSAPP_META_ACCESS_TOKEN || "").trim();
    if (!phoneNumberId || !accessToken) {
      logger.warn("[WhatsApp] Meta Cloud API selected but WHATSAPP_META_PHONE_NUMBER_ID or WHATSAPP_META_ACCESS_TOKEN is missing.");
      return { sent: false, skipped: true, provider: "meta", reason: "Meta credentials missing" };
    }

    const graphVersion = (process.env.WHATSAPP_META_API_VERSION || DEFAULT_META_GRAPH_VERSION).trim();
    const languageCode = (process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en").trim();
    const endpoint = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}/messages`;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: normalizedPhone,
          type: "template",
          template: {
            name: templateName,
            language: { code: languageCode },
            components: [
              ...(payload.media?.url
                ? [
                    {
                      type: "header",
                      parameters: [
                        {
                          type: "document",
                          document: {
                            link: payload.media.url,
                            filename: payload.media.filename || "Invoice.pdf",
                          },
                        },
                      ],
                    },
                  ]
                : []),
              {
                type: "body",
                parameters: payload.templateParams.map((text) => ({
                  type: "text",
                  text: String(text),
                })),
              },
            ],
          },
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        logger.warn(`[WhatsApp] Meta API returned ${response.status} for ${normalizedPhone}: ${errBody}`);
        return { sent: false, provider: "meta", reason: `Meta API HTTP ${response.status}` };
      }

      logger.info(`[WhatsApp] Meta template "${templateName}" sent to ${normalizedPhone}`);
      return { sent: true, provider: "meta" };
    } catch (err: any) {
      logger.warn(`[WhatsApp] Meta request failed for ${normalizedPhone}: ${err?.message || "Unknown error"}`);
      return { sent: false, provider: "meta", reason: err?.message || "Network error" };
    }
  }

  // Provider: AiSensy
  const apiKey = (process.env.WHATSAPP_AISENSY_API_KEY || "").trim();
  if (!apiKey) {
    logger.warn("[WhatsApp] AiSensy selected but WHATSAPP_AISENSY_API_KEY is missing.");
    return { sent: false, skipped: true, provider: "aisensy", reason: "AiSensy API key missing" };
  }

  const endpoint = (process.env.WHATSAPP_AISENSY_API_URL || DEFAULT_AISENSY_API_URL).trim();

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        apiKey,
        campaignName: templateName,
        destination: normalizedPhone,
        userName: payload.userName || "Customer",
        templateParams: payload.templateParams.map((p) => String(p)),
        ...(payload.media?.url
          ? {
              media: {
                url: payload.media.url,
                filename: payload.media.filename || "Invoice.pdf",
              },
            }
          : {}),
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      logger.warn(`[WhatsApp] AiSensy returned ${response.status} for ${normalizedPhone}: ${errBody}`);
      return { sent: false, provider: "aisensy", reason: `AiSensy HTTP ${response.status}` };
    }

    logger.info(`[WhatsApp] AiSensy campaign "${templateName}" sent to ${normalizedPhone}`);
    return { sent: true, provider: "aisensy" };
  } catch (err: any) {
    logger.warn(`[WhatsApp] AiSensy request failed for ${normalizedPhone}: ${err?.message || "Unknown error"}`);
    return { sent: false, provider: "aisensy", reason: err?.message || "Network error" };
  }
}

function resolveOrderWhatsAppContext(order: any, user?: any) {
  const addr = order?.shippingAddress || {};
  const customerName =
    (user ? [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.name : "") ||
    addr.fullName ||
    addr.name ||
    "Rider";
  const firstName = customerName.trim().split(/\s+/)[0] || "Rider";
  const phone = addr.phone || user?.phone || "";
  const orderNumber = String(order?.orderNumber || order?._id || order?.id || "");
  return { customerName, firstName, phone, orderNumber };
}

function formatInrAmount(rawAmount: unknown): string {
  const num = Number(rawAmount || 0);
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

/**
 * Dispatches the Order Confirmed WhatsApp template (order_confirmed) when configured in .env.
 * Template params order: [firstName, orderNumber, orderedProductSummary, orderAmount]
 */
export async function sendOrderConfirmedWhatsApp(order: any, user?: any): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMED || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_CONFIRMED is not configured" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  const totalAmount = formatInrAmount(order?.pricing?.total);
  const items = Array.isArray(order?.items) ? order.items : [];
  const itemsSummary =
    items.length > 0
      ? items
          .slice(0, 3)
          .map((it: any) => `${it?.name || "Item"} x${Number(it?.quantity || 1)}`)
          .join(", ") + (items.length > 3 ? ` +${items.length - 3} more` : "")
      : "Riding Gear Order";

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [firstName, orderNumber, itemsSummary, totalAmount],
  });
}

/**
 * Dispatches the Order Dispatched WhatsApp template (order_dispatched) when configured in .env.
 * Template params order: [firstName, orderNumber, courierName, awbNumber, trackingUrl]
 */
export async function sendOrderShippedWhatsApp(
  order: any,
  shipment: { courierName?: string; awb?: string; trackingUrl?: string },
  user?: any
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_ORDER_SHIPPED || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_SHIPPED is not configured" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  const frontendBase = (process.env.FRONTEND_URL || "https://store4riders.com").replace(/\/$/, "");
  const trackingUrl =
    shipment.trackingUrl ||
    `${frontendBase}/track-order${orderNumber ? `?order=${encodeURIComponent(orderNumber)}` : ""}`;

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [
      firstName,
      orderNumber,
      String(shipment.courierName || "Courier Partner"),
      String(shipment.awb || "Pending"),
      trackingUrl,
    ],
  });
}

/**
 * Dispatches the Order Delivered WhatsApp template (order_delivered) when configured in .env.
 * Template params order: [firstName, orderNumber]
 */
export async function sendOrderDeliveredWhatsApp(order: any, user?: any): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_DELIVERED is not configured" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [firstName, orderNumber],
  });
}

/**
 * Dispatches the Admin-triggered Order Verification WhatsApp template (order_verification_check).
 * Template params order: [firstName, orderNumber, orderedProductSummary, orderAmount]
 */
export async function sendOrderVerificationWhatsApp(order: any, user?: any): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_ORDER_VERIFICATION || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_VERIFICATION is not configured" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  const totalAmount = formatInrAmount(order?.pricing?.total);
  const items = Array.isArray(order?.items) ? order.items : [];
  const itemsSummary =
    items.length > 0
      ? items
          .slice(0, 3)
          .map((it: any) => `${it?.name || "Item"} x${Number(it?.quantity || 1)}`)
          .join(", ") + (items.length > 3 ? ` +${items.length - 3} more` : "")
      : "Riding Gear Order";

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [firstName, orderNumber, itemsSummary, totalAmount],
  });
}

/**
 * Dispatches the Order Invoice PDF WhatsApp template (invoice_pdf) when configured in .env.
 * Template params order: [firstName, orderNumber, orderAmount] + DOCUMENT media attachment.
 */
export async function sendInvoicePdfWhatsApp(
  order: any,
  invoiceUrl: string,
  user?: any
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_INVOICE_PDF || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_INVOICE_PDF is not configured" };
  }
  if (!invoiceUrl || !/^https?:\/\//i.test(invoiceUrl)) {
    return { sent: false, skipped: true, reason: "Valid invoice PDF URL is required" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  const totalAmount = formatInrAmount(order?.pricing?.total);

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [firstName, orderNumber, totalAmount],
    media: {
      url: invoiceUrl,
      filename: `Store4Riders_Invoice_${orderNumber}.pdf`,
    },
  });
}

/**
 * Dispatches the Exchange Update WhatsApp template when configured in .env.
 * Template params order: [customerName, orderNumber, stageLabel, details]
 */
export async function sendExchangeUpdateWhatsApp(
  order: any,
  update: { stageLabel: string; details: string },
  user?: any
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_EXCHANGE_UPDATE || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_EXCHANGE_UPDATE is not configured" };
  }

  const { customerName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [customerName, `#${orderNumber}`, update.stageLabel, update.details],
  });
}

/**
 * Dispatches the Payment Failed WhatsApp template (payment_failed) when configured in .env.
 * Template params order: [firstName, orderNumber, orderAmount, retryUrl]
 */
export async function sendPaymentFailedWhatsApp(
  order: any,
  _failureReason: string,
  user?: any
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_PAYMENT_FAILED || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_PAYMENT_FAILED is not configured" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  const totalAmount = formatInrAmount(order?.pricing?.total);
  const frontendBase = (process.env.FRONTEND_URL || "https://store4riders.com").replace(/\/$/, "");
  const retryUrl = `${frontendBase}/checkout`;

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [
      firstName,
      orderNumber,
      totalAmount,
      retryUrl,
    ],
  });
}

/**
 * Dispatches the Password Reset / Auth OTP WhatsApp template (login_otp) when configured in .env.
 * Template params order: [otp]
 */
export async function sendAuthOtpWhatsApp(
  phone: string | undefined | null,
  otp: string,
  userName = "Rider",
  _expiryMinutes = 10
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_AUTH_OTP || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_AUTH_OTP is not configured" };
  }
  if (!phone) {
    return { sent: false, skipped: true, reason: "Recipient phone number is missing" };
  }

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName,
    templateParams: [otp],
  });
}

/**
 * Sends a free-form WhatsApp session text reply (valid within 24h of customer's last incoming message).
 */
export async function sendWhatsAppTextReply(
  rawPhone: string | undefined | null,
  messageText: string,
  userName = "Rider"
): Promise<WhatsAppSendResult> {
  const providerRaw = (process.env.WHATSAPP_PROVIDER || "").trim().toLowerCase();
  if (providerRaw !== "meta" && providerRaw !== "aisensy") {
    return { sent: false, skipped: true, reason: "WHATSAPP_PROVIDER is not configured" };
  }

  const normalizedPhone = normalizeWhatsAppPhone(rawPhone);
  if (!normalizedPhone) {
    return { sent: false, skipped: true, reason: "Invalid recipient phone number" };
  }

  const cleanText = String(messageText || "").trim();
  if (!cleanText) {
    return { sent: false, skipped: true, reason: "Message text is empty" };
  }

  if (providerRaw === "meta") {
    const phoneNumberId = (process.env.WHATSAPP_META_PHONE_NUMBER_ID || "").trim();
    const accessToken = (process.env.WHATSAPP_META_ACCESS_TOKEN || "").trim();
    if (!phoneNumberId || !accessToken) {
      return { sent: false, skipped: true, provider: "meta", reason: "Meta credentials missing" };
    }

    const graphVersion = (process.env.WHATSAPP_META_API_VERSION || DEFAULT_META_GRAPH_VERSION).trim();
    const endpoint = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}/messages`;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: normalizedPhone,
          type: "text",
          text: { body: cleanText },
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        logger.warn(`[WhatsApp] Meta text reply returned ${response.status}: ${errBody}`);
        return { sent: false, provider: "meta", reason: `Meta HTTP ${response.status}` };
      }
      return { sent: true, provider: "meta" };
    } catch (err: any) {
      return { sent: false, provider: "meta", reason: err?.message || "Network error" };
    }
  }

  const apiKey = (process.env.WHATSAPP_AISENSY_API_KEY || "").trim();
  if (!apiKey) {
    return { sent: false, skipped: true, provider: "aisensy", reason: "WHATSAPP_AISENSY_API_KEY missing" };
  }

  const endpoint = (process.env.WHATSAPP_AISENSY_API_URL || DEFAULT_AISENSY_API_URL).trim();
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apiKey,
        campaignName: "api_session_reply",
        destination: normalizedPhone,
        userName,
        source: "store4riders-admin",
        media: {},
        message: cleanText,
        text: cleanText,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      logger.warn(`[WhatsApp] AiSensy text reply returned ${response.status}: ${errBody}`);
      return { sent: false, provider: "aisensy", reason: `AiSensy HTTP ${response.status}` };
    }
    return { sent: true, provider: "aisensy" };
  } catch (err: any) {
    return { sent: false, provider: "aisensy", reason: err?.message || "Network error" };
  }
}
