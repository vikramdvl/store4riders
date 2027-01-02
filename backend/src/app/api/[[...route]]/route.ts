import { NextRequest, NextResponse } from "next/server";
import { centralRouter } from "@/router";
import { applyCors, isOriginAllowed } from "@/core/middlewares/cors";
import { applySecurityHeaders } from "@/core/middlewares/security";
import { applyRequestId } from "@/core/middlewares/requestId";
import { errorHandler } from "@/core/middlewares/errorHandler";
import { connectToDatabase, resetDatabaseConnectionCache } from "@/core/database/connection";
import { logger } from "@/core/utils/logger";
import { runWithRequestContext } from "@/core/utils/requestContext";
import { runtimeMetrics } from "@/core/utils/runtimeMetrics";
import {
  checkGeneralApiRateLimit,
  checkGeneralWriteRateLimit,
  resolveRateLimitContext,
} from "@/core/middlewares/rateLimiter";
import { ApiResponse } from "@/core/response/ApiResponse";
import { BlockedIpService } from "@/modules/blocked-ip/blocked-ip.service";
import { AuditLogService } from "@/modules/audit-log/audit-log.service";
import { getClientIp, isLoopbackIp } from "@/core/utils/clientIp";
import { validateCsrfRequest } from "@/core/middlewares/csrf";

export const dynamic = "force-dynamic";

const applyHeaders = (response: NextResponse, req: NextRequest): NextResponse => {
  applyCors(req, response);
  applySecurityHeaders(response);
  applyRequestId(req, response);
  return response;
};

const logAccessSummary = (
  req: NextRequest,
  statusCode: number,
  startedAt: number
): void => {
  const pathname = req.nextUrl.pathname;
  const durationMs = Date.now() - startedAt;
  runtimeMetrics.endRequest(req.method, pathname, statusCode, durationMs);
  if (pathname.endsWith("/health")) return;
  const payload = {
    event: "http.request",
    method: req.method,
    path: pathname,
    statusCode,
    durationMs,
    ...(durationMs >= 1500 ? { slowRequest: true } : {}),
  };
  if (statusCode >= 500) {
    logger.error(payload, `[${req.method}] ${pathname} ${statusCode} (${durationMs}ms)`);
  } else if (statusCode >= 400 || durationMs >= 1500) {
    logger.warn(payload, `[${req.method}] ${pathname} ${statusCode} (${durationMs}ms)`);
  } else {
    logger.info(payload, `[${req.method}] ${pathname} ${statusCode} (${durationMs}ms)`);
  }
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

  const requestId = req.headers.get("x-request-id") || crypto.randomUUID();
  const startedAt = Date.now();
  runtimeMetrics.beginRequest();

  return runWithRequestContext(
    { requestId, method: req.method, path: req.nextUrl.pathname },
    async () => {
      try {
        try {
          await connectToDatabase();
        } catch (firstDbErr: any) {
          logger.warn(
            { event: "db.connect_retry", error: firstDbErr?.message || "unknown" },
            `Initial DB connect failed (${firstDbErr?.message || "unknown"}); resetting cache and retrying once...`
          );
          resetDatabaseConnectionCache();
          await connectToDatabase();
        }

        const resolvedParams = props?.params ? await props.params : undefined;
        let routePath = (resolvedParams?.route || []).filter(Boolean);

        // Normalize path by stripping any leading 'api' or version prefixes ('v1', 'v2')
        while (routePath.length > 0 && (routePath[0] === "api" || /^v\d+$/i.test(routePath[0]))) {
          routePath = routePath.slice(1);
        }

    // Global Baseline Rate Limiter (Protects ALL non-webhook/non-health endpoints from DDoS / scraping)
    // Authenticated users/staff are keyed by verified userId so multiple team members on one office Wi-Fi
    // or mobile CGNAT never exhaust a shared IP bucket; unauthenticated traffic is keyed by real client IP.
    const ip = getClientIp(req);
    const isInternalLocal = isLoopbackIp(ip);
    const isRfc8058Unsubscribe =
      req.method === "POST" && routePath[0] === "newsletter" && routePath[1] === "unsubscribe";
    const isWebhookEndpoint =
      isRfc8058Unsubscribe ||
      (routePath[0] === "orders" && routePath[1] === "webhook") ||
      (routePath[0] === "payments" && routePath[1] === "webhook") ||
      ((routePath[0] === "shipping" || routePath[0] === "shipments") && routePath[1] === "webhooks") ||
      (routePath[0] === "homepage" &&
        (routePath[1] === "webhook" || (routePath[1] === "instagram" && routePath[2] === "webhook")));
    const isExemptFromIpBlock =
      routePath[0] === "health" ||
      (routePath[0] === "orders" && routePath[1] === "webhook") ||
      (routePath[0] === "payments" && routePath[1] === "webhook");

    const isReadMethod = req.method === "GET" || req.method === "HEAD";
    const rateLimitCtx = resolveRateLimitContext(req, ip);
    const skipBaselineRateLimit =
      routePath[0] === "health" ||
      isWebhookEndpoint ||
      rateLimitCtx.isAdminSession ||
      (isInternalLocal && (isReadMethod || process.env.NODE_ENV !== "production"));

    if (!skipBaselineRateLimit) {
      if (isReadMethod) {
        await checkGeneralApiRateLimit(rateLimitCtx.key);
      } else {
        await checkGeneralWriteRateLimit(rateLimitCtx.key);
      }
    }

    // Fast cached IP blocklist check (skips health checks and gateway webhooks)
    let isBlocked = false;
    if (!isExemptFromIpBlock) {
      try {
        isBlocked = await BlockedIpService.isIpBlocked(ip);
      } catch (ipCheckErr: any) {
        logger.warn(`BlockedIpService check skipped due to transient error: ${ipCheckErr?.message || "unknown"}`);
      }
    }

    if (isBlocked) {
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

    if (isStateChanging && requestOrigin && !hasBearerAuth && !isWebhookEndpoint && !isOriginAllowed(requestOrigin)) {
      const csrfRes = ApiResponse.error("Cross-origin request denied", 403);
      return applyHeaders(csrfRes, req);
    }

    const csrfCheck = validateCsrfRequest(req, isWebhookEndpoint);
    if (!csrfCheck.valid) {
      const csrfRes = ApiResponse.error(csrfCheck.reason || "Invalid CSRF token", 403);
      return applyHeaders(csrfRes, req);
    }

    // Payload size DoS/OOM guard: cap standard JSON bodies at 10 MB while allowing 50 MB for media/CSV uploads
    if (isStateChanging && !isWebhookEndpoint) {
      const contentLength = Number(req.headers.get("content-length") || "0");
      if (Number.isFinite(contentLength) && contentLength > 0) {
        const isLargeUploadRoute =
          routePath[0] === "upload" ||
          routePath[0] === "migration" ||
          (routePath[0] === "products" &&
            ["bulk", "import", "csv", "bulk-import", "bulk-upsert"].includes(routePath[1] || ""));
        const maxAllowedBytes = isLargeUploadRoute ? 50 * 1024 * 1024 : 10 * 1024 * 1024;
        if (contentLength > maxAllowedBytes) {
          const oversizedRes = ApiResponse.error("Request payload too large", 413);
          return applyHeaders(oversizedRes, req);
        }
      }
    }
    
    // Route to Central Router (auto-recover once on transient MongoDB socket drops for idempotent GET requests)
    let res: NextResponse | null | undefined;
    try {
      res = await centralRouter(req, routePath);
    } catch (routeErr: any) {
      const errName = String(routeErr?.name || "");
      const errMsg = String(routeErr?.message || "");
      const isTransientDbDrop =
        req.method === "GET" &&
        (/MongoNetworkError|MongoNotConnectedError|MongoServerSelectionError|MongoTopologyClosedError/i.test(errName) ||
          /ECONNRESET|ETIMEDOUT|Client must be connected|Topology is closed|connection .* closed/i.test(errMsg));

      if (!isTransientDbDrop) {
        throw routeErr;
      }

      logger.warn(`Transient DB socket drop on GET ${req.nextUrl.pathname}; reconnecting and retrying once...`);
      resetDatabaseConnectionCache();
      await connectToDatabase();
      res = await centralRouter(req, routePath);
    }
    
        if (!res) {
          logger.warn(
            { event: "http.not_found", method: req.method, path: req.nextUrl.pathname, routePath },
            `[404] Route not found: ${req.method} ${req.nextUrl.pathname} (routePath: ${routePath.join("/")})`
          );
          res = NextResponse.json({ error: "Route not found" }, { status: 404 });
        }

        const finalRes = applyHeaders(res, req);
        logAccessSummary(req, finalRes.status, startedAt);
        return finalRes;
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
        const finalErrorRes = applyHeaders(errorRes, req);
        logAccessSummary(req, finalErrorRes.status, startedAt);
        return finalErrorRes;
      }
    }
  );
};

export const GET = handleRequest;
export const HEAD = handleRequest;
export const POST = handleRequest;
export const PUT = handleRequest;
export const PATCH = handleRequest;
export const DELETE = handleRequest;
export const OPTIONS = handleRequest;
