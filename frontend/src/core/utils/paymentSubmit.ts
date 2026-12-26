import { toast } from "sonner";

export const PENDING_ORDER_STORAGE_KEY = "s4r_pending_payment_order";
export const PENDING_ORDER_TTL_MS = 2 * 60 * 60 * 1000;
export const CHECKOUT_IDEMPOTENCY_STORAGE_KEY = "s4r_checkout_idempotency";
export const CHECKOUT_IDEMPOTENCY_TTL_MS = 15 * 60 * 1000;
export const PAYMENT_WINDOW_NAME = "s4r_payment_gateway";
export const PAYMENT_SYNC_CHANNEL = "s4r_payment_sync";
export const PAYMENT_SYNC_STORAGE_KEY = "s4r_payment_window_event";

export type PaymentWindowResultStatus =
  | "success"
  | "verifying"
  | "pending"
  | "failed"
  | "cancelled";

export interface PaymentWindowMessage {
  type: "S4R_PAYMENT_RESULT";
  status: PaymentWindowResultStatus;
  orderId?: string;
  guestToken?: string;
  isExchangeFee?: boolean;
  timestamp: number;
}

export interface ActiveGatewaySession {
  orderNumber?: string;
  gatewayOrderId?: string;
  paymentMethod: string;
  mode: "window" | "redirect";
  windowRef: Window | null;
  launchedAt: number;
}

let activeGatewaySession: ActiveGatewaySession | null = null;

export function setActiveGatewaySession(session: ActiveGatewaySession | null): void {
  activeGatewaySession = session;
}

export function getActiveGatewaySession(): ActiveGatewaySession | null {
  return activeGatewaySession;
}

/**
 * Generates or reuses a deterministic idempotency key for a checkout attempt so slow-network
 * timeouts/retries never create duplicate pending orders for the same cart & options.
 */
export function getOrCreateCheckoutIdempotencyKey(fingerprint: string): string {
  const randomSuffix = `${Date.now()}-${Math.random().toString(36).substring(2, 10)}`;
  if (typeof window === "undefined") return randomSuffix;
  try {
    const raw = window.sessionStorage.getItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        fingerprint?: string;
        key?: string;
        createdAt?: number;
      } | null;
      if (
        parsed &&
        parsed.fingerprint === fingerprint &&
        typeof parsed.key === "string" &&
        parsed.key.length > 0 &&
        typeof parsed.createdAt === "number" &&
        Date.now() - parsed.createdAt < CHECKOUT_IDEMPOTENCY_TTL_MS
      ) {
        return parsed.key;
      }
    }
    const newKey = `s4r-${Date.now()}-${Math.random().toString(36).substring(2, 10)}`;
    window.sessionStorage.setItem(
      CHECKOUT_IDEMPOTENCY_STORAGE_KEY,
      JSON.stringify({ fingerprint, key: newKey, createdAt: Date.now() })
    );
    return newKey;
  } catch {
    return randomSuffix;
  }
}

export function clearCheckoutIdempotencyKey(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup errors
  }
}

/**
 * Returns true when running inside the dedicated Store4Riders managed gateway popup window.
 */
export function isManagedGatewayWindow(): boolean {
  if (typeof window === "undefined") return false;
  return window.name === PAYMENT_WINDOW_NAME;
}

/**
 * Detects mobile devices, tablets (including iPadOS desktop-mode Safari), and in-app WebViews
 * where same-tab redirect provides smoother UPI app switching and avoids popup blockers.
 */
export function isLikelyMobileOrWebView(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/Mobi|Android|iPhone|iPad|iPod|Tablet|Silk|FBAN|FBAV|Instagram|WhatsApp|Line|; wv\)/i.test(ua)) {
    return true;
  }
  const maxTouchPoints = Number((navigator as any).maxTouchPoints || 0);
  if (maxTouchPoints > 1 && /Macintosh/i.test(ua)) {
    return true;
  }
  if (typeof window !== "undefined" && maxTouchPoints > 0 && window.innerWidth <= 1024) {
    return true;
  }
  return false;
}

/**
 * Broadcasts a gateway callback outcome from a popup/redirect tab back to the waiting checkout tab
 * using BroadcastChannel, same-origin postMessage, and localStorage storage events.
 */
export function publishPaymentWindowResult(
  payload: Omit<PaymentWindowMessage, "type" | "timestamp">
): void {
  if (typeof window === "undefined") return;
  const message: PaymentWindowMessage = {
    type: "S4R_PAYMENT_RESULT",
    status: payload.status,
    orderId: payload.orderId,
    guestToken: payload.guestToken,
    isExchangeFee: payload.isExchangeFee,
    timestamp: Date.now(),
  };

  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(PAYMENT_SYNC_CHANNEL);
      channel.postMessage(message);
      channel.close();
    }
  } catch {
    // Ignore BroadcastChannel errors
  }

  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(message, window.location.origin);
    }
  } catch {
    // Ignore cross-origin opener errors
  }

  try {
    window.localStorage.setItem(PAYMENT_SYNC_STORAGE_KEY, JSON.stringify(message));
    window.localStorage.removeItem(PAYMENT_SYNC_STORAGE_KEY);
  } catch {
    // Ignore localStorage quota/private errors
  }
}

/**
 * Subscribes to gateway completion events sent from the managed popup window or another tab.
 */
export function subscribePaymentWindowResult(
  onMessage: (message: PaymentWindowMessage) => void
): () => void {
  if (typeof window === "undefined") return () => {};

  let lastTimestamp = 0;
  const emitIfFresh = (candidate: unknown) => {
    if (!candidate || typeof candidate !== "object") return;
    const msg = candidate as Partial<PaymentWindowMessage>;
    if (msg.type !== "S4R_PAYMENT_RESULT" || !msg.status) return;
    const ts = typeof msg.timestamp === "number" ? msg.timestamp : Date.now();
    if (ts <= lastTimestamp) return;
    lastTimestamp = ts;
    onMessage({
      type: "S4R_PAYMENT_RESULT",
      status: msg.status,
      orderId: msg.orderId,
      guestToken: msg.guestToken,
      isExchangeFee: msg.isExchangeFee,
      timestamp: ts,
    });
  };

  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(PAYMENT_SYNC_CHANNEL);
      channel.onmessage = (event) => emitIfFresh(event?.data);
    }
  } catch {
    channel = null;
  }

  const handleWindowMessage = (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    emitIfFresh(event.data);
  };

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== PAYMENT_SYNC_STORAGE_KEY || !event.newValue) return;
    try {
      emitIfFresh(JSON.parse(event.newValue));
    } catch {
      // Ignore malformed storage payload
    }
  };

  window.addEventListener("message", handleWindowMessage);
  window.addEventListener("storage", handleStorage);

  return () => {
    window.removeEventListener("message", handleWindowMessage);
    window.removeEventListener("storage", handleStorage);
    try {
      channel?.close();
    } catch {
      // Ignore close errors
    }
  };
}

export interface PendingPaymentOrder {
  orderNumber?: string;
  gatewayOrderId?: string;
  guestOrderToken?: string;
  paymentMethod?: string;
  createdAt: number;
}

/**
 * Persists a newly initiated gateway order before leaving or backgrounding checkout so
 * browser crashes, tab kills, or device switch-off before redirect-back can recover & verify status.
 */
export function savePendingPaymentOrder(
  entry: Omit<PendingPaymentOrder, "createdAt">
): void {
  if (typeof window === "undefined") return;
  if (!entry.orderNumber && !entry.gatewayOrderId) return;
  try {
    const payload: PendingPaymentOrder = {
      orderNumber: entry.orderNumber ? String(entry.orderNumber).trim() : undefined,
      gatewayOrderId: entry.gatewayOrderId ? String(entry.gatewayOrderId).trim() : undefined,
      guestOrderToken: entry.guestOrderToken ? String(entry.guestOrderToken).trim() : undefined,
      paymentMethod: entry.paymentMethod ? String(entry.paymentMethod).trim().toLowerCase() : undefined,
      createdAt: Date.now(),
    };
    window.localStorage.setItem(PENDING_ORDER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-browsing errors cleanly
  }
}

/**
 * Loads a persisted pending payment order reference if it is still within the recovery TTL window.
 */
export function loadPendingPaymentOrder(
  maxAgeMs: number = PENDING_ORDER_TTL_MS
): PendingPaymentOrder | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PENDING_ORDER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingPaymentOrder> | null;
    if (!parsed || typeof parsed !== "object") {
      window.localStorage.removeItem(PENDING_ORDER_STORAGE_KEY);
      return null;
    }
    const createdAt = Number(parsed.createdAt);
    const hasRef = Boolean(parsed.orderNumber || parsed.gatewayOrderId);
    if (!hasRef || !Number.isFinite(createdAt) || Date.now() - createdAt > maxAgeMs) {
      window.localStorage.removeItem(PENDING_ORDER_STORAGE_KEY);
      return null;
    }
    return {
      orderNumber: typeof parsed.orderNumber === "string" ? parsed.orderNumber : undefined,
      gatewayOrderId: typeof parsed.gatewayOrderId === "string" ? parsed.gatewayOrderId : undefined,
      guestOrderToken: typeof parsed.guestOrderToken === "string" ? parsed.guestOrderToken : undefined,
      paymentMethod: typeof parsed.paymentMethod === "string" ? parsed.paymentMethod : undefined,
      createdAt,
    };
  } catch {
    return null;
  }
}

/**
 * Clears the persisted crash-recovery pending payment order record.
 */
export function clearPendingPaymentOrder(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PENDING_ORDER_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup errors
  }
}

export const GUEST_CHECKOUT_DRAFT_KEY = "s4r_guest_checkout_draft";

export interface GuestCheckoutDraft {
  address: string;
  city: string;
  state: string;
  pinCode: string;
  country: string;
  isB2b?: boolean;
  businessName?: string;
  customerGstin?: string;
}

/**
 * Persists guest shipping address & B2B fields in sessionStorage across external gateway redirects
 * so a declined or cancelled payment lets the guest retry immediately on Step 2 without re-entering their address.
 */
export function saveGuestCheckoutDraft(draft: GuestCheckoutDraft): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(GUEST_CHECKOUT_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota or private-browsing errors cleanly
  }
}

export function loadGuestCheckoutDraft(): GuestCheckoutDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(GUEST_CHECKOUT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GuestCheckoutDraft> | null;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      address: typeof parsed.address === "string" ? parsed.address : "",
      city: typeof parsed.city === "string" ? parsed.city : "",
      state: typeof parsed.state === "string" ? parsed.state : "",
      pinCode: typeof parsed.pinCode === "string" ? parsed.pinCode : "",
      country: typeof parsed.country === "string" && parsed.country ? parsed.country : "IN",
      isB2b: Boolean(parsed.isB2b),
      businessName: typeof parsed.businessName === "string" ? parsed.businessName : "",
      customerGstin: typeof parsed.customerGstin === "string" ? parsed.customerGstin : "",
    };
  } catch {
    return null;
  }
}

export function clearGuestCheckoutDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(GUEST_CHECKOUT_DRAFT_KEY);
  } catch {
    // Ignore storage cleanup errors
  }
}

/**
 * Progressive backoff delays (ms) after the initial immediate S2S verification check.
 * Covers a ~30s bank/UPI settlement window across PayU, CCAvenue, and Snapmint without flooding the API.
 */
export const PAYMENT_VERIFY_RETRY_DELAYS_MS = [1500, 2500, 3500, 5000, 7000, 10000] as const;

/**
 * Fast progressive backoff delays (ms) when verifying an order that landed on a failure redirect.
 */
export const FAILED_SILENT_RETRY_DELAYS_MS = [1500, 3000] as const;

/**
 * Returns user-friendly display name for a resolved payment method or gateway fallback.
 */
export function formatGatewayDisplayName(method?: string): string {
  switch ((method || "").trim().toLowerCase()) {
    case "payu":
    case "cod":
      return "PayU";
    case "ccavenue":
      return "CCAvenue";
    case "snapmint":
      return "Snapmint";
    case "upi":
    case "gpay":
      return "UPI";
    default:
      return "the payment gateway";
  }
}

/**
 * Returns user-facing uppercase status label while browser navigates to an external gateway.
 */
export function getGatewayRedirectLabel(method: string): string {
  switch ((method || "").toLowerCase()) {
    case "payu":
    case "cod":
      return "REDIRECTING TO PAYU...";
    case "ccavenue":
      return "REDIRECTING TO CCAVENUE...";
    case "snapmint":
      return "REDIRECTING TO SNAPMINT...";
    default:
      return "REDIRECTING TO PAYMENT...";
  }
}

export interface GatewayLaunchResult {
  launched: boolean;
  mode: "window" | "redirect";
  windowRef: Window | null;
}

/**
 * Opens a managed gateway popup window when allowed (desktop browsers) so the checkout page remains
 * alive as a Control Tower polling S2S status even if the gateway relay page hangs (e.g. PayU newResponse).
 * Automatically falls back to same-tab redirect when popups are blocked or on mobile/WebViews.
 */
export function launchGatewayPayment(
  method: string,
  gatewayResponse: Record<string, any>,
  options?: { preferManagedWindow?: boolean }
): GatewayLaunchResult {
  const normalized = method.toLowerCase();
  const isSupportedOnline =
    normalized === "payu" ||
    normalized === "cod" ||
    normalized === "ccavenue" ||
    normalized === "snapmint";

  if (!isSupportedOnline || typeof window === "undefined") {
    return { launched: false, mode: "redirect", windowRef: null };
  }

  let targetWindow: Window | null = null;
  const shouldAttemptPopup = Boolean(options?.preferManagedWindow);

  if (shouldAttemptPopup && typeof window.open === "function") {
    try {
      const width = 560;
      const height = 740;
      const left = Math.max(0, Math.round((window.screen?.width || 1200) / 2 - width / 2));
      const top = Math.max(0, Math.round((window.screen?.height || 800) / 2 - height / 2));
      targetWindow = window.open(
        "",
        PAYMENT_WINDOW_NAME,
        `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
      );
      if (targetWindow && targetWindow.closed) {
        targetWindow = null;
      }
      if (targetWindow) {
        try {
          targetWindow.document.open();
          targetWindow.document.write(
            `<!doctype html><html><head><title>Redirecting to Payment Gateway...</title></head><body style="font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a;"><div style="text-align:center;padding:24px;"><p style="font-weight:700;font-size:15px;margin:0 0 6px;">Connecting securely to ${formatGatewayDisplayName(normalized)}...</p><p style="font-size:13px;color:#475569;margin:0;">Please wait, do not close this window.</p></div></body></html>`
          );
          targetWindow.document.close();
        } catch {
          // Ignore document write errors if browser restricts about:blank access
        }
      }
    } catch {
      targetWindow = null;
    }
  }

  const mode: "window" | "redirect" = targetWindow ? "window" : "redirect";

  const submitHiddenForm = (action: string, fields: Array<[string, string]>) => {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = action;
    if (targetWindow) {
      form.target = PAYMENT_WINDOW_NAME;
    }
    fields.forEach(([key, value]) => {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = key;
      input.value = value;
      form.appendChild(input);
    });
    document.body.appendChild(form);
    form.submit();
    setTimeout(() => {
      try {
        form.remove();
      } catch {
        // Ignore cleanup errors
      }
    }, 100);
  };

  if (normalized === "payu" || normalized === "cod") {
    toast.success("Redirecting to PayU Payment Gateway...");

    if (gatewayResponse.redirectUrl) {
      if (targetWindow) {
        targetWindow.location.href = gatewayResponse.redirectUrl;
      } else {
        window.location.href = gatewayResponse.redirectUrl;
      }
      return { launched: true, mode, windowRef: targetWindow };
    }

    const isPayuLive = process.env.NEXT_PUBLIC_PAYU_MODE === "live";
    const payuAction =
      gatewayResponse.actionUrl ||
      (isPayuLive ? "https://secure.payu.in/_payment" : "https://test.payu.in/_payment");

    const fields: Array<[string, string]> = [];
    Object.entries(gatewayResponse).forEach(([key, value]) => {
      if (value !== undefined && value !== null && key !== "redirectUrl" && key !== "actionUrl") {
        fields.push([key, String(value)]);
      }
    });
    submitHiddenForm(payuAction, fields);
    return { launched: true, mode, windowRef: targetWindow };
  }

  if (normalized === "ccavenue") {
    toast.success("Redirecting to CCAvenue...");

    const isLive = process.env.NEXT_PUBLIC_CCAVENUE_MODE === "live";
    const ccavAction =
      gatewayResponse.actionUrl ||
      (isLive
        ? "https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction"
        : "https://test.ccavenue.com/transaction/transaction.do?command=initiateTransaction");

    submitHiddenForm(ccavAction, [
      ["encRequest", String(gatewayResponse.encRequest || "")],
      ["access_code", String(gatewayResponse.access_code || "")],
    ]);
    return { launched: true, mode, windowRef: targetWindow };
  }

  if (normalized === "snapmint") {
    toast.success("Redirecting to Snapmint...");

    if (gatewayResponse.redirectUrl) {
      if (targetWindow) {
        targetWindow.location.href = gatewayResponse.redirectUrl;
      } else {
        window.location.href = gatewayResponse.redirectUrl;
      }
      return { launched: true, mode, windowRef: targetWindow };
    }

    const snapmintAction = gatewayResponse.actionUrl || "https://checkout.snapmint.com/pay";
    const fields: Array<[string, string]> = [];
    Object.entries(gatewayResponse).forEach(([key, value]) => {
      if (value !== undefined && value !== null && key !== "actionUrl" && key !== "redirectUrl") {
        fields.push([key, typeof value === "object" ? JSON.stringify(value) : String(value)]);
      }
    });
    submitHiddenForm(snapmintAction, fields);
    return { launched: true, mode, windowRef: targetWindow };
  }

  return { launched: false, mode: "redirect", windowRef: null };
}

/**
 * Redirects or submits the auto-generated hidden POST form for PayU, CCAvenue, or Snapmint.
 * Shared across regular checkout and exchange shipping fee online payments.
 */
export function submitGatewayPaymentForm(
  method: string,
  gatewayResponse: Record<string, any>,
  options?: { preferManagedWindow?: boolean }
): boolean {
  return launchGatewayPayment(method, gatewayResponse, options).launched;
}

export interface ConfirmedOrderItem {
  id: string;
  sku?: string;
  name: string;
  price: number;
  quantity: number;
  image?: string;
  selectedColor?: string;
  selectedSize?: string;
}

export interface ConfirmedOrderAddress {
  name: string;
  street: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  country?: string;
}

export interface ConfirmedOrderPricing {
  subtotal: number;
  shippingCost: number;
  discount: number;
  codHandlingFee?: number;
  tax?: number;
  isGstExclusive?: boolean;
  taxRateLabel?: string;
  total: number;
}

export interface ConfirmedOrderSnapshot {
  orderNumber: string;
  items: ConfirmedOrderItem[];
  shippingAddress: ConfirmedOrderAddress;
  pricing: ConfirmedOrderPricing;
  paymentMethod: string;
  guestOrderToken?: string;
  createdAt: number;
}

const CONFIRMED_ORDER_SNAPSHOT_KEY = "s4r_confirmed_order_snapshot";

export function saveConfirmedOrderSnapshot(snapshot: ConfirmedOrderSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(CONFIRMED_ORDER_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {}
}

export function loadConfirmedOrderSnapshot(): ConfirmedOrderSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(CONFIRMED_ORDER_SNAPSHOT_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
