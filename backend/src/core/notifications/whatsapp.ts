import { logger } from "../utils/logger";

export type WhatsAppProvider = "meta" | "aisensy";

export interface WhatsAppTemplatePayload {
  phone: string;
  templateName: string;
  userName?: string;
  templateParams: string[];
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
  const phone = addr.phone || user?.phone || "";
  const orderNumber = String(order?.orderNumber || order?._id || order?.id || "");
  return { customerName, phone, orderNumber };
}

/**
 * Dispatches the Order Confirmed WhatsApp template when configured in .env.
 * Template params order: [customerName, orderNumber, totalAmount, itemsSummary]
 */
export async function sendOrderConfirmedWhatsApp(order: any, user?: any): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMED || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_CONFIRMED is not configured" };
  }

  const { customerName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  const totalAmount = `INR ${Number(order?.pricing?.total || 0).toFixed(2)}`;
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
    templateParams: [customerName, `#${orderNumber}`, totalAmount, itemsSummary],
  });
}

/**
 * Dispatches the Order Shipped WhatsApp template when configured in .env.
 * Template params order: [customerName, orderNumber, courierName, awbNumber]
 */
export async function sendOrderShippedWhatsApp(
  order: any,
  shipment: { courierName?: string; awb?: string },
  user?: any
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_ORDER_SHIPPED || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_SHIPPED is not configured" };
  }

  const { customerName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [
      customerName,
      `#${orderNumber}`,
      String(shipment.courierName || "Courier Partner"),
      String(shipment.awb || "Pending"),
    ],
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
 * Dispatches the Payment Failed WhatsApp template when configured in .env.
 * Template params order: [customerName, orderNumber, totalAmount, failureReason]
 */
export async function sendPaymentFailedWhatsApp(
  order: any,
  failureReason: string,
  user?: any
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_PAYMENT_FAILED || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_PAYMENT_FAILED is not configured" };
  }

  const { customerName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  const totalAmount = `INR ${Number(order?.pricing?.total || 0).toFixed(2)}`;
  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [
      customerName,
      `#${orderNumber}`,
      totalAmount,
      failureReason || "Payment declined at gateway",
    ],
  });
}

/**
 * Dispatches the Password Reset / Auth OTP WhatsApp template when configured in .env.
 * Template params order: [userName, otp, expiryMinutes]
 */
export async function sendAuthOtpWhatsApp(
  phone: string | undefined | null,
  otp: string,
  userName = "Rider",
  expiryMinutes = 10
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
    templateParams: [userName, otp, String(expiryMinutes)],
  });
}
