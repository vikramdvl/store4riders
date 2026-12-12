import { NextRequest, NextResponse } from "next/server";
import type { AuthScope } from "@store4riders/shared-types";

export const CUSTOMER_ACCESS_COOKIE = "accessToken";
export const CUSTOMER_REFRESH_COOKIE = "refreshToken";
export const ADMIN_ACCESS_COOKIE = "adminAccessToken";
export const ADMIN_REFRESH_COOKIE = "adminRefreshToken";
export const CSRF_COOKIE_NAME = "s4r_csrf";
export const CSRF_HEADER_NAME = "x-csrf-token";

export const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
export const CUSTOMER_REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
export const ADMIN_REFRESH_TTL_SECONDS = 24 * 60 * 60; // 24 hours
export const CSRF_TTL_SECONDS = CUSTOMER_REFRESH_TTL_SECONDS; // Aligned with longest session (7 days)

const MULTI_TENANT_PUBLIC_SUFFIXES = [
  ".vercel.app",
  ".netlify.app",
  ".onrender.com",
  ".herokuapp.com",
];

function getRegistrableSite(hostname: string): string {
  const normalized = hostname.toLowerCase();
  if (MULTI_TENANT_PUBLIC_SUFFIXES.some((suffix) => normalized.endsWith(suffix))) {
    return normalized;
  }
  const parts = normalized.split(".");
  return parts.length <= 2 ? normalized : parts.slice(-2).join(".");
}

export function getAuthCookieConfig(scope: AuthScope) {
  return scope === "admin"
    ? {
        scope: "admin" as const,
        accessName: ADMIN_ACCESS_COOKIE,
        refreshName: ADMIN_REFRESH_COOKIE,
        accessMaxAgeSeconds: ACCESS_TTL_SECONDS,
        refreshMaxAgeSeconds: ADMIN_REFRESH_TTL_SECONDS,
      }
    : {
        scope: "customer" as const,
        accessName: CUSTOMER_ACCESS_COOKIE,
        refreshName: CUSTOMER_REFRESH_COOKIE,
        accessMaxAgeSeconds: ACCESS_TTL_SECONDS,
        refreshMaxAgeSeconds: CUSTOMER_REFRESH_TTL_SECONDS,
      };
}

export function isHttpsRequest(req: NextRequest): boolean {
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const origin = req.headers.get("origin") || "";
  return (
    forwardedProto === "https" ||
    req.nextUrl.protocol === "https:" ||
    origin.startsWith("https://")
  );
}

export function isCrossSiteRequest(req: NextRequest): boolean {
  const origin = req.headers.get("origin") || "";
  const reqHostHeader =
    req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host || "";
  const reqHostname = reqHostHeader.split(":")[0]?.toLowerCase() || "";
  if (!origin || !reqHostname) return false;
  try {
    const originHostname = new URL(origin).hostname.toLowerCase();
    return getRegistrableSite(originHostname) !== getRegistrableSite(reqHostname);
  } catch {
    return false;
  }
}

export function buildCookieOptions(req: NextRequest, maxAgeSeconds: number) {
  const isHttps = isHttpsRequest(req);
  const isCrossSite = isCrossSiteRequest(req);
  const sameSite: "none" | "lax" = isHttps && isCrossSite ? "none" : "lax";
  const cookieDomain = process.env.COOKIE_DOMAIN?.trim();

  return {
    httpOnly: true,
    secure: isHttps,
    sameSite,
    path: "/",
    ...(cookieDomain ? { domain: cookieDomain } : {}),
    maxAge: maxAgeSeconds,
  };
}

export function setAuthCookies(
  req: NextRequest,
  res: NextResponse,
  accessToken: string,
  refreshToken: string,
  scope: AuthScope = "customer"
): NextResponse {
  const cfg = getAuthCookieConfig(scope);
  res.cookies.set(cfg.accessName, accessToken, buildCookieOptions(req, cfg.accessMaxAgeSeconds));
  res.cookies.set(cfg.refreshName, refreshToken, buildCookieOptions(req, cfg.refreshMaxAgeSeconds));
  return res;
}

export function clearAuthCookies(
  req: NextRequest,
  res: NextResponse,
  scope?: AuthScope
): NextResponse {
  const scopesToClear: AuthScope[] = scope ? [scope] : ["customer", "admin"];
  const expiredOpts = {
    ...buildCookieOptions(req, 0),
    expires: new Date(0),
  };

  for (const s of scopesToClear) {
    const cfg = getAuthCookieConfig(s);
    res.cookies.set(cfg.accessName, "", expiredOpts);
    res.cookies.set(cfg.refreshName, "", expiredOpts);
  }
  return res;
}

export function setCsrfCookie(req: NextRequest, res: NextResponse, token: string): NextResponse {
  res.cookies.set(CSRF_COOKIE_NAME, token, buildCookieOptions(req, CSRF_TTL_SECONDS));
  return res;
}

export function applyNoStoreHeaders(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.headers.set("Pragma", "no-cache");
  return res;
}
