import { logger } from "../utils/logger";
import {
  extractVariantColorFromAttributes,
  extractVariantSecondaryOption,
  filterVariantOptionAttributes,
  isMeaningfulVariantValue,
} from "@store4riders/shared-utils";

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
  buttons?: Array<{
    type: "button";
    sub_type: string;
    index: number;
    parameters: Array<{ type: string; text: string }>;
  }>;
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

    const controllerSignal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(8000)
      : undefined;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        ...(controllerSignal ? { signal: controllerSignal } : {}),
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
      signal: AbortSignal.timeout(10000),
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
        ...(payload.buttons && payload.buttons.length > 0
          ? { buttons: payload.buttons }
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
    addr.fullName ||
    addr.name ||
    (user ? [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.name : "") ||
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

function sanitizeWhatsAppParam(value: string): string {
  return String(value || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function toPlainAttributesRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const entries = raw instanceof Map ? Array.from(raw.entries()) : Object.entries(raw);
  const out: Record<string, string> = {};
  for (const [k, v] of entries) {
    const cleanKey = String(k || "").trim();
    const cleanVal = v === undefined || v === null ? "" : String(v).trim();
    if (cleanKey && cleanVal) {
      out[cleanKey] = cleanVal;
    }
  }
  return out;
}

function toTitleLabel(rawLabel: string): string {
  return rawLabel
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function hasInlineVariantDetails(item: any): boolean {
  const rawAttrs = item?.selectedAttributes || item?.attributes || item?.variant?.attributes;
  const filteredAttrs = filterVariantOptionAttributes(
    rawAttrs as Record<string, unknown> | Map<string, unknown> | undefined,
    item?.configurableVariationLabels
  );
  if (Object.values(filteredAttrs).some((v) => isMeaningfulVariantValue(v))) return true;
  if (
    isMeaningfulVariantValue(item?.color) ||
    isMeaningfulVariantValue(item?.colour) ||
    isMeaningfulVariantValue(item?.selectedColor) ||
    isMeaningfulVariantValue(item?.size) ||
    isMeaningfulVariantValue(item?.selectedSize)
  ) {
    return true;
  }
  return false;
}

function parseConfigurableVariationMatch(
  variationsStr: string | undefined,
  variantRefLower: string,
  itemSkuLower: string
): Record<string, string> {
  if (!variationsStr) return {};
  const entries = variationsStr.split("|");
  for (const entry of entries) {
    const rawMap: Record<string, string> = {};
    let rowSku = "";
    for (const pair of entry.split(",")) {
      const eqIdx = pair.indexOf("=");
      if (eqIdx === -1) continue;
      const k = pair.slice(0, eqIdx).trim();
      const v = pair.slice(eqIdx + 1).trim();
      if (!k || !v) continue;
      if (k.toLowerCase() === "sku") {
        rowSku = v.toLowerCase();
      } else {
        rawMap[k] = v;
      }
    }
    if (rowSku && (rowSku === variantRefLower || rowSku === itemSkuLower)) {
      return rawMap;
    }
  }
  return {};
}

async function resolveFallbackProductsByItem(items: any[]): Promise<Map<string, any>> {
  const productMap = new Map<string, any>();
  const itemsNeedingLookup = items.filter(
    (it) => !hasInlineVariantDetails(it) && (it?.productId || it?.sku || it?.variantId)
  );
  if (itemsNeedingLookup.length === 0) return productMap;

  try {
    const mongoose = (await import("mongoose")).default;
    const { ProductModel } = await import("../../modules/product/product.model");
    const isFindMocked = Boolean((ProductModel.find as any)?.mock);
    if (mongoose.connection?.readyState !== 1 && !isFindMocked) {
      return productMap;
    }

    const objectIds = Array.from(
      new Set(
        itemsNeedingLookup
          .map((it) => String(it?.productId || "").trim())
          .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
      )
    );
    const skusOrIds = Array.from(
      new Set(
        itemsNeedingLookup
          .flatMap((it) => [
            String(it?.sku || "").trim(),
            String(it?.variantId || "").trim(),
            String(it?.productId || "").trim(),
          ])
          .filter(Boolean)
      )
    );

    if (objectIds.length === 0 && skusOrIds.length === 0) {
      return productMap;
    }

    const orClauses: any[] = [];
    if (objectIds.length > 0) orClauses.push({ _id: { $in: objectIds } });
    if (skusOrIds.length > 0) {
      orClauses.push({ sku: { $in: skusOrIds } });
      orClauses.push({ slug: { $in: skusOrIds } });
      orClauses.push({ "variants.sku": { $in: skusOrIds } });
      orClauses.push({ "variants.id": { $in: skusOrIds } });
    }

    const docs = await ProductModel.find({ $or: orClauses })
      .select("name slug sku variants attributes configurableVariationLabels configurableVariations")
      .lean()
      .exec();

    for (const doc of docs as any[]) {
      if (doc?._id) productMap.set(`id:${String(doc._id)}`, doc);
      if (doc?.slug) productMap.set(`slug:${String(doc.slug).trim().toLowerCase()}`, doc);
      if (doc?.sku) productMap.set(`sku:${String(doc.sku).trim().toLowerCase()}`, doc);
      if (Array.isArray(doc?.variants)) {
        for (const v of doc.variants) {
          if (v?.sku) productMap.set(`vsku:${String(v.sku).trim().toLowerCase()}`, doc);
          if (v?.id) productMap.set(`vid:${String(v.id).trim().toLowerCase()}`, doc);
        }
      }
    }
  } catch {
    // Non-blocking: fall back to inline item fields if product lookup fails
  }

  return productMap;
}

const MAX_WHATSAPP_ITEMS_SUMMARY_LENGTH = 900;

/**
 * Formats an order's line items into a concise, single-line summary for AiSensy/Meta templates,
 * resolving product variant Color, Size/option, and Quantity while respecting WhatsApp parameter limits.
 */
export async function buildOrderItemsSummary(order: any): Promise<string> {
  const items = Array.isArray(order?.items)
    ? order.items.filter((it: any) => it && typeof it === "object")
    : [];
  if (items.length === 0) return "Riding Gear Order";

  const candidateItems = items.slice(0, 50);
  const productMap = await resolveFallbackProductsByItem(candidateItems);

  const formattedItems = candidateItems.map((it: any) => {
    const inlineAttrs = toPlainAttributesRecord(
      it?.selectedAttributes || it?.attributes || it?.variant?.attributes
    );

    const pid = String(it?.productId || "").trim();
    const pidLower = pid.toLowerCase();
    const itemSkuLower = String(it?.sku || "").trim().toLowerCase();
    const variantRefLower = String(it?.variantId || "").trim().toLowerCase();

    const fallbackProduct =
      (pid ? productMap.get(`id:${pid}`) : undefined) ||
      (pidLower ? productMap.get(`sku:${pidLower}`) || productMap.get(`slug:${pidLower}`) : undefined) ||
      (itemSkuLower ? productMap.get(`sku:${itemSkuLower}`) || productMap.get(`vsku:${itemSkuLower}`) : undefined) ||
      (variantRefLower
        ? productMap.get(`vsku:${variantRefLower}`) ||
          productMap.get(`vid:${variantRefLower}`) ||
          productMap.get(`sku:${variantRefLower}`)
        : undefined);

    const variationLabels = it?.configurableVariationLabels || fallbackProduct?.configurableVariationLabels;
    const matchedVariant =
      fallbackProduct && Array.isArray(fallbackProduct.variants)
        ? fallbackProduct.variants.find((v: any) => {
            const vId = String(v?.id || "").trim().toLowerCase();
            const vSku = String(v?.sku || "").trim().toLowerCase();
            if (
              (variantRefLower && (vId === variantRefLower || vSku === variantRefLower)) ||
              (itemSkuLower && vSku === itemSkuLower)
            ) {
              return true;
            }
            if (variantRefLower) {
              const vAttrs = toPlainAttributesRecord(v?.attributes);
              const vCol = extractVariantColorFromAttributes(vAttrs).toLowerCase();
              const vSec = (extractVariantSecondaryOption(vAttrs, variationLabels)?.value || "").toLowerCase();
              if (
                (vCol || vSec) &&
                (`${vCol}-${vSec}` === variantRefLower ||
                  (vCol && !vSec && vCol === variantRefLower) ||
                  (vSec && !vCol && vSec === variantRefLower))
              ) {
                return true;
              }
            }
            return false;
          })
        : undefined;

    let rawFallbackAttrs: Record<string, string> = {};
    if (matchedVariant?.attributes) {
      rawFallbackAttrs = toPlainAttributesRecord(matchedVariant.attributes);
    } else if (fallbackProduct?.configurableVariations && (variantRefLower || itemSkuLower)) {
      rawFallbackAttrs = parseConfigurableVariationMatch(
        fallbackProduct.configurableVariations,
        variantRefLower,
        itemSkuLower
      );
    } else if (
      fallbackProduct &&
      (!Array.isArray(fallbackProduct.variants) || fallbackProduct.variants.length === 0) &&
      fallbackProduct.attributes
    ) {
      rawFallbackAttrs = toPlainAttributesRecord(fallbackProduct.attributes);
    }

    const fallbackAttrs = filterVariantOptionAttributes(rawFallbackAttrs, variationLabels);
    const attrs: Record<string, string> = {
      ...fallbackAttrs,
      ...inlineAttrs,
    };

    const rawColor =
      it?.selectedColor ||
      it?.color ||
      it?.colour ||
      it?.product?.selectedColor ||
      extractVariantColorFromAttributes(attrs);
    const color = isMeaningfulVariantValue(rawColor) ? String(rawColor).trim() : "";

    const secondaryOpt = extractVariantSecondaryOption(attrs, variationLabels);
    const rawDirectSize = it?.selectedSize || it?.size || it?.product?.selectedSize;
    const directSize = isMeaningfulVariantValue(rawDirectSize) ? String(rawDirectSize).trim() : "";

    const secondaryValue =
      secondaryOpt && isMeaningfulVariantValue(secondaryOpt.value)
        ? secondaryOpt.value.trim()
        : directSize;
    const secondaryLabel =
      secondaryOpt && secondaryOpt.label && secondaryOpt.label !== "SIZE" && !secondaryOpt.key.toLowerCase().includes("size")
        ? toTitleLabel(secondaryOpt.label)
        : "Size";

    const details: string[] = [];
    if (color) details.push(`Color: ${color}`);
    if (secondaryValue) details.push(`${secondaryLabel}: ${secondaryValue}`);

    // Include additional non-size variant option attributes (e.g. visor tint / pack alongside size)
    for (const [rawKey, rawVal] of Object.entries(attrs)) {
      const lk = rawKey.trim().toLowerCase();
      if (!isMeaningfulVariantValue(rawVal)) continue;
      if (lk.includes("color") || lk.includes("colour")) continue;
      if (secondaryOpt && rawKey === secondaryOpt.key) continue;
      if (secondaryValue && (lk === "size" || lk.includes("size") || lk.startsWith("eu_"))) continue;
      const cleanVal = rawVal.trim();
      if (cleanVal.toLowerCase() === color.toLowerCase() || cleanVal.toLowerCase() === secondaryValue.toLowerCase()) {
        continue;
      }
      details.push(`${toTitleLabel(rawKey)}: ${cleanVal}`);
    }

    if (details.length === 0 && isMeaningfulVariantValue(it?.variantName)) {
      details.push(String(it.variantName).trim());
    }

    const parsedQty = Number(it?.quantity);
    const qty = Number.isFinite(parsedQty) && parsedQty >= 1 ? Math.floor(parsedQty) : 1;
    details.push(`Qty: ${qty}`);

    const itemName =
      sanitizeWhatsAppParam(String(it?.name || it?.product?.name || fallbackProduct?.name || "")) || "Item";
    return `${itemName} (${sanitizeWhatsAppParam(details.join(", "))})`;
  });

  const included: string[] = [];
  let currentLength = 0;

  for (let idx = 0; idx < formattedItems.length; idx++) {
    const entry = formattedItems[idx];
    const remainingAfterThis = items.length - (idx + 1);
    const suffixReserve = remainingAfterThis > 0 ? ` +${remainingAfterThis} more`.length : 0;
    const separatorLen = included.length > 0 ? 2 : 0;

    if (included.length === 0) {
      const firstBudget = MAX_WHATSAPP_ITEMS_SUMMARY_LENGTH - suffixReserve;
      if (entry.length > firstBudget && firstBudget > 20) {
        included.push(`${entry.slice(0, firstBudget - 3).trimEnd()}...`);
      } else {
        included.push(entry);
      }
      currentLength = included[0].length;
      continue;
    }

    if (currentLength + separatorLen + entry.length + suffixReserve > MAX_WHATSAPP_ITEMS_SUMMARY_LENGTH) {
      break;
    }

    included.push(entry);
    currentLength += separatorLen + entry.length;
  }

  const remainingCount = items.length - included.length;
  return sanitizeWhatsAppParam(
    included.join(", ") + (remainingCount > 0 ? ` +${remainingCount} more` : "")
  );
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
  const itemsSummary = await buildOrderItemsSummary(order);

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
  const normalizedShipmentUrl = shipment.trackingUrl
    ? shipment.trackingUrl.replace(/^https?:\/\/(www\.)?shiprocket\.co\/tracking\//i, "https://store4riders.shiprocket.co/tracking/")
    : undefined;
  const trackingUrl =
    normalizedShipmentUrl ||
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
 * Dispatches the Order Shipped/Dispatched WhatsApp template at most once per order using an atomic
 * DB timestamp claim on `shippedWaSentAt`, shared between courier webhooks, manual AWB dispatch, and admin status updates.
 */
export async function sendOrderShippedWhatsAppOnce(
  order: any,
  shipment: { courierName?: string; awb?: string; trackingUrl?: string },
  user?: any,
  sendImpl: typeof sendOrderShippedWhatsApp = sendOrderShippedWhatsApp
): Promise<WhatsAppSendResult> {
  if (!order || order.shippedWaSentAt) {
    return { sent: false, skipped: true, reason: "Order shipped WhatsApp already sent" };
  }
  if (
    sendImpl === sendOrderShippedWhatsApp &&
    (!(process.env.WHATSAPP_PROVIDER || "").trim() ||
      !(process.env.WHATSAPP_TEMPLATE_ORDER_SHIPPED || "").trim())
  ) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_SHIPPED is not configured" };
  }

  const orderDbId = String(order?._id || order?.id || "").trim();
  let claimed = false;
  let OrderModelRef: any = null;

  try {
    const mongoose = (await import("mongoose")).default;
    const { OrderModel } = await import("../../modules/order/order.model");
    OrderModelRef = OrderModel;
    const canUseDbClaim =
      Boolean(orderDbId) &&
      mongoose.Types.ObjectId.isValid(orderDbId) &&
      (mongoose.connection?.readyState === 1 || Boolean((OrderModel.findOneAndUpdate as any)?.mock));

    if (canUseDbClaim) {
      const claimedDoc = await OrderModel.findOneAndUpdate(
        {
          _id: orderDbId,
          $or: [{ shippedWaSentAt: { $exists: false } }, { shippedWaSentAt: null }],
        },
        { $set: { shippedWaSentAt: new Date() } },
        { new: true }
      )
        .lean()
        .exec();
      if (!claimedDoc) {
        return { sent: false, skipped: true, reason: "Order shipped WhatsApp already sent" };
      }
      claimed = true;
    }
  } catch {
    // Non-blocking: proceed cleanly if DB claim check cannot run
  }

  const res = await sendImpl(order, shipment, user);
  if (!res?.sent && !res?.skipped && claimed && OrderModelRef) {
    await OrderModelRef.updateOne(
      { _id: orderDbId },
      { $unset: { shippedWaSentAt: 1 } }
    )
      .exec()
      .catch(() => {});
  }
  return res;
}

/**
 * Dispatches the Order Reached Destination Hub WhatsApp template (order_reached_destination_hub).
 * Template params order: [firstName, orderNumber, destinationCity]
 */
export async function sendOrderReachedDestinationHubWhatsApp(
  order: any,
  destinationCity?: string,
  user?: any
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_DESTINATION_HUB || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_DESTINATION_HUB is not configured" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  const city =
    sanitizeWhatsAppParam(String(destinationCity || order?.shippingAddress?.city || "")) ||
    "your city";

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [firstName, orderNumber, city],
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
 * Dispatches the Order Delivered WhatsApp template at most once per order using an atomic
 * DB timestamp claim on `deliveredWaSentAt`, shared between courier webhooks and admin manual updates.
 */
export async function sendOrderDeliveredWhatsAppOnce(
  order: any,
  user?: any,
  sendImpl: typeof sendOrderDeliveredWhatsApp = sendOrderDeliveredWhatsApp
): Promise<WhatsAppSendResult> {
  if (!order || order.deliveredWaSentAt) {
    return { sent: false, skipped: true, reason: "Order delivered WhatsApp already sent" };
  }
  if (
    !(process.env.WHATSAPP_PROVIDER || "").trim() ||
    !(process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED || "").trim()
  ) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_DELIVERED is not configured" };
  }

  const orderDbId = String(order?._id || order?.id || "").trim();
  let claimed = false;
  let OrderModelRef: any = null;

  try {
    const mongoose = (await import("mongoose")).default;
    const { OrderModel } = await import("../../modules/order/order.model");
    OrderModelRef = OrderModel;
    const canUseDbClaim =
      Boolean(orderDbId) &&
      mongoose.Types.ObjectId.isValid(orderDbId) &&
      (mongoose.connection?.readyState === 1 || Boolean((OrderModel.findOneAndUpdate as any)?.mock));

    if (canUseDbClaim) {
      const claimedDoc = await OrderModel.findOneAndUpdate(
        {
          _id: orderDbId,
          $or: [{ deliveredWaSentAt: { $exists: false } }, { deliveredWaSentAt: null }],
        },
        { $set: { deliveredWaSentAt: new Date() } },
        { new: true }
      )
        .lean()
        .exec();
      if (!claimedDoc) {
        return { sent: false, skipped: true, reason: "Order delivered WhatsApp already sent" };
      }
      claimed = true;
    }
  } catch {
    // Non-blocking: proceed cleanly if DB claim check cannot run
  }

  const res = await sendImpl(order, user);
  if (!res?.sent && !res?.skipped && claimed && OrderModelRef) {
    await OrderModelRef.updateOne(
      { _id: orderDbId },
      { $unset: { deliveredWaSentAt: 1 } }
    )
      .exec()
      .catch(() => {});
  }
  return res;
}

/**
 * Dispatches the Order Cancelled WhatsApp template (order_cancelled) when configured in .env.
 * Sequential template params order: [firstName, orderNumber, orderedProductSummary, reason]
 */
export async function sendOrderCancelledWhatsApp(
  order: any,
  reason?: string,
  user?: any
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_ORDER_CANCELLED || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_CANCELLED is not configured" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  if (!orderNumber) {
    return { sent: false, skipped: true, reason: "Order number is missing" };
  }

  const itemsSummary = await buildOrderItemsSummary(order);
  const rawReason = sanitizeWhatsAppParam(String(reason || order?.cancelReason || ""));
  const cleanReason =
    rawReason.length > 120
      ? `${rawReason.slice(0, 117).trimEnd()}...`
      : rawReason || "Cancelled upon request";

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [firstName, orderNumber, itemsSummary, cleanReason],
  });
}

/**
 * Dispatches the Order Cancelled WhatsApp template at most once per order using an atomic
 * DB timestamp claim on `cancelledWaSentAt`, shared across customer cancel, admin cancel, and full refund.
 */
export async function sendOrderCancelledWhatsAppOnce(
  order: any,
  reason?: string,
  user?: any,
  sendImpl: typeof sendOrderCancelledWhatsApp = sendOrderCancelledWhatsApp
): Promise<WhatsAppSendResult> {
  if (!order || order.cancelledWaSentAt) {
    return { sent: false, skipped: true, reason: "Order cancelled WhatsApp already sent" };
  }
  if (
    !(process.env.WHATSAPP_PROVIDER || "").trim() ||
    !(process.env.WHATSAPP_TEMPLATE_ORDER_CANCELLED || "").trim()
  ) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ORDER_CANCELLED is not configured" };
  }

  const orderDbId = String(order?._id || order?.id || "").trim();
  let claimed = false;
  let OrderModelRef: any = null;

  try {
    const mongoose = (await import("mongoose")).default;
    const { OrderModel } = await import("../../modules/order/order.model");
    OrderModelRef = OrderModel;
    const canUseDbClaim =
      Boolean(orderDbId) &&
      mongoose.Types.ObjectId.isValid(orderDbId) &&
      (mongoose.connection?.readyState === 1 || Boolean((OrderModel.findOneAndUpdate as any)?.mock));

    if (canUseDbClaim) {
      const claimedDoc = await OrderModel.findOneAndUpdate(
        {
          _id: orderDbId,
          $or: [{ cancelledWaSentAt: { $exists: false } }, { cancelledWaSentAt: null }],
        },
        { $set: { cancelledWaSentAt: new Date() } },
        { new: true }
      )
        .lean()
        .exec();
      if (!claimedDoc) {
        return { sent: false, skipped: true, reason: "Order cancelled WhatsApp already sent" };
      }
      claimed = true;
    }
  } catch {
    // Non-blocking: proceed cleanly if DB claim check cannot run
  }

  const res = await sendImpl(order, reason, user);
  if (!res?.sent && !res?.skipped && claimed && OrderModelRef) {
    await OrderModelRef.updateOne(
      { _id: orderDbId },
      { $unset: { cancelledWaSentAt: 1 } }
    )
      .exec()
      .catch(() => {});
  }
  return res;
}

/**
 * Dispatches the Service Review Request (Google) WhatsApp template (service_review_request),
 * intended for 1 day (24h) after delivery. The Google Review button is a static URL configured
 * on the template itself.
 * Template params order: [firstName, orderNumber]
 */
export async function sendServiceReviewRequestWhatsApp(
  order: any,
  user?: any
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_SERVICE_REVIEW || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_SERVICE_REVIEW is not configured" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  if (!orderNumber) {
    return { sent: false, skipped: true, reason: "Order number is missing" };
  }

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [firstName, orderNumber],
  });
}

export interface ReviewableOrderItem {
  productId?: string;
  name: string;
  slug: string;
}

/**
 * Resolves all unique order items that map to live canonical product slugs (excluding any
 * productIds the user has already reviewed) so product names and review URLs always match.
 * Deduplicates multiple variants (e.g. two sizes/colors) of the same product into one entry.
 */
export async function resolveReviewableOrderItems(
  order: any,
  excludeProductIds?: Set<string>
): Promise<ReviewableOrderItem[]> {
  const rawItems = Array.isArray(order?.items)
    ? order.items.filter((it: any) => it && typeof it === "object")
    : [];
  if (rawItems.length === 0) return [];

  const normalizeSlug = (raw: unknown): string => {
    const cleaned = String(raw || "")
      .trim()
      .split(/[?#]/)[0]
      .replace(/^\/+|\/+$/g, "")
      .replace(/\s+/g, "-");
    if (!cleaned || cleaned.toLowerCase() === "undefined" || cleaned.toLowerCase() === "null") {
      return "";
    }
    return cleaned;
  };

  const isLiveProduct = (doc: any): boolean => {
    const st = String(doc?.status || "").trim().toLowerCase();
    return st !== "archived" && st !== "draft";
  };

  const candidates = rawItems.filter((it: any) => {
    const pid = String(it?.productId || it?.product?._id || it?.product?.id || "").trim();
    if (pid && excludeProductIds?.has(pid)) return false;
    return true;
  });
  if (candidates.length === 0) return [];

  const seenKeys = new Set<string>();
  const pushUnique = (out: ReviewableOrderItem[], item: ReviewableOrderItem) => {
    const slugKey = `slug:${item.slug.toLowerCase()}`;
    const pidKey = item.productId ? `id:${item.productId}` : "";
    if (seenKeys.has(slugKey) || (pidKey && seenKeys.has(pidKey))) return;
    seenKeys.add(slugKey);
    if (pidKey) seenKeys.add(pidKey);
    out.push(item);
  };

  const mongoose = (await import("mongoose")).default;
  const { ProductModel } = await import("../../modules/product/product.model");
  const canQueryProducts =
    Boolean(ProductModel && typeof ProductModel.find === "function") &&
    (mongoose.connection?.readyState === 1 || Boolean((ProductModel.find as any)?.mock));

  // If DB is unavailable (e.g. disconnected unit test), allow inline valid slug + name directly
  if (!canQueryProducts) {
    const out: ReviewableOrderItem[] = [];
    for (const it of candidates) {
      const slug = normalizeSlug(it?.slug || it?.product?.slug);
      const rawName = String(it?.name || it?.product?.name || "").trim();
      if (!slug || !rawName) continue;
      const productId = String(it?.productId || it?.product?._id || it?.product?.id || "").trim() || undefined;
      pushUnique(out, { productId, name: rawName, slug });
    }
    return out;
  }

  // With DB connected, verify live product status and resolve missing slugs/names cleanly
  try {
    const objectIds = Array.from(
      new Set(
        candidates
          .map((it: any) => String(it?.productId || "").trim())
          .filter((id: string) => id && mongoose.Types.ObjectId.isValid(id))
      )
    );
    const skus = Array.from(
      new Set(
        candidates
          .flatMap((it: any) => [String(it?.sku || "").trim(), String(it?.variantId || "").trim()])
          .filter(Boolean)
      )
    );
    const inlineSlugs = Array.from(
      new Set(candidates.map((it: any) => normalizeSlug(it?.slug || it?.product?.slug)).filter(Boolean))
    );
    if (objectIds.length === 0 && skus.length === 0 && inlineSlugs.length === 0) return [];

    const orClauses: any[] = [];
    if (objectIds.length > 0) orClauses.push({ _id: { $in: objectIds } });
    if (skus.length > 0) {
      orClauses.push({ sku: { $in: skus } });
      orClauses.push({ "variants.sku": { $in: skus } });
      orClauses.push({ "variants.id": { $in: skus } });
    }
    if (inlineSlugs.length > 0) {
      orClauses.push({ slug: { $in: inlineSlugs } });
    }

    const docs = await ProductModel.find({ $or: orClauses })
      .select("_id name slug sku status variants.sku variants.id")
      .lean()
      .exec();

    const byId = new Map<string, any>();
    const bySlug = new Map<string, any>();
    const bySku = new Map<string, any>();
    for (const doc of docs as any[]) {
      if (doc?._id) byId.set(String(doc._id), doc);
      if (doc?.slug) bySlug.set(normalizeSlug(doc.slug).toLowerCase(), doc);
      if (doc?.sku) bySku.set(String(doc.sku).trim().toLowerCase(), doc);
      if (Array.isArray(doc?.variants)) {
        for (const v of doc.variants) {
          if (v?.sku) bySku.set(String(v.sku).trim().toLowerCase(), doc);
          if (v?.id) bySku.set(String(v.id).trim().toLowerCase(), doc);
        }
      }
    }

    const out: ReviewableOrderItem[] = [];
    for (const it of candidates) {
      const pid = String(it?.productId || "").trim();
      const inlineSlug = normalizeSlug(it?.slug || it?.product?.slug);
      const doc =
        (pid ? byId.get(pid) : null) ||
        (inlineSlug ? bySlug.get(inlineSlug.toLowerCase()) : null) ||
        (it?.sku ? bySku.get(String(it.sku).trim().toLowerCase()) : null) ||
        (it?.variantId ? bySku.get(String(it.variantId).trim().toLowerCase()) : null);
      if (!doc || !isLiveProduct(doc)) continue;
      const slug = normalizeSlug(doc?.slug || inlineSlug);
      const rawName = String(it?.name || doc?.name || "").trim();
      if (!slug || !rawName) continue;
      pushUnique(out, {
        productId: pid || (doc?._id ? String(doc._id) : undefined),
        name: rawName,
        slug,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Resolves the first order item that maps to a live canonical product slug (excluding any
 * productIds the user has already reviewed) so product name and review URL always match.
 */
export async function resolveReviewableOrderItem(
  order: any,
  excludeProductIds?: Set<string>
): Promise<ReviewableOrderItem | null> {
  const items = await resolveReviewableOrderItems(order, excludeProductIds);
  return items[0] ?? null;
}

/**
 * Dispatches the Product Review Request (Website) WhatsApp template (product_review_request),
 * intended for 3 days (72h) after delivery.
 * Sequential template params order (AiSensy-safe):
 * [firstName, productName, orderNumber, productReviewUrl]
 */
export async function sendProductReviewRequestWhatsApp(
  order: any,
  user?: any,
  options?: { excludeProductIds?: Set<string>; resolvedItem?: ReviewableOrderItem | null }
): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_PRODUCT_REVIEW || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_PRODUCT_REVIEW is not configured" };
  }

  const { customerName, firstName, phone, orderNumber } = resolveOrderWhatsAppContext(order, user);
  if (!orderNumber) {
    return { sent: false, skipped: true, reason: "Order number is missing" };
  }

  const item =
    options?.resolvedItem !== undefined
      ? options.resolvedItem
      : await resolveReviewableOrderItem(order, options?.excludeProductIds);
  if (!item?.slug) {
    return { sent: false, skipped: true, reason: "No reviewable product with a valid slug found" };
  }

  const rawCleanName = sanitizeWhatsAppParam(item.name);
  const productName =
    rawCleanName.length > 100 ? `${rawCleanName.slice(0, 97).trimEnd()}...` : rawCleanName || "your gear";
  const frontendBase = (process.env.FRONTEND_URL || "https://store4riders.com").trim().replace(/\/+$/, "");
  const encodedSlug = item.slug
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  if (!encodedSlug) {
    return { sent: false, skipped: true, reason: "No reviewable product with a valid slug found" };
  }
  const productReviewUrl = `${frontendBase}/${encodedSlug}#customer-reviews`;

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [firstName, productName, orderNumber, productReviewUrl],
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
  const itemsSummary = await buildOrderItemsSummary(order);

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
 * Template params order: [firstName, orderAmount, orderNumber, retryUrl]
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
  const retryUrl = `${frontendBase}/checkout${orderNumber ? `?failed=true&orderId=${encodeURIComponent(orderNumber)}` : ""}`;

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [
      firstName,
      totalAmount,
      orderNumber,
      retryUrl,
    ],
  });
}

/**
 * Dispatches the Abandoned Cart Reminder WhatsApp template (abandoned_cart_reminder) when configured in .env.
 * Template params order: [firstName, orderedProductSummary, cartUrl]
 */
export async function sendAbandonedCartWhatsApp(cart: any, user?: any): Promise<WhatsAppSendResult> {
  const templateName = (process.env.WHATSAPP_TEMPLATE_ABANDONED_CART || "").trim();
  if (!templateName) {
    return { sent: false, skipped: true, reason: "WHATSAPP_TEMPLATE_ABANDONED_CART is not configured" };
  }

  const items = Array.isArray(cart?.items)
    ? cart.items.filter((it: any) => it && typeof it === "object")
    : [];
  if (items.length === 0) {
    return { sent: false, skipped: true, reason: "Cart is empty" };
  }

  const customerName =
    (user ? [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.name : "") ||
    "Rider";
  const firstName = customerName.trim().split(/\s+/)[0] || "Rider";
  const phone = user?.phone || "";
  if (!phone) {
    return { sent: false, skipped: true, reason: "Recipient phone number is missing" };
  }

  const frontendBase = (process.env.FRONTEND_URL || "https://store4riders.com").replace(/\/$/, "");
  const cartUrl = `${frontendBase}/cart`;
  const itemsSummary = await buildOrderItemsSummary({ items });

  return sendWhatsAppTemplate({
    phone,
    templateName,
    userName: customerName,
    templateParams: [firstName, itemsSummary, cartUrl],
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
    buttons: [
      {
        type: "button",
        sub_type: "url",
        index: 0,
        parameters: [{ type: "text", text: otp }],
      },
    ],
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

    const controllerSignal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(8000)
      : undefined;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        ...(controllerSignal ? { signal: controllerSignal } : {}),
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
