import { NextRequest, NextResponse } from "next/server";

/**
 * Helper to normalize origin URLs (strips trailing slashes and trims whitespace)
 */
const normalizeOrigin = (url: string): string => url.trim().replace(/\/+$/, "");

/**
 * Checks whether an incoming browser Origin header is permitted to perform credentialed CORS / mutating calls.
 */
export const isOriginAllowed = (rawOrigin: string): boolean => {
  const origin = normalizeOrigin(rawOrigin);
  if (!origin) return true;

  const envOrigins = [
    ...(process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(",") : []),
    ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(",") : []),
  ]
    .map(normalizeOrigin)
    .filter(Boolean);

  const productionDomains = [
    "https://store4riders.com",
    "https://www.store4riders.com",
  ];

  const allowedSet = new Set([...productionDomains, ...envOrigins]);

  const isLocalDev =
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:") ||
    origin.startsWith("http://192.168.") ||
    origin.startsWith("http://10.") ||
    origin.startsWith("http://172.") ||
    origin.includes(".local:") ||
    origin === "http://localhost" ||
    origin === "http://127.0.0.1";

  const isStore4RidersDomain =
    origin === "https://store4riders.com" ||
    origin.endsWith(".store4riders.com");

  return (
    allowedSet.has(origin) ||
    isStore4RidersDomain ||
    isLocalDev
  );
};

export const ALLOWED_CORS_METHODS = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS";
export const ALLOWED_CORS_HEADERS =
  "Content-Type, Authorization, x-auth-scope, X-Auth-Scope, x-csrf-token, X-CSRF-Token, x-request-id, idempotency-key, Idempotency-Key, Accept, Cache-Control, X-Requested-With, Pragma, Range";
export const EXPOSED_CORS_HEADERS = "Content-Range, Content-Length, Accept-Ranges";

export const resolveAllowedCorsOrigin = (rawOrigin: string): string => {
  const origin = normalizeOrigin(rawOrigin);
  const envOrigins = [
    ...(process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(",") : []),
    ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(",") : []),
  ]
    .map(normalizeOrigin)
    .filter(Boolean);

  if (origin && isOriginAllowed(origin)) {
    return origin;
  }
  if (envOrigins.length > 0) {
    return envOrigins[0];
  }
  return "https://www.store4riders.com";
};

/**
 * Enterprise Dynamic CORS Middleware
 * Supports:
 * - Production: store4riders.com & any subdomain (*.store4riders.com)
 * - Environment: FRONTEND_URL & ALLOWED_ORIGINS (supports comma-separated origins for VPS / Hostinger / AWS)
 * - Local Development: localhost & 127.0.0.1 on any port
 */
export const applyCors = (req: NextRequest, res: NextResponse): NextResponse => {
  const rawOrigin = req.headers.get("origin") || "";
  const allowedOrigin = resolveAllowedCorsOrigin(rawOrigin);

  // Echo matching origin so credentialed requests (cookies/auth) succeed
  res.headers.set("Access-Control-Allow-Origin", allowedOrigin);
  res.headers.set("Access-Control-Allow-Methods", ALLOWED_CORS_METHODS);
  res.headers.set("Access-Control-Allow-Headers", ALLOWED_CORS_HEADERS);
  res.headers.set("Access-Control-Expose-Headers", EXPOSED_CORS_HEADERS);
  res.headers.set("Access-Control-Allow-Credentials", "true");
  res.headers.set("Access-Control-Max-Age", "86400"); // Cache preflight for 24 hours
  return res;
};
