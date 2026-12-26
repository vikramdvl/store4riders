/**
 * @file edgistify.client.ts
 * @description Server-only HTTP client for Edgistify B2C Fulfillment APIs.
 *
 * Security & Reliability Guarantees:
 * - Reads all credentials and URLs strictly from server env vars (zero hardcoding).
 * - Blocks accidental calls to production URL unless EDGISTIFY_ALLOW_PRODUCTION=true.
 * - Caches bearer token in Redis with in-flight login deduplication across concurrent calls.
 * - On HTTP 401, evicts cached token, logs in once fresh, and retries the request once.
 * - Always checks `json.success === true` (Edgistify returns HTTP 200 with success:false on many errors).
 * - Never logs passwords, tokens, or Authorization headers.
 */
import { ENV } from "../config/env";
import { getCache, setCache, deleteCache } from "../cache/redis";
import { AppError } from "../errors/AppError";
import { logger } from "../utils/logger";

const TOKEN_CACHE_KEY = "edgistify:auth_token";
const TOKEN_CACHE_TTL_SECONDS = 23 * 60 * 60; // 23 hours; 401 handler refreshes immediately if shorter
const DEFAULT_TIMEOUT_MS = 15_000;
const PRODUCTION_HOST = "app.edgistify.com";

export type EdgResult = {
  ok: boolean;
  message: string;
  status: number;
  retryable: boolean;
  data?: unknown;
  code?: "NETWORK_ERROR" | "TIMEOUT" | "AUTH_FAILED" | "BUSINESS_ERROR" | "VALIDATION_ERROR" | "CONFIG_ERROR" | "SERVER_ERROR";
};

export interface EdgistifyConfig {
  baseUrl: string;
  username: string;
  password: string;
  marketplaceName: string;
  slaHours: number;
  priceIncludesGst: boolean;
  allowProduction: boolean;
}

export interface EdgistifyCreateOrderPayload {
  orderId: string;
  nonIntegratedMarketplace: string;
  marketplaceOrder: boolean;
  paymentMode: string;
  paymentStatus: string;
  slaInHr: number;
  orderClassification: "B2C";
  customerName: string;
  customerMobile: string;
  customerEmail?: string;
  orderDate: string;
  shippingCountry: string;
  shippingAddressLine1: string;
  shippingAddressLine2?: string;
  shippingAddressCity: string;
  shippingAddressState: string;
  shippingAddressZipCode: string;
  billingCountry: string;
  billingAddressLine1: string;
  billingAddressLine2?: string;
  billingAddressCity: string;
  billingAddressState: string;
  billingAddressZipCode: string;
  orderSkus: Array<{
    productSku: string;
    quantity: number;
    taxRate: number;
    basePrice: number;
    mrp: number;
    discount: number;
  }>;
  shippingAmount: number;
  otherCharges: number;
  additionalDiscount: number;
  CODAmount: number;
}

export interface EdgistifyCancelOrderPayload {
  orderId: string;
  cancelledSkus: Array<{
    productSku: string;
    cancelledQuantity: number;
    cancelledReason: string;
  }>;
}

export interface EdgistifyReturnOrderPayload {
  orderId: string;
  returnSkus: Array<{
    productSku: string;
    quantity: number;
    returnReason: string;
  }>;
}

let memoryTokenFallback: string | null = null;
let inFlightLoginPromise: Promise<string> | null = null;

function readEnv(key: string): string {
  const raw = process.env[key] ?? (ENV as Record<string, string | undefined>)[key];
  return typeof raw === "string" ? raw.trim() : "";
}

export function isEdgistifyEnabled(): boolean {
  return readEnv("EDGISTIFY_ENABLED").toLowerCase() === "true";
}

export function isEdgistifyAutoSyncEnabled(): boolean {
  if (!isEdgistifyEnabled()) return false;
  const flag = readEnv("EDGISTIFY_AUTO_SYNC").toLowerCase();
  // Default to automatic routing when enabled, unless explicitly set to "false"
  return flag !== "false";
}

export function assertEdgistifyBaseUrlAllowed(baseUrl: string, allowProduction: boolean): string {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (!normalized) {
    throw new AppError("EDGISTIFY_BASE_URL is not configured", 500);
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new AppError("EDGISTIFY_BASE_URL is not a valid URL", 500);
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new AppError("EDGISTIFY_BASE_URL must use http or https", 500);
  }

  if (parsed.hostname.toLowerCase() === PRODUCTION_HOST && !allowProduction) {
    throw new AppError(
      "Blocked Edgistify production URL while EDGISTIFY_ALLOW_PRODUCTION is not true",
      403
    );
  }

  return normalized;
}

export function getEdgistifyConfig(): EdgistifyConfig {
  const rawBaseUrl = readEnv("EDGISTIFY_BASE_URL");
  const username = readEnv("EDGISTIFY_USERNAME");
  const password = readEnv("EDGISTIFY_PASSWORD");
  const allowProduction = readEnv("EDGISTIFY_ALLOW_PRODUCTION").toLowerCase() === "true";

  if (!rawBaseUrl || !username || !password) {
    throw new AppError(
      "Edgistify credentials are missing. Configure EDGISTIFY_BASE_URL, EDGISTIFY_USERNAME, and EDGISTIFY_PASSWORD.",
      500
    );
  }

  const baseUrl = assertEdgistifyBaseUrlAllowed(rawBaseUrl, allowProduction);
  const marketplaceName = readEnv("EDGISTIFY_MARKETPLACE_NAME");
  if (!marketplaceName) {
    throw new AppError("EDGISTIFY_MARKETPLACE_NAME is not configured", 500);
  }

  const rawSla = readEnv("EDGISTIFY_SLA_HOURS");
  const parsedSla = rawSla ? Number(rawSla) : 48;
  if (!Number.isFinite(parsedSla) || parsedSla <= 0 || parsedSla > 720) {
    throw new AppError("EDGISTIFY_SLA_HOURS must be a positive number between 1 and 720", 500);
  }

  // Client confirmed full GST-inclusive selling price is sent unless explicitly overridden to "false"
  const priceIncludesGst = readEnv("EDGISTIFY_PRICE_INCLUDES_GST").toLowerCase() !== "false";

  return {
    baseUrl,
    username,
    password,
    marketplaceName,
    slaHours: parsedSla,
    priceIncludesGst,
    allowProduction,
  };
}

function classifyHttpError(status: number, message: string): Pick<EdgResult, "retryable" | "code"> {
  if (status === 408) return { retryable: true, code: "TIMEOUT" };
  if (status === 429) return { retryable: true, code: "SERVER_ERROR" };
  if (status >= 500 && status <= 599) return { retryable: true, code: "SERVER_ERROR" };
  if (status === 401 || status === 403) return { retryable: false, code: "AUTH_FAILED" };
  if (status === 400 || status === 422) return { retryable: false, code: "VALIDATION_ERROR" };
  if (status === 200 && message) return { retryable: false, code: "BUSINESS_ERROR" };
  return { retryable: false, code: "BUSINESS_ERROR" };
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = String((err as { name?: string }).name || "");
  return name === "AbortError" || name === "TimeoutError";
}

function sanitizeErrorMessage(raw: unknown): string {
  const msg = typeof raw === "string" ? raw : raw instanceof Error ? raw.message : String(raw || "");
  return msg.replace(/Bearer\s+[A-Za-z0-9\-._~+/=]+/gi, "Bearer [REDACTED]").trim().slice(0, 500);
}

async function readCachedToken(): Promise<string | null> {
  try {
    const fromRedis = await getCache<string>(TOKEN_CACHE_KEY);
    if (typeof fromRedis === "string" && fromRedis.trim()) {
      memoryTokenFallback = fromRedis.trim();
      return memoryTokenFallback;
    }
  } catch {
    // Fall back to in-process cache if Redis read fails transiently
  }
  return memoryTokenFallback;
}

async function saveCachedToken(token: string): Promise<void> {
  memoryTokenFallback = token;
  try {
    await setCache(TOKEN_CACHE_KEY, token, TOKEN_CACHE_TTL_SECONDS);
  } catch {
    // Non-fatal if Redis is unavailable; memoryTokenFallback covers current process
  }
}

export async function clearEdgistifyTokenCache(): Promise<void> {
  memoryTokenFallback = null;
  try {
    await deleteCache(TOKEN_CACHE_KEY);
  } catch {
    // Non-fatal
  }
}

/** Test helper to reset in-flight login state cleanly between isolated unit tests */
export function __resetEdgistifyClientStateForTests(): void {
  memoryTokenFallback = null;
  inFlightLoginPromise = null;
}

async function rawPost(
  baseUrl: string,
  path: string,
  body: unknown,
  token?: string,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<{ status: number; json: any; text: string }> {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${baseUrl}${cleanPath}`;
  const signal =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(timeoutMs)
      : undefined;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    cache: "no-store",
    ...(signal ? { signal } : {}),
  });

  const text = await response.text();
  let json: any = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { status: response.status, json, text };
}

async function performLogin(config: EdgistifyConfig, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string> {
  if (inFlightLoginPromise) {
    return inFlightLoginPromise;
  }

  inFlightLoginPromise = (async () => {
    try {
      const { status, json, text } = await rawPost(
        config.baseUrl,
        "/users/login",
        {
          username: config.username,
          password: config.password,
        },
        undefined,
        timeoutMs
      );

      const token = typeof json?.data?.token === "string" ? json.data.token.trim() : "";
      if (json?.success !== true || !token) {
        const safeMsg = sanitizeErrorMessage(json?.message || text || `HTTP ${status}`);
        logger.warn("[EdgistifyClient] Login failed", { status, message: safeMsg });
        const loginErr = new AppError(`Edgistify login failed (${status}): ${safeMsg}`, status === 401 ? 401 : 502);
        (loginErr as any).edgRetryable = status === 408 || status === 429 || status >= 500;
        throw loginErr;
      }

      await saveCachedToken(token);
      logger.info("[EdgistifyClient] Authenticated successfully", {
        companyId: json?.data?.company_id,
      });
      return token;
    } finally {
      inFlightLoginPromise = null;
    }
  })();

  return inFlightLoginPromise;
}

export class EdgistifyClient {
  static async post(
    path: string,
    body: unknown,
    options?: { timeoutMs?: number; config?: EdgistifyConfig }
  ): Promise<EdgResult> {
    let config: EdgistifyConfig;
    try {
      config = options?.config || getEdgistifyConfig();
    } catch (err: any) {
      return {
        ok: false,
        status: err?.statusCode || 500,
        message: sanitizeErrorMessage(err?.message || "Invalid Edgistify configuration"),
        retryable: false,
        code: "CONFIG_ERROR",
      };
    }

    const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let token: string;

    try {
      token = (await readCachedToken()) || (await performLogin(config, timeoutMs));
    } catch (err: any) {
      const timedOut = isTimeoutError(err);
      const retryable = timedOut || Boolean(err?.edgRetryable) || !(err instanceof AppError);
      return {
        ok: false,
        status: timedOut ? 408 : err?.statusCode || 0,
        message: sanitizeErrorMessage(
          timedOut ? "Edgistify login timed out" : err?.message || "Edgistify login error"
        ),
        retryable,
        code: timedOut ? "TIMEOUT" : err?.statusCode === 401 ? "AUTH_FAILED" : "NETWORK_ERROR",
      };
    }

    let res: { status: number; json: any; text: string };
    try {
      res = await rawPost(config.baseUrl, path, body, token, timeoutMs);

      if (res.status === 401) {
        logger.info("[EdgistifyClient] Token expired (401); refreshing token and retrying once", {
          path,
        });
        await clearEdgistifyTokenCache();
        const freshToken = await performLogin(config, timeoutMs);
        res = await rawPost(config.baseUrl, path, body, freshToken, timeoutMs);
      }
    } catch (err: any) {
      const timedOut = isTimeoutError(err);
      const safeMsg = sanitizeErrorMessage(
        timedOut ? `Edgistify request timed out after ${timeoutMs}ms` : err?.message || "Network error"
      );
      logger.warn("[EdgistifyClient] Request failed", {
        path,
        timedOut,
        message: safeMsg,
      });
      return {
        ok: false,
        status: timedOut ? 408 : 0,
        message: safeMsg,
        retryable: true,
        code: timedOut ? "TIMEOUT" : "NETWORK_ERROR",
      };
    }

    const message = sanitizeErrorMessage(
      res.json?.message ?? (res.text || `HTTP ${res.status}`)
    );
    const ok = res.json?.success === true;

    if (!ok) {
      const classification = classifyHttpError(res.status, message);
      logger.warn("[EdgistifyClient] Non-success response", {
        path,
        status: res.status,
        retryable: classification.retryable,
        message,
      });
      return {
        ok: false,
        status: res.status,
        message: message || "Edgistify rejected the request",
        retryable: classification.retryable,
        code: classification.code,
        data: res.json?.data,
      };
    }

    return {
      ok: true,
      status: res.status,
      message: message || "Success",
      retryable: false,
      data: res.json?.data,
    };
  }

  static async createOrder(
    payload: EdgistifyCreateOrderPayload,
    options?: { timeoutMs?: number; config?: EdgistifyConfig }
  ): Promise<EdgResult> {
    return this.post("/clients/orders/create", payload, options);
  }

  /**
   * Note: Edgistify's cancel webhook lives under the `/w/` prefix.
   */
  static async cancelOrder(
    payload: EdgistifyCancelOrderPayload,
    options?: { timeoutMs?: number; config?: EdgistifyConfig }
  ): Promise<EdgResult> {
    return this.post("/w/clients/orders/cancelOrder", payload, options);
  }

  /**
   * Note: Edgistify's return webhook does NOT use the `/w/` prefix.
   */
  static async returnOrder(
    payload: EdgistifyReturnOrderPayload,
    options?: { timeoutMs?: number; config?: EdgistifyConfig }
  ): Promise<EdgResult> {
    return this.post("/clients/orders/returnOrder", payload, options);
  }
}
