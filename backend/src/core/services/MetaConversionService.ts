import crypto from "crypto";
import { logger } from "@/core/utils/logger";

export interface MetaUserData {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  clientIp?: string;
  clientUserAgent?: string;
  fbp?: string;
  fbc?: string;
}

export interface MetaCustomData {
  value?: number;
  currency?: string;
  content_type?: string;
  content_ids?: string[];
  contents?: Array<{
    id: string;
    quantity: number;
    item_price?: number;
  }>;
  order_id?: string;
}

export interface MetaEventPayload {
  eventName: "Purchase" | "AddToCart" | "InitiateCheckout" | "ViewContent";
  eventId: string;
  eventSourceUrl?: string;
  userData: MetaUserData;
  customData?: MetaCustomData;
}

function hashSha256(value?: string): string | undefined {
  if (!value) return undefined;
  const clean = value.trim().toLowerCase();
  if (!clean) return undefined;
  return crypto.createHash("sha256").update(clean).digest("hex");
}

function hashPhone(phone?: string): string | undefined {
  if (!phone) return undefined;
  // Clean all non-digits
  const digitsOnly = phone.replace(/\D/g, "");
  if (!digitsOnly) return undefined;
  return crypto.createHash("sha256").update(digitsOnly).digest("hex");
}

function hashCountry(country?: string): string | undefined {
  if (!country) return undefined;
  const clean = country.trim().toLowerCase();
  if (!clean) return undefined;
  if (clean === "india" || clean === "in") {
    return hashSha256("in");
  }
  return hashSha256(clean);
}

function splitFullName(fullName?: string): { firstName?: string; lastName?: string } {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { firstName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

export class MetaConversionService {
  private static apiVersion = "v19.0";

  private static async resolvePixelId(): Promise<string | undefined> {
    const envPixel = (process.env.FB_PIXEL_ID || process.env.NEXT_PUBLIC_FB_PIXEL_ID || "").trim();
    if (envPixel) return envPixel;
    try {
      const { SettingRepository } = await import("../../modules/settings/setting.repository");
      const settings = await SettingRepository.getSettings();
      const dbPixel = (settings?.fbPixelId || "").trim();
      return dbPixel || undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Dispatches a server-side event to Meta Conversions API (CAPI).
   * Safe to call fire-and-forget: never throws or disrupts critical checkout flows.
   */
  static async sendEvent(payload: MetaEventPayload): Promise<boolean> {
    const pixelId = await this.resolvePixelId();
    const accessToken = (process.env.FB_ACCESS_TOKEN || "").trim();

    if (!pixelId || !accessToken) {
      logger.info(
        `[MetaCAPI] Skipped ${payload.eventName} (${payload.eventId}): FB_PIXEL_ID or FB_ACCESS_TOKEN not configured.`
      );
      return false;
    }

    try {
      const hashedEmail = hashSha256(payload.userData.email);
      const hashedPhone = hashPhone(payload.userData.phone);
      const hashedFirstName = hashSha256(payload.userData.firstName);
      const hashedLastName = hashSha256(payload.userData.lastName);
      const hashedCity = hashSha256(payload.userData.city?.replace(/\s+/g, ""));
      const hashedState = hashSha256(payload.userData.state?.replace(/\s+/g, ""));
      const hashedZip = hashSha256(payload.userData.pincode?.replace(/\s+/g, ""));
      const hashedCountry = hashCountry(payload.userData.country);

      const siteUrl = (
        process.env.NEXT_PUBLIC_SITE_URL ||
        process.env.NEXT_PUBLIC_APP_URL ||
        "https://www.store4riders.com"
      ).replace(/\/+$/, "");

      const eventData = {
        event_name: payload.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: payload.eventId,
        action_source: "website",
        event_source_url: payload.eventSourceUrl || siteUrl,
        user_data: {
          ...(hashedEmail && { em: [hashedEmail] }),
          ...(hashedPhone && { ph: [hashedPhone] }),
          ...(hashedFirstName && { fn: [hashedFirstName] }),
          ...(hashedLastName && { ln: [hashedLastName] }),
          ...(hashedCity && { ct: [hashedCity] }),
          ...(hashedState && { st: [hashedState] }),
          ...(hashedZip && { zp: [hashedZip] }),
          ...(hashedCountry && { country: [hashedCountry] }),
          ...(payload.userData.clientIp && { client_ip_address: payload.userData.clientIp }),
          ...(payload.userData.clientUserAgent && {
            client_user_agent: payload.userData.clientUserAgent,
          }),
          ...(payload.userData.fbp && { fbp: payload.userData.fbp }),
          ...(payload.userData.fbc && { fbc: payload.userData.fbc }),
        },
        custom_data: {
          currency: payload.customData?.currency || "INR",
          ...(payload.customData?.value !== undefined ? { value: payload.customData.value } : {}),
          content_type: payload.customData?.content_type || "product",
          ...(payload.customData?.content_ids?.length
            ? { content_ids: payload.customData.content_ids }
            : {}),
          ...(payload.customData?.contents?.length
            ? { contents: payload.customData.contents }
            : {}),
          ...(payload.customData?.order_id ? { order_id: payload.customData.order_id } : {}),
        },
      };

      const url = `https://graph.facebook.com/${this.apiVersion}/${pixelId}/events?access_token=${accessToken}`;

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          data: [eventData],
        }),
        signal: AbortSignal.timeout(10000),
      });

      const result = await response.json();

      if (!response.ok) {
        logger.error(
          `[MetaCAPI] Failed to dispatch ${payload.eventName} (${payload.eventId}): ${JSON.stringify(
            result
          )}`
        );
        return false;
      }

      logger.info(
        `[MetaCAPI] Successfully dispatched ${payload.eventName} (${payload.eventId}) with status ${response.status}.`
      );
      return true;
    } catch (err: any) {
      logger.error(
        `[MetaCAPI] Unexpected error dispatching ${payload.eventName} (${payload.eventId}): ${err.message}`
      );
      return false;
    }
  }

  /**
   * Helper to dispatch Purchase event on order confirmation.
   */
  static async trackPurchase(
    order: any,
    clientIp?: string,
    clientUserAgent?: string,
    user?: any
  ): Promise<void> {
    if (!order) return;

    const eventId = String(order.orderNumber || order._id || order.id || "");
    if (!eventId) return;

    const email =
      order.shippingAddress?.email ||
      order.guestEmail ||
      order.customerEmail ||
      order.customer?.email ||
      user?.email;
    const phone = order.shippingAddress?.phone || order.customer?.phone || user?.phone;
    const parsedFromFullName = splitFullName(order.shippingAddress?.fullName || user?.name);
    const firstName =
      order.shippingAddress?.firstName ||
      order.customer?.firstName ||
      user?.firstName ||
      parsedFromFullName.firstName;
    const lastName =
      order.shippingAddress?.lastName ||
      order.customer?.lastName ||
      user?.lastName ||
      parsedFromFullName.lastName;

    const items = (order.items || [])
      .map((i: any) => ({
        id: String(i?.sku || i?.productId || "").trim(),
        quantity: Math.max(1, Number(i?.quantity) || 1),
        item_price: Number(i?.unitPrice ?? i?.price ?? 0),
      }))
      .filter((i: any) => Boolean(i.id));

    await this.sendEvent({
      eventName: "Purchase",
      eventId,
      userData: {
        email,
        phone,
        firstName,
        lastName,
        city: order.shippingAddress?.city,
        state: order.shippingAddress?.state,
        pincode: order.shippingAddress?.pincode,
        country: order.shippingAddress?.country || "India",
        clientIp,
        clientUserAgent,
      },
      customData: {
        currency: order.pricing?.currency || "INR",
        value: Number(order.pricing?.total ?? order.totalAmount ?? 0),
        content_type: "product",
        content_ids: items.map((i: any) => i.id),
        contents: items,
        order_id: eventId,
      },
    });
  }
}
