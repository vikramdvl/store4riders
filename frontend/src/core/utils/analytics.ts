/**
 * @file analytics.ts
 * @description Enterprise Analytics & Event Tracking for Google Analytics 4 (GA4) & Meta Facebook Pixel.
 * Pushes standard eCommerce events to GTM dataLayer and fbq pixel queue.
 */

declare global {
  interface Window {
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
    fbq?: (
      command: "track" | "trackCustom" | "init",
      eventName: string,
      params?: Record<string, any>,
      options?: { eventID?: string }
    ) => void;
  }
}

export interface AnalyticsItem {
  id: string;
  name: string;
  category?: string;
  price: number;
  quantity?: number;
  brand?: string;
  variant?: string;
  contentType?: "product" | "product_group";
}

export interface AnalyticsOrder {
  orderId: string;
  total: number;
  tax?: number;
  shipping?: number;
  coupon?: string;
  items: AnalyticsItem[];
}

export interface CatalogIdCandidate {
  variantId?: string | null;
  sku?: string | null;
  productSku?: string | null;
  productId?: string | null;
  fallbackId?: string | null;
  selectedColor?: string | null;
  selectedSize?: string | null;
}

let metaEventCounter = 0;

/**
 * Generates a unique Meta Pixel eventID for browser ↔ CAPI deduplication.
 * Uses crypto.randomUUID when available, with a deterministic monotonic fallback.
 */
export function generateMetaEventId(prefix: string = "evt"): string {
  const safePrefix = String(prefix || "evt").replace(/[^a-z0-9_-]/gi, "").toLowerCase() || "evt";
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${safePrefix}_${crypto.randomUUID()}`;
  }
  metaEventCounter += 1;
  return `${safePrefix}_${Date.now()}_${metaEventCounter}`;
}

const MONGO_OBJECT_ID_REGEX = /^[a-f0-9]{24}$/i;

function isLikelyMongoObjectId(value: string): boolean {
  return MONGO_OBJECT_ID_REGEX.test(value);
}

/**
 * Resolves the exact product identifier matching /feed/facebook.csv `id` column:
 * variant SKU (configurable) > product SKU (simple/parent) > non-empty fallback ID.
 * Avoids preferring MongoDB ObjectIds or synthetic `${color}-${size}` labels over SKUs.
 */
export function resolveCatalogContentId(candidate: CatalogIdCandidate): string {
  const clean = (v?: string | null): string => (typeof v === "string" ? v.trim() : "");
  const explicitSku = clean(candidate.sku);
  const productSku = clean(candidate.productSku);
  const variantId = clean(candidate.variantId);
  const productId = clean(candidate.productId);
  const fallbackId = clean(candidate.fallbackId);
  const color = clean(candidate.selectedColor);
  const size = clean(candidate.selectedSize);
  const syntheticColorSize = color || size ? `${color}-${size}`.toLowerCase() : "";

  const isSyntheticVariant =
    Boolean(variantId) &&
    Boolean(syntheticColorSize) &&
    variantId.toLowerCase() === syntheticColorSize;

  // 1. Explicit SKU (set on PDP/QuickAdd/live checkout lookup — already prefers variant SKU)
  if (explicitSku && !isLikelyMongoObjectId(explicitSku)) {
    return explicitSku;
  }
  // 2. Real variant SKU stored in variantId (skip ObjectIds and synthetic color-size keys)
  if (variantId && !isLikelyMongoObjectId(variantId) && !isSyntheticVariant) {
    return variantId;
  }
  // 3. Product-level SKU (exact match for simple products; parent fallback otherwise)
  if (productSku && !isLikelyMongoObjectId(productSku)) {
    return productSku;
  }
  // 4. Last-resort fallbacks matching FeedService's `sku || _id` rule
  return explicitSku || productSku || (variantId && !isSyntheticVariant ? variantId : "") || productId || fallbackId || "";
}

/**
 * Safely push an event to Google Tag Manager dataLayer.
 */
export function pushToDataLayer(eventPayload: Record<string, any>): void {
  if (typeof window === "undefined") return;
  try {
    window.dataLayer = window.dataLayer || [];
    if (eventPayload.ecommerce) {
      // Clear previous ecommerce object per Google's GTM GA4 specification
      window.dataLayer.push({ ecommerce: null });
    }
    window.dataLayer.push(eventPayload);
    if (typeof window.gtag === "function" && typeof eventPayload.event === "string") {
      const { event, ecommerce, ...rest } = eventPayload;
      const gtagParams =
        ecommerce && typeof ecommerce === "object"
          ? { ...rest, ...ecommerce }
          : rest;
      window.gtag("event", event, gtagParams);
    }
  } catch {
    // Analytics must never break storefront flows
  }
}

/**
 * Safely track an event with Meta Facebook Pixel.
 */
export function trackMetaPixel(
  eventName: string,
  params?: Record<string, any>,
  options?: { eventID?: string }
): void {
  if (typeof window === "undefined" || typeof window.fbq !== "function") return;
  if (options?.eventID) {
    window.fbq("track", eventName, params, { eventID: options.eventID });
  } else if (params) {
    window.fbq("track", eventName, params);
  } else {
    window.fbq("track", eventName);
  }
}

/**
 * Track Page View on route change or initial load.
 */
export function trackPageView(url: string, title?: string, eventId?: string): void {
  pushToDataLayer({
    event: "page_view",
    page_location: url,
    page_title: title || (typeof document !== "undefined" ? document.title : ""),
  });
  trackMetaPixel("PageView", undefined, {
    eventID: eventId || generateMetaEventId("pv"),
  });
}

/**
 * Track PDP / Product View.
 */
export function trackViewItem(item: AnalyticsItem, eventId?: string): void {
  const formattedItem = {
    item_id: item.id,
    item_name: item.name,
    item_category: item.category || "Motorcycle Gear",
    price: item.price,
    quantity: item.quantity || 1,
    item_brand: item.brand || "Store4Riders",
    item_variant: item.variant,
  };

  pushToDataLayer({
    event: "view_item",
    ecommerce: {
      currency: "INR",
      value: item.price,
      items: [formattedItem],
    },
  });

  trackMetaPixel(
    "ViewContent",
    {
      content_name: item.name,
      content_ids: item.id ? [item.id] : [],
      content_type: item.contentType || "product",
      value: item.price,
      currency: "INR",
    },
    { eventID: eventId || generateMetaEventId("vc") }
  );
}

/**
 * Track Add to Cart.
 */
export function trackAddToCart(item: AnalyticsItem, eventId?: string): void {
  const qty = item.quantity || 1;
  const totalValue = item.price * qty;

  const formattedItem = {
    item_id: item.id,
    item_name: item.name,
    item_category: item.category || "Motorcycle Gear",
    price: item.price,
    quantity: qty,
    item_brand: item.brand || "Store4Riders",
    item_variant: item.variant,
  };

  pushToDataLayer({
    event: "add_to_cart",
    ecommerce: {
      currency: "INR",
      value: totalValue,
      items: [formattedItem],
    },
  });

  trackMetaPixel(
    "AddToCart",
    {
      content_name: item.name,
      content_ids: item.id ? [item.id] : [],
      content_type: item.contentType || "product",
      contents: item.id
        ? [
            {
              id: item.id,
              quantity: qty,
              item_price: item.price,
            },
          ]
        : [],
      value: totalValue,
      currency: "INR",
    },
    { eventID: eventId || generateMetaEventId("atc") }
  );
}

/**
 * Track Remove from Cart.
 */
export function trackRemoveFromCart(item: AnalyticsItem): void {
  const qty = item.quantity || 1;
  const formattedItem = {
    item_id: item.id,
    item_name: item.name,
    item_category: item.category || "Motorcycle Gear",
    price: item.price,
    quantity: qty,
  };

  pushToDataLayer({
    event: "remove_from_cart",
    ecommerce: {
      currency: "INR",
      value: item.price * qty,
      items: [formattedItem],
    },
  });
}

/**
 * Track Checkout Initiation.
 */
export function trackBeginCheckout(items: AnalyticsItem[], totalValue: number, eventId?: string): void {
  const formattedItems = items.map((i) => ({
    item_id: i.id,
    item_name: i.name,
    item_category: i.category || "Motorcycle Gear",
    price: i.price,
    quantity: i.quantity || 1,
    item_brand: i.brand || "Store4Riders",
  }));

  pushToDataLayer({
    event: "begin_checkout",
    ecommerce: {
      currency: "INR",
      value: totalValue,
      items: formattedItems,
    },
  });

  const validItems = items.filter((i) => Boolean(i.id));
  trackMetaPixel(
    "InitiateCheckout",
    {
      content_ids: validItems.map((i) => i.id),
      content_type: "product",
      contents: validItems.map((i) => ({
        id: i.id,
        quantity: i.quantity || 1,
        item_price: i.price,
      })),
      num_items: items.reduce((acc, curr) => acc + (curr.quantity || 1), 0),
      value: totalValue,
      currency: "INR",
    },
    { eventID: eventId || generateMetaEventId("ic") }
  );
}

/**
 * Track Successful Purchase.
 * Supports Meta CAPI deduplication via eventId.
 */
export function trackPurchase(order: AnalyticsOrder, eventId?: string): void {
  const formattedItems = order.items.map((i) => ({
    item_id: i.id,
    item_name: i.name,
    item_category: i.category || "Motorcycle Gear",
    price: i.price,
    quantity: i.quantity || 1,
    item_brand: i.brand || "Store4Riders",
  }));

  pushToDataLayer({
    event: "purchase",
    ecommerce: {
      transaction_id: order.orderId,
      value: order.total,
      tax: order.tax || 0,
      shipping: order.shipping || 0,
      currency: "INR",
      coupon: order.coupon,
      items: formattedItems,
    },
  });

  const validItems = order.items.filter((i) => Boolean(i.id));
  trackMetaPixel(
    "Purchase",
    {
      content_ids: validItems.map((i) => i.id),
      content_type: "product",
      contents: validItems.map((i) => ({
        id: i.id,
        quantity: i.quantity || 1,
        item_price: i.price,
      })),
      value: order.total,
      currency: "INR",
      num_items: order.items.reduce((acc, curr) => acc + (curr.quantity || 1), 0),
    },
    { eventID: eventId || order.orderId || generateMetaEventId("pur") }
  );
}

/**
 * Track Category / Collection Listing View.
 * Emits GA4 `view_item_list` and Meta custom event `ViewCategory` with deduplication `eventID`.
 */
export function trackViewCategory(
  categoryName: string,
  options?: {
    categoryId?: string;
    items?: AnalyticsItem[];
    eventId?: string;
  }
): void {
  const cleanName = String(categoryName || "").trim();
  if (!cleanName) return;

  const listItems = Array.isArray(options?.items) ? options.items.filter((i) => Boolean(i?.id)) : [];
  const formattedItems = listItems.map((i, idx) => ({
    item_id: i.id,
    item_name: i.name,
    item_category: i.category || cleanName,
    price: i.price,
    quantity: i.quantity || 1,
    item_brand: i.brand || "Store4Riders",
    index: idx,
  }));

  pushToDataLayer({
    event: "view_item_list",
    ecommerce: {
      item_list_id: options?.categoryId || cleanName,
      item_list_name: cleanName,
      items: formattedItems,
    },
  });

  if (typeof window === "undefined" || typeof window.fbq !== "function") return;
  const contentIds = listItems.map((i) => i.id).slice(0, 20);
  window.fbq(
    "trackCustom",
    "ViewCategory",
    {
      content_name: cleanName,
      content_category: cleanName,
      ...(contentIds.length > 0 ? { content_ids: contentIds, content_type: "product" } : {}),
    },
    { eventID: options?.eventId || generateMetaEventId("vcat") }
  );
}

/**
 * Track Site Search.
 */
export function trackSearch(searchTerm: string, eventId?: string): void {
  if (!searchTerm.trim()) return;

  pushToDataLayer({
    event: "search",
    search_term: searchTerm.trim(),
  });

  trackMetaPixel(
    "Search",
    {
      search_string: searchTerm.trim(),
    },
    { eventID: eventId || generateMetaEventId("srch") }
  );
}
