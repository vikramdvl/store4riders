import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { ENV } from "../config/env";
import { timingSafeTokenCompare } from "../utils/webhookAuth";

export const CSRF_COOKIE_NAME = "s4r_csrf";
export const CSRF_HEADER_NAME = "x-csrf-token";
const CSRF_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getCsrfSecret(): string {
  const secret = process.env.CSRF_SECRET || ENV.JWT_ACCESS_SECRET;
  if (!secret) {
    throw new Error("CSRF secret configuration is missing");
  }
  return secret;
}

/**
 * Generates an HMAC-SHA256 signed stateless CSRF token: `<nonce>.<issuedAtMs>.<sig>`.
 */
export function generateCsrfToken(): string {
  const nonce = crypto.randomBytes(16).toString("hex");
  const issuedAt = String(Date.now());
  const payload = `${nonce}.${issuedAt}`;
  const sig = crypto
    .createHmac("sha256", getCsrfSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

/**
 * Verifies a signed CSRF token's HMAC signature and 24-hour lifetime.
 */
export function verifyCsrfToken(token?: string | null): boolean {
  const raw = String(token || "").trim();
  if (!raw) return false;

  const parts = raw.split(".");
  if (parts.length !== 3) return false;

  const [nonce, issuedAtStr, sig] = parts;
  if (!nonce || !issuedAtStr || !sig) return false;

  const issuedAt = Number(issuedAtStr);
  if (!Number.isFinite(issuedAt)) return false;

  const ageMs = Date.now() - issuedAt;
  if (ageMs < -60_000 || ageMs > CSRF_TTL_MS) return false;

  const expectedSig = crypto
    .createHmac("sha256", getCsrfSecret())
    .update(`${nonce}.${issuedAtStr}`)
    .digest("hex");

  return timingSafeTokenCompare(sig, expectedSig, true);
}

/**
 * Attaches the `s4r_csrf` cookie with environment-aware SameSite/Secure flags.
 */
export function setCsrfCookie(
  req: NextRequest,
  res: NextResponse,
  token: string
): NextResponse {
  const forwardedProto = req.headers.get("x-forwarded-proto") || "";
  const origin = req.headers.get("origin") || "";
  const host = req.headers.get("host") || "";
  const isHttps =
    forwardedProto.includes("https") ||
    origin.startsWith("https://") ||
    req.url.startsWith("https://");

  const originHost = origin.replace(/^https?:\/\//i, "").split("/")[0].toLowerCase();
  const isCrossSite =
    Boolean(originHost) &&
    Boolean(host) &&
    originHost !== host.toLowerCase() &&
    !(originHost.endsWith("store4riders.com") && host.toLowerCase().endsWith("store4riders.com"));

  res.cookies.set(CSRF_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps && isCrossSite ? "none" : "lax",
    path: "/",
    maxAge: Math.floor(CSRF_TTL_MS / 1000),
  });
  return res;
}

export interface CsrfValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Validates CSRF protection on state-changing browser requests.
 * Exempts webhooks, stateless `Authorization: Bearer` API calls, and non-browser
 * server-to-server calls without cookies or an Origin header.
 */
export function validateCsrfRequest(
  req: NextRequest,
  isWebhookEndpoint: boolean
): CsrfValidationResult {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    return { valid: true };
  }

  if (isWebhookEndpoint) {
    return { valid: true };
  }

  const hasBearerAuth = req.headers.get("authorization")?.startsWith("Bearer ");
  if (hasBearerAuth) {
    return { valid: true };
  }

  const origin = req.headers.get("origin");
  const hasAnyCookie = Boolean(req.headers.get("cookie"));

  // Non-browser / server-to-server requests without cookies or Origin are not CSRF-vulnerable
  if (!origin && !hasAnyCookie) {
    return { valid: true };
  }

  const headerToken = req.headers.get(CSRF_HEADER_NAME);
  if (!headerToken || !verifyCsrfToken(headerToken)) {
    return { valid: false, reason: "Invalid or missing CSRF token" };
  }

  const cookieToken = req.cookies.get(CSRF_COOKIE_NAME)?.value;
  if (cookieToken && !timingSafeTokenCompare(cookieToken, headerToken, true)) {
    return { valid: false, reason: "CSRF token mismatch" };
  }

  return { valid: true };
}
