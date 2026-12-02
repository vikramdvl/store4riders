import { NextRequest, NextResponse } from "next/server";
import { centralRouter } from "@/router";
import { applyCors, isOriginAllowed } from "@/core/middlewares/cors";
import { applySecurityHeaders } from "@/core/middlewares/security";
import { applyRequestId } from "@/core/middlewares/requestId";
import { errorHandler } from "@/core/middlewares/errorHandler";
import { connectToDatabase } from "@/core/database/connection";
import { logger } from "@/core/utils/logger";
import { checkGeneralApiRateLimit } from "@/core/middlewares/rateLimiter";
import { ADMIN_ACCESS_COOKIE, extractAuthContext } from "@/core/middlewares/auth";
import { ApiResponse } from "@/core/response/ApiResponse";
import { BlockedIpService } from "@/modules/blocked-ip/blocked-ip.service";
import { AuditLogService } from "@/modules/audit-log/audit-log.service";
import { getClientIp } from "@/core/utils/clientIp";

export const dynamic = "force-dynamic";

const applyHeaders = (response: NextResponse, req: NextRequest): NextResponse => {
  applyCors(req, response);
  applySecurityHeaders(response);
  applyRequestId(req, response);
  return response;
};

const handleRequest = async (
  req: NextRequest, 
  props: { params: Promise<{ route?: string[] }> }
) => {
  // Handle OPTIONS (Preflight) immediately without waiting for database connection
  if (req.method === "OPTIONS") {
    const res = new NextResponse("", { status: 200 });
    return applyHeaders(res, req);
  }

  try {
    await connectToDatabase();
    
    const resolvedParams = props?.params ? await props.params : undefined;
    let routePath = (resolvedParams?.route || []).filter(Boolean);
    
    // Normalize path by stripping any leading 'api' or version prefixes ('v1', 'v2')
    while (routePath.length > 0 && (routePath[0] === "api" || /^v\d+$/i.test(routePath[0]))) {
      routePath = routePath.slice(1);
    }
    
    // Request Logger
    logger.info(`[${req.method}] ${req.nextUrl.pathname}`);

    // Global Baseline Rate Limiter (Protects ALL endpoints from DDoS / scraping)
    // Authenticated users/staff are keyed by verified userId so multiple team members on one office Wi-Fi
    // never exhaust a shared IP bucket; unauthenticated traffic is strictly keyed by IP.
    const ip = getClientIp(req);
    const isInternalLocal = ip === "127.0.0.1" || ip === "::1" || ip === "localhost";
    if (!isInternalLocal || !routePath.includes('products')) {
      let rateLimitKey = ip;
      try {
        const hasAdminCookie = Boolean(req.cookies.get(ADMIN_ACCESS_COOKIE)?.value);
        const authCtx = extractAuthContext(
          req,
          hasAdminCookie ? { requiredScope: "admin" } : undefined
        );
        if (authCtx?.userId) {
          rateLimitKey = `user:${authCtx.userId}`;
        }
      } catch {
        // Unauthenticated or invalid JWT -> strictly rate-limit by IP
      }
      await checkGeneralApiRateLimit(rateLimitKey);
    }

    // Fast cached IP blocklist check (skips health checks and gateway webhooks)
    const isExemptFromIpBlock =
      routePath[0] === "health" ||
      (routePath[0] === "orders" && routePath[1] === "webhook") ||
      (routePath[0] === "payments" && routePath[1] === "webhook");

    if (!isExemptFromIpBlock && (await BlockedIpService.isIpBlocked(ip))) {
      const blockedRes = ApiResponse.error(
        "Access denied: your IP address has been blocked",
        403
      );
      return applyHeaders(blockedRes, req);
    }

    // Block cross-site state-changing requests from unauthorized origins (CSRF defense)
    const isStateChanging = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
    const requestOrigin = req.headers.get("origin");
    const hasBearerAuth = req.headers.get("authorization")?.startsWith("Bearer ");
    const isWebhookEndpoint =
      (routePath[0] === "orders" && routePath[1] === "webhook") ||
      (routePath[0] === "payments" && routePath[1] === "webhook") ||
      ((routePath[0] === "shipping" || routePath[0] === "shipments") && routePath[1] === "webhooks") ||
      (routePath[0] === "homepage" && routePath[1] === "instagram" && routePath[2] === "webhook");

    if (isStateChanging && requestOrigin && !hasBearerAuth && !isWebhookEndpoint && !isOriginAllowed(requestOrigin)) {
      const csrfRes = ApiResponse.error("Cross-origin request denied", 403);
      return applyHeaders(csrfRes, req);
    }
    
    // Route to Central Router
    let res = await centralRouter(req, routePath);
    
    if (!res) {
      logger.warn(`[404] Route not found: ${req.method} ${req.nextUrl.pathname} (routePath: ${routePath.join('/')})`);
      res = NextResponse.json({ error: "Route not found" }, { status: 404 });
    }

    return applyHeaders(res, req);
  } catch (error) {
    const errorRes = errorHandler(error);
    // Record ONLY true 500+ server crashes into Audit Logs (ignore 4xx auth/validation errors)
    const isUnexpected500 = errorRes.status >= 500;
    if (isUnexpected500) {
      const msg = error instanceof Error ? error.message : "Unhandled internal error";
      void AuditLogService.record({
        category: "SYSTEM",
        action: "UNHANDLED_API_ERROR",
        severity: "critical",
        status: "failure",
        resource: { type: "API", label: req.nextUrl?.pathname || "/api" },
        req,
        message: `Unhandled server error on ${req.method} ${req.nextUrl?.pathname || "/api"}: ${msg}`,
      });
    }
    return applyHeaders(errorRes, req);
  }
};

export const GET = handleRequest;
export const POST = handleRequest;
export const PUT = handleRequest;
export const PATCH = handleRequest;
export const DELETE = handleRequest;
export const OPTIONS = handleRequest;
