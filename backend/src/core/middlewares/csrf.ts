import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { ENV } from "../config/env";
import { timingSafeTokenCompare } from "../utils/webhookAuth";
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  CSRF_TTL_SECONDS,
  setCsrfCookie,
} from "../../lib/auth/cookies";

export { CSRF_COOKIE_NAME, CSRF_HEADER_NAME, setCsrfCookie };
const CSRF_TTL_MS = CSRF_TTL_SECONDS * 1000;
const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getCsrfSecret(): string {
  return ENV.CSRF_SECRET;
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
