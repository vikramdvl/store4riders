import { NextRequest, NextResponse } from "next/server";
import { OrderService } from "./order.service";
import { OrderRepository } from "./order.repository";
import { OrderValidator } from "./order.validator";
import { ApiResponse } from "../../core/response/ApiResponse";
import { ENV } from "../../core/config/env";
import { ValidationError, ForbiddenError, UnauthorizedError } from "../../core/errors/AppError";
import { UserService } from "../user/user.service";
import { getClientIp } from "../../core/utils/clientIp";
import { logger } from "../../core/utils/logger";

/**
 * @class OrderController
 * @description Minimal HTTP controller for Orders and Payments.
 * Responsibilities:
 * 1. Extract payloads via OrderValidator.
 * 2. Delegate to OrderService.
 * 3. Return standardized API responses.
 */
export class OrderController {
  
  static async create(req: NextRequest) {
    const { userId, data } = await OrderValidator.validateCreate(req);
    const idempotencyKey = req.headers.get("Idempotency-Key") || (data as any).idempotencyKey || "";
    const clientIp = getClientIp(req);
    const result = await OrderService.createOrder(userId, { ...data, idempotencyKey, clientIp });
    return ApiResponse.success(result, "Order created", 201);
  }


  static async syncPaymentStatus(req: NextRequest) {
    const { userId, orderId, guestToken } = await OrderValidator.validateSyncPayment(req);
    let scopedUserId = userId;
    let isStaff = false;
    if (userId) {
      try {
        const role = await UserService.getRole(userId);
        const staffRoles = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
        if (staffRoles.includes(role)) {
          scopedUserId = undefined;
          isStaff = true;
        }
      } catch {
        // Non-staff fallback keeps user-scoped ownership enforcement
      }
    }
    const result = isStaff
      ? await OrderService.syncPaymentStatus(orderId, undefined)
      : scopedUserId && !guestToken
      ? await OrderService.syncPaymentStatus(orderId, scopedUserId)
      : await OrderService.syncPaymentStatus(orderId, scopedUserId, { requireCallerProof: true, guestToken });
    return ApiResponse.success(result, "Payment status checked");
  }
  static async verify(req: NextRequest) {
    const { userId, data, guestToken } = await OrderValidator.validateVerify(req);
    await OrderService.verifyPayment(
      userId,
      data.gatewayOrderId,
      data.paymentId,
      data.signature,
      {
        paymentData: data.paymentData,
        tezResponse: data.tezResponse,
        utr: data.utr,
        ...(guestToken ? { guestToken } : {}),
        ...(!userId ? { requireCallerProof: true } : {}),
      }
    );
    return ApiResponse.success(null, "Payment verified successfully");
  }

  static async myOrders(req: NextRequest) {
    const userId = OrderValidator.extractUserId(req);
    try {
      const { UserModel } = await import("../user/user.model");
      const userDoc: any = await UserModel.findById(userId)
        .select("email phone addresses isEmailVerified skipOrderAddressSync")
        .lean()
        .exec();
      if (userDoc?.email && userDoc.isEmailVerified !== false) {
        await OrderRepository.linkGuestOrders(userDoc.email, userId);
        const { AuthService } = await import("../auth/auth.service");
        await AuthService.syncUserFromLinkedOrders(userId, userDoc);
      }
    } catch {
      // Non-blocking sync fallback
    }
    const orders = await OrderRepository.findByUserId(userId);
    const enrichedOrders =
      typeof OrderService.enrichOrderVariantLabels === "function"
        ? await OrderService.enrichOrderVariantLabels(orders)
        : orders;
    return ApiResponse.success(enrichedOrders, "Orders fetched successfully");
  }

  static async retrySummary(req: NextRequest) {
    const { userId, orderId, retryToken, guestToken } = await OrderValidator.validateRetrySummary(req);
    const summary = await OrderService.getRetryOrderSummary(orderId, {
      userId,
      retryToken,
      guestToken,
    });
    const res = ApiResponse.success(summary, "Retry order summary fetched");
    res.headers.set("Cache-Control", "no-store");
    return res;
  }

  static async getById(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const order = await OrderRepository.findById(id);
    if (!order || !order.userId || String(order.userId) !== String(userId)) {
      return ApiResponse.error("Order not found", 404);
    }
    const enrichedWithPayment =
      typeof OrderService.attachPaymentSummary === "function"
        ? await OrderService.attachPaymentSummary(order)
        : order;
    const [enrichedOrder] =
      typeof OrderService.enrichOrderVariantLabels === "function"
        ? await OrderService.enrichOrderVariantLabels([enrichedWithPayment])
        : [enrichedWithPayment];
    return ApiResponse.success(enrichedOrder, "Order fetched successfully");
  }

  /**
   * Customer Order Live Stream (SSE)
   * Pushes instant status/shipment updates ONLY for the authenticated owner's order
   * using the existing adminEventHub (EventEmitter + Redis Pub/Sub).
   * Zero polling and zero idle DB queries.
   */
  static async orderLiveStream(req: NextRequest, id: string) {
    const { CUSTOMER_ACCESS_COOKIE, verifySessionState } = await import("../../core/middlewares/auth");
    const token = req.headers.get("authorization")?.startsWith("Bearer ")
      ? req.headers.get("authorization")?.split(" ")[1]?.trim()
      : req.cookies.get(CUSTOMER_ACCESS_COOKIE)?.value ||
        req.nextUrl.searchParams.get("token");

    if (!token) {
      throw new UnauthorizedError("Authentication required for live order updates");
    }

    const { verifyToken } = await import("../../core/utils/jwt");
    let decoded: import("../../core/utils/jwt").AuthTokenPayload;
    try {
      decoded = verifyToken(token, false, "customer");
    } catch {
      throw new UnauthorizedError("Invalid or expired access token");
    }

    if (decoded.scope && decoded.scope !== "customer") {
      throw new ForbiddenError("Customer session required for order live stream");
    }

    if (decoded.jti || typeof decoded.tokenVersion === "number") {
      await verifySessionState(decoded, { requiredScope: "customer" });
    }

    const order = await OrderRepository.findById(id);
    if (!order || !order.userId || String(order.userId) !== String(decoded.userId)) {
      return ApiResponse.error("Order not found", 404);
    }

    const targetDbId = String((order as any)._id || order.id || id);
    const targetOrderNumber = String(order.orderNumber || "").trim();
    const { adminEventHub } = await import("../../core/events/adminEventHub");
    const encoder = new TextEncoder();

    let cleanupStream: (() => void) | null = null;
    const stream = new ReadableStream({
      start(controller) {
        let closed = false;
        let heartbeat: ReturnType<typeof setInterval> | null = null;
        let unsubscribe: (() => void) | null = null;

        const onAbort = () => {
          cleanup();
        };

        const cleanup = () => {
          if (closed) return;
          closed = true;
          if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = null;
          }
          if (unsubscribe) {
            unsubscribe();
            unsubscribe = null;
          }
          req.signal.removeEventListener("abort", onAbort);
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        };
        cleanupStream = cleanup;

        const initial = `event: connected\ndata: ${JSON.stringify({ connected: true, orderId: targetDbId, timestamp: Date.now() })}\n\n`;
        controller.enqueue(encoder.encode(initial));

        unsubscribe = adminEventHub.subscribe((event) => {
          if (closed) return;
          try {
            if (
              event.type !== "ORDER_UPDATED" &&
              event.type !== "ORDER_STATUS_CHANGED" &&
              event.type !== "SHIPMENT_CREATED" &&
              event.type !== "SHIPMENT_UPDATED"
            ) {
              return;
            }
            const evOrderId = event.payload?.orderId ? String(event.payload.orderId) : "";
            const evOrderNum = event.payload?.orderNumber ? String(event.payload.orderNumber).trim() : "";
            const matches =
              (evOrderId && (evOrderId === targetDbId || (targetOrderNumber && evOrderId === targetOrderNumber))) ||
              (evOrderNum && targetOrderNumber && evOrderNum === targetOrderNumber);
            if (!matches) return;

            // Emit minimal safe payload — never leak internal/admin fields to customers
            const safePayload = {
              type: event.type,
              orderId: targetDbId,
              timestamp: event.timestamp,
            };
            const chunk = `event: order_update\ndata: ${JSON.stringify(safePayload)}\n\n`;
            controller.enqueue(encoder.encode(chunk));
          } catch {
            cleanup();
          }
        });

        heartbeat = setInterval(() => {
          if (closed) {
            cleanup();
            return;
          }
          try {
            controller.enqueue(encoder.encode(`: ping\n\n`));
          } catch {
            cleanup();
          }
        }, 25000);

        if (req.signal.aborted) {
          cleanup();
        } else {
          req.signal.addEventListener("abort", onAbort, { once: true });
        }
      },
      cancel() {
        cleanupStream?.();
      },
    });

    return new NextResponse(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform, no-store",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  }

  static async cancelOrder(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const { reason } = await OrderValidator.validateCustomerCancel(req);
    const result = await OrderService.cancelOrderByCustomer(id, userId, reason);
    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "SYSTEM",
        action: "ORDER_CANCELLATION_REQUESTED_BY_CUSTOMER",
        severity: "info",
        actorUserId: userId,
        resource: {
          type: "Order",
          id,
          label: (result.order as any)?.orderNumber || id,
        },
        changes: {
          after: {
            status: (result.order as any)?.status,
            reason,
            cancellationRequestStatus: "pending",
          },
        },
        req,
        message: `Customer requested cancellation for order ${(result.order as any)?.orderNumber || id} (pending admin review)`,
      });
    } catch {}
    return ApiResponse.success(result, result.message);
  }

  static async adminHandleCancelRequest(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "customer_care", "order_manager"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff access required to approve or reject cancellation requests");
    }
    const { action, adminNote } = await OrderValidator.validateAdminHandleCancelRequest(req);
    const updated = await OrderService.adminHandleCancelRequest(id, action, userId, adminNote);
    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "ADMIN",
        action: action === "approve" ? "ORDER_CANCEL_REQUEST_APPROVED" : "ORDER_CANCEL_REQUEST_REJECTED",
        severity: action === "approve" ? "warning" : "info",
        actorUserId: userId,
        resource: {
          type: "Order",
          id,
          label: (updated as any)?.orderNumber || id,
        },
        changes: {
          after: {
            action,
            status: (updated as any)?.status,
            adminNote,
          },
        },
        req,
        message: `${action === "approve" ? "Approved" : "Rejected"} cancellation request for order ${(updated as any)?.orderNumber || id}`,
      });
    } catch {}
    return ApiResponse.success(
      updated,
      action === "approve"
        ? "Cancellation request approved and order marked Cancelled. Process any eligible refund manually via Issue Refund."
        : "Cancellation request rejected. Order status unchanged."
    );
  }

  static async webhook(req: NextRequest, routePath?: string[]) {
    // CRITICAL: Must read raw text for HMAC validation. Fall back to searchParams for GET redirects.
    const searchParamsStr = req.nextUrl ? req.nextUrl.searchParams.toString() : "";
    const rawBody = (await req.text()) || searchParamsStr;
    
    const headers: Record<string, string> = {};
    req.headers.forEach((val, key) => { headers[key.toLowerCase()] = val; });

    const gatewayType = (routePath && routePath[1]) || "unknown";

    if (gatewayType === "aisensy") {
      let parsedBody: any = {};
      try {
        parsedBody = rawBody.trim().startsWith("{") ? JSON.parse(rawBody) : {};
      } catch {
        parsedBody = {};
      }
      const result = await OrderService.handleAiSensyIncomingWebhook(parsedBody);
      return ApiResponse.success(result, "AiSensy webhook processed");
    }

    const isSnapmintBareJsonS2S =
      gatewayType === "snapmint" &&
      (!routePath || routePath.length === 2) &&
      req.method === "POST" &&
      (headers["content-type"] || "").toLowerCase().includes("application/json");
    const isDedicatedS2S = Boolean(routePath && routePath[2] === "s2s") || isSnapmintBareJsonS2S;

    if (isDedicatedS2S) {
      const envAny = ENV as Record<string, any>;
      const allowlistRaw =
        gatewayType === "payu"
          ? envAny?.PAYU_WEBHOOK_ALLOWED_IPS || process.env.PAYU_WEBHOOK_ALLOWED_IPS || ""
          : gatewayType === "ccavenue"
          ? envAny?.CCAVENUE_WEBHOOK_ALLOWED_IPS || process.env.CCAVENUE_WEBHOOK_ALLOWED_IPS || ""
          : gatewayType === "snapmint"
          ? envAny?.SNAPMINT_WEBHOOK_ALLOWED_IPS || process.env.SNAPMINT_WEBHOOK_ALLOWED_IPS || ""
          : "";
      const allowedIps = String(allowlistRaw)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (allowedIps.length > 0) {
        const callerIp = getClientIp(req);
        if (!allowedIps.includes(callerIp)) {
          logger.warn(`Blocked unauthorized ${gatewayType.toUpperCase()} S2S webhook IP: ${callerIp}`);
          return ApiResponse.error("Unauthorized webhook source IP", 403);
        }
      }
    }

    const isRedirect = !isDedicatedS2S && routePath && ["payu", "snapmint", "ccavenue"].includes(routePath[1]);
    const frontendUrl = (ENV.FRONTEND_URL || "").split(",")[0].trim().replace(/\/+$/, "");

    const getOrderId = () => {
      try {
        if (rawBody.trim().startsWith("{")) {
          const parsed = JSON.parse(rawBody);
          return (
            parsed.merchantOrderId ||
            parsed.merchant_order_id ||
            parsed.merchant_oid ||
            parsed.txnid ||
            parsed.order_id ||
            parsed.orderId ||
            parsed.orderNo ||
            ""
          );
        }
        const params = new URLSearchParams(rawBody);
        return (
          params.get("merchantOrderId") ||
          params.get("merchant_order_id") ||
          params.get("merchant_oid") ||
          params.get("txnid") ||
          params.get("order_id") ||
          params.get("orderId") ||
          params.get("orderNo") ||
          ""
        );
      } catch {
        return "";
      }
    };

    const detectExplicitCancellation = (): boolean => {
      if (routePath && (routePath[2] === "cancel" || routePath[2] === "cancelled")) {
        return true;
      }
      try {
        const trimmed = (rawBody || "").trim();
        let fields: Record<string, string> = {};
        if (trimmed.startsWith("{")) {
          const parsed = JSON.parse(trimmed);
          for (const [k, v] of Object.entries(parsed || {})) {
            if (v !== undefined && v !== null) fields[k.toLowerCase()] = String(v).trim().toLowerCase();
          }
        } else if (trimmed) {
          const params = new URLSearchParams(trimmed);
          params.forEach((v, k) => {
            fields[k.toLowerCase()] = String(v).trim().toLowerCase();
          });
        }

        const unmapped = fields.unmappedstatus || "";
        const statusVal = fields.status || fields.order_status || "";
        const errText = fields.error_message || fields.field9 || fields.status_message || fields.message || "";
        const cancelTokens = ["usercancelled", "user cancelled", "user_cancelled", "cancelled", "canceled", "cancel", "dropped", "bounced", "aborted", "abandoned"];

        if (
          cancelTokens.some((tok) => unmapped.includes(tok)) ||
          ["cancel", "cancelled", "canceled", "aborted", "dropped", "bounced", "abandoned"].includes(statusVal) ||
          errText.includes("cancel") ||
          errText.includes("dropped") ||
          errText.includes("abandoned")
        ) {
          return true;
        }

        const bodyLower = rawBody.toLowerCase();
        return (
          bodyLower.includes("usercancelled") ||
          bodyLower.includes("user cancelled") ||
          bodyLower.includes("cancelled by user") ||
          bodyLower.includes("status=cancel") ||
          bodyLower.includes("status=aborted") ||
          bodyLower.includes("unmappedstatus=usercancelled")
        );
      } catch {
        return false;
      }
    };

    const resolveUnconfirmedRedirect = async (
      orderRef: string,
      opts: {
        isPendingHint: boolean;
        isSuccessRoute: boolean;
        isFailureRoute: boolean;
        isCancelledHint: boolean;
        isExplicitDeclineHint?: boolean;
        hadWebhookError: boolean;
        isExchangeFeeHint?: boolean;
        guestOrderToken?: string;
      }
    ) => {
      const orderParam = orderRef ? `&orderId=${encodeURIComponent(orderRef)}` : "";

      if (opts.isCancelledHint) {
        if (opts.isExchangeFeeHint && orderRef) {
          return NextResponse.redirect(
            `${frontendUrl}/account/orders/${encodeURIComponent(orderRef)}?exchangeFeePaid=false`,
            303
          );
        }
        const cancelGuestParam = opts.guestOrderToken
          ? `&guestToken=${encodeURIComponent(opts.guestOrderToken)}`
          : "";
        return NextResponse.redirect(`${frontendUrl}/checkout?cancelled=true${orderParam}${cancelGuestParam}`, 303);
      }

      // Perform immediate S2S reconciliation before deciding redirect destination so delayed bank captures confirm seamlessly
      let syncResult: any = null;
      let syncFailed = false;
      if (orderRef) {
        try {
          syncResult = await OrderService.syncPaymentStatus(orderRef, undefined, { includeGuestToken: true });
        } catch {
          syncFailed = true;
        }
      }

      const resolvedOrderId = syncResult?.orderNumber || orderRef;
      const resolvedOrderParam = resolvedOrderId ? `&orderId=${encodeURIComponent(resolvedOrderId)}` : "";
      const effectiveGuestToken = syncResult?.guestOrderToken || opts.guestOrderToken;
      const guestParam = effectiveGuestToken ? `&guestToken=${encodeURIComponent(effectiveGuestToken)}` : "";
      const isExchangeFee = Boolean(opts.isExchangeFeeHint || syncResult?.isExchangeFee);

      if (syncResult?.isConfirmed) {
        if (isExchangeFee && resolvedOrderId) {
          return NextResponse.redirect(
            `${frontendUrl}/account/orders/${encodeURIComponent(String(resolvedOrderId))}?exchangeFeePaid=true`,
            303
          );
        }
        return NextResponse.redirect(`${frontendUrl}/checkout?success=true${resolvedOrderParam}${guestParam}`, 303);
      }

      if (syncResult?.isCancelled) {
        if (isExchangeFee && resolvedOrderId) {
          return NextResponse.redirect(
            `${frontendUrl}/account/orders/${encodeURIComponent(String(resolvedOrderId))}?exchangeFeePaid=false`,
            303
          );
        }
        return NextResponse.redirect(`${frontendUrl}/checkout?cancelled=true${resolvedOrderParam}${guestParam}`, 303);
      }

      const shouldAutoVerify =
        opts.isPendingHint ||
        Boolean(syncResult?.isPending) ||
        opts.isSuccessRoute ||
        syncFailed ||
        (!opts.isFailureRoute && opts.hadWebhookError);

      if (isExchangeFee && resolvedOrderId) {
        const feeStatus = shouldAutoVerify ? "pending" : "false";
        return NextResponse.redirect(
          `${frontendUrl}/account/orders/${encodeURIComponent(String(resolvedOrderId))}?exchangeFeePaid=${feeStatus}`,
          303
        );
      }

      if (shouldAutoVerify) {
        return NextResponse.redirect(`${frontendUrl}/checkout?verifying=true${resolvedOrderParam}${guestParam}`, 303);
      }

      // If gateway S2S confirms no transaction was ever initiated (e.g. customer pressed Back before paying)
      // and webhook did not report an explicit bank decline, route to ?cancelled=true instead of scary failure.
      if (syncResult?.isNotInitiated && !opts.isExplicitDeclineHint) {
        return NextResponse.redirect(`${frontendUrl}/checkout?cancelled=true${resolvedOrderParam}${guestParam}`, 303);
      }

      return NextResponse.redirect(`${frontendUrl}/checkout?failed=true${resolvedOrderParam}${guestParam}`, 303);
    };

    try {
      let webhookResult: any = null;
      if (gatewayType && gatewayType !== "unknown") {
        webhookResult = await OrderService.handleWebhook(rawBody, headers, gatewayType);
        const orderRef = webhookResult?.orderNumber || webhookResult?.orderId || getOrderId();
        const isWebhookSuccess = Boolean(webhookResult?.success);
        const isRefundProcessed = webhookResult?.eventName === "refund.processed";
        const isDisputeOrRefundFail =
          webhookResult?.eventName === "refund.failed" || webhookResult?.eventName === "payment.disputed";
        const isDuplicate = Boolean(webhookResult?.isDuplicate);
        const isCancelled = Boolean(webhookResult?.isCancelled);
        const gwLabel = gatewayType.toUpperCase();
        const orderLabel = orderRef ? ` for ${orderRef}` : "";
        const rawDetail = [
          webhookResult?.failureReason,
          webhookResult?.gatewayStatus ? `gatewayStatus=${webhookResult.gatewayStatus}` : "",
          webhookResult?.unmappedStatus ? `unmappedStatus=${webhookResult.unmappedStatus}` : "",
          webhookResult?.skippedReason ? `note=${webhookResult.skippedReason}` : "",
        ]
          .filter(Boolean)
          .join(" | ");

        let auditAction = "PAYMENT_WEBHOOK_PROCESSED";
        let auditSeverity: "info" | "warning" | "critical" = "info";
        let auditStatus: "success" | "failure" = "success";
        let auditMessage = `Processed ${gwLabel} payment webhook${orderLabel}`;

        if (isDuplicate) {
          auditAction = "PAYMENT_WEBHOOK_DUPLICATE";
          auditSeverity = "info";
          auditStatus = isWebhookSuccess ? "success" : "failure";
          auditMessage = `Duplicate ${gwLabel} webhook skipped${orderLabel} (${webhookResult?.eventName || "unknown"})`;
        } else if (isWebhookSuccess) {
          auditMessage = `Processed ${gwLabel} payment webhook${orderLabel}: captured (success)`;
        } else if (webhookResult?.isPending) {
          auditMessage = `Processed ${gwLabel} payment webhook${orderLabel}: pending bank confirmation`;
        } else if (isRefundProcessed) {
          auditMessage = `Processed ${gwLabel} refund webhook${orderLabel}: refund confirmed`;
        } else if (isDisputeOrRefundFail) {
          auditSeverity = "critical";
          auditStatus = "failure";
          auditMessage = `${gwLabel} ${webhookResult.eventName}${orderLabel}${rawDetail ? ` — ${rawDetail}` : ""}`;
        } else if (isCancelled) {
          auditSeverity = "warning";
          auditStatus = "failure";
          auditMessage = `${gwLabel} payment cancelled by customer${orderLabel}${rawDetail ? ` — ${rawDetail}` : ""}`;
        } else {
          auditSeverity = "warning";
          auditStatus = "failure";
          auditMessage = `${gwLabel} payment failed${orderLabel}${rawDetail ? ` — ${rawDetail}` : webhookResult?.message ? ` — ${webhookResult.message}` : ""}`;
        }

        const { AuditLogService } = await import("../audit-log/audit-log.service");
        void AuditLogService.record({
          category: "PAYMENT",
          action: auditAction,
          severity: auditSeverity,
          status: auditStatus,
          resource: { type: "Payment", id: orderRef || undefined, label: orderRef || gwLabel },
          req,
          message: auditMessage,
          metadata: {
            gateway: gatewayType,
            eventName: webhookResult?.eventName,
            isExchangeFee: Boolean(webhookResult?.isExchangeFee),
            isPending: Boolean(webhookResult?.isPending),
            isCancelled,
            isDuplicate,
            ...(webhookResult?.gatewayStatus ? { gatewayStatus: webhookResult.gatewayStatus } : {}),
            ...(webhookResult?.unmappedStatus ? { unmappedStatus: webhookResult.unmappedStatus } : {}),
            ...(webhookResult?.failureReason ? { failureReason: webhookResult.failureReason } : {}),
            ...(webhookResult?.skippedReason ? { skippedReason: webhookResult.skippedReason } : {}),
          },
        }).catch(() => {});
      }
      
      // Redirect user back to frontend after webhook processing
      if (isRedirect) {
        const orderId = webhookResult?.orderNumber || webhookResult?.orderId || getOrderId();
        const orderParam = orderId ? `&orderId=${encodeURIComponent(orderId)}` : "";

        // True success requires both verification success and non-failure route
        const isFailureRoute = routePath && (routePath[2] === "failure" || routePath[2] === "cancel" || routePath[2] === "cancelled");
        const isSuccessRoute = Boolean(routePath && routePath[2] === "success");
        const isSuccess = Boolean(webhookResult?.success) && !isFailureRoute;

        if (isSuccess) {
          if (webhookResult?.isExchangeFee && webhookResult?.orderId) {
            return NextResponse.redirect(
              `${frontendUrl}/account/orders/${encodeURIComponent(String(webhookResult.orderId))}?exchangeFeePaid=true`,
              303
            );
          }
          const guestParam = webhookResult?.guestOrderToken
            ? `&guestToken=${encodeURIComponent(webhookResult.guestOrderToken)}`
            : "";
          return NextResponse.redirect(`${frontendUrl}/checkout?success=true${orderParam}${guestParam}`, 303);
        }

        const isCancelled = detectExplicitCancellation() || Boolean(webhookResult?.isCancelled);
        return await resolveUnconfirmedRedirect(orderId, {
          isPendingHint: Boolean(webhookResult?.isPending),
          isSuccessRoute,
          isFailureRoute: Boolean(isFailureRoute),
          isCancelledHint: isCancelled,
          isExplicitDeclineHint: Boolean(
            webhookResult &&
              !webhookResult.isCancelled &&
              webhookResult.payload?.unmappedStatus !== "initiated" &&
              webhookResult.eventName === "payment.failed"
          ),
          hadWebhookError: false,
          isExchangeFeeHint: Boolean(webhookResult?.isExchangeFee),
          guestOrderToken: webhookResult?.guestOrderToken,
        });
      }

      return ApiResponse.success(webhookResult, "Webhook processed");
    } catch (err: any) {
      const orderRef = getOrderId();
      const statusCode = err?.statusCode || 500;
      if (statusCode >= 500) {
        logger.error(
          { event: "order.webhook.error", gateway: gatewayType, orderRef, statusCode, error: err?.message },
          `${gatewayType.toUpperCase()} webhook error${orderRef ? ` for ${orderRef}` : ""}: ${err?.message}`
        );
      } else {
        logger.warn(
          { event: "order.webhook.rejected", gateway: gatewayType, orderRef, statusCode, error: err?.message },
          `${gatewayType.toUpperCase()} webhook rejected${orderRef ? ` for ${orderRef}` : ""}: ${err?.message}`
        );
      }
      try {
        const { AuditLogService } = await import("../audit-log/audit-log.service");
        void AuditLogService.record({
          category: "PAYMENT",
          action: "PAYMENT_WEBHOOK_ERROR",
          severity: statusCode >= 500 ? "critical" : "warning",
          status: "failure",
          resource: { type: "Payment", id: orderRef || undefined, label: orderRef || gatewayType.toUpperCase() },
          req,
          message: `${gatewayType.toUpperCase()} payment webhook error${orderRef ? ` for ${orderRef}` : ""}: ${err?.message || "Verification error"}`,
          metadata: { gateway: gatewayType, statusCode },
        }).catch(() => {});
      } catch {}
      if (isRedirect) {
        const isFailureRoute = Boolean(routePath && (routePath[2] === "failure" || routePath[2] === "cancel" || routePath[2] === "cancelled"));
        const isSuccessRoute = Boolean(routePath && routePath[2] === "success");
        return await resolveUnconfirmedRedirect(orderRef, {
          isPendingHint: false,
          isSuccessRoute,
          isFailureRoute,
          isCancelledHint: detectExplicitCancellation(),
          hadWebhookError: true,
        });
      }
      return ApiResponse.error(err.message, err.statusCode || 500);
    }
  }

  static async adminGetAll(req: NextRequest) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff access required");
    }
    const query = OrderValidator.validateAdminGetQuery(req);
    const result = await OrderService.getAllAdmin(query, query.page, query.limit);
    return ApiResponse.paginated(result.items, result.total, query.page, query.limit);
  }

  static async adminGetCounts(req: NextRequest) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff access required");
    }
    const counts = await OrderService.getAdminCounts();
    return ApiResponse.success(counts, "Order counts fetched");
  }

  static async adminSuggest(req: NextRequest) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff access required");
    }
    const { q } = OrderValidator.validateSuggestQuery(req);
    const items = await OrderService.suggestAdmin(q);
    return ApiResponse.success(items, "Order suggestions fetched");
  }

  static async adminExportSalesCsv(req: NextRequest) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "order_manager"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Admin or Order Manager access required to export sales invoices");
    }
    const query = OrderValidator.validateAdminExportSalesCsvQuery(req);
    if (query.format === "csv") {
      const { stream, filename } = await OrderService.exportSalesCsvStream(query);
      return new NextResponse(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const { buffer, filename } = await OrderService.exportSalesXlsx(query);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  static async adminExportCancelledFailedCsv(req: NextRequest) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "order_manager", "customer_care", "customer_support"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff access required to export cancelled or failed orders");
    }
    const query = OrderValidator.validateAdminExportCancelledFailedCsvQuery(req);
    const { stream, filename } = await OrderService.exportCancelledFailedCsvStream(query);
    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  static async adminImportSnapmint(req: NextRequest) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "order_manager"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Admin or Order Manager access required to import Snapmint orders");
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || typeof (file as any).arrayBuffer !== "function") {
      throw new ValidationError("Please upload a Snapmint CSV or Excel (.xlsx) file");
    }

    const uploadedFile = file as File;
    const buffer = Buffer.from(await uploadedFile.arrayBuffer());
    const { parseSnapmintOrdersFile } = await import("../../core/utils/snapmintCsvParser");
    const rows = await parseSnapmintOrdersFile(buffer, uploadedFile.name || "snapmint.csv");

    const result = await OrderService.adminImportSnapmintOrders(rows);
    return ApiResponse.success(
      result,
      result.importedCount > 0
        ? `${result.importedCount} Snapmint order(s) imported successfully`
        : "All uploaded Snapmint orders are already imported",
      200
    );
  }

  static async adminSendWhatsAppConfirm(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowedStaff = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowedStaff.includes(role)) {
      throw new ForbiddenError("Staff order management access required");
    }
    const result = await OrderService.adminSendWhatsAppConfirmation(id);
    return ApiResponse.success(result, "WhatsApp confirmation message sent");
  }

  static async adminSendInvoiceWhatsApp(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowedStaff = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowedStaff.includes(role)) {
      throw new ForbiddenError("Staff order management access required");
    }
    const result = await OrderService.adminSendInvoiceWhatsApp(id);
    return ApiResponse.success(result, "Invoice PDF sent via WhatsApp");
  }

  static async adminReplyWhatsApp(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowedStaff = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowedStaff.includes(role)) {
      throw new ForbiddenError("Staff order management access required");
    }
    const body = await req.json().catch(() => ({}));
    const result = await OrderService.adminReplyWhatsAppMessage(id, String(body?.text || ""));
    return ApiResponse.success(result, "WhatsApp reply sent");
  }

  static async adminGetById(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff access required");
    }
    const order = await OrderService.adminGetOrderById(id);
    return ApiResponse.success(order, "Order details fetched");
  }

  static async adminUpdateStatus(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowedStaff = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowedStaff.includes(role)) {
      throw new ForbiddenError("Staff order management access required");
    }
    const { status } = await OrderValidator.validateAdminUpdateStatus(req);

    if ((role === "customer_care" || role === "customer_support") && status !== "cancelled") {
      throw new ForbiddenError("Customer Care can only cancel orders");
    }

    let prevOrder: any = null;
    try {
      prevOrder = await OrderRepository.findById(id);
    } catch {}
    const updated = await OrderService.adminUpdateStatus(id, status);
    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "ADMIN",
        action: "ORDER_STATUS_UPDATED",
        severity: status === "cancelled" ? "warning" : "info",
        actorUserId: userId,
        resource: { type: "Order", id, label: (updated as any)?.orderNumber || prevOrder?.orderNumber || id },
        changes: { before: { status: prevOrder?.status }, after: { status } },
        req,
        message: `Updated order ${(updated as any)?.orderNumber || id} status from ${prevOrder?.status || "unknown"} to ${status}`,
      });
    } catch {}
    return ApiResponse.success(updated, "Order status updated");
  }

  static async adminDeleteOrder(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    if (role !== "admin" && role !== "super_admin") {
      throw new ForbiddenError("Only Admins can delete orders");
    }
    let prevOrder: any = null;
    try {
      prevOrder = await OrderRepository.findById(id);
    } catch {}
    await OrderService.adminDeleteOrder(id);
    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "ADMIN",
        action: "ORDER_DELETED",
        severity: "critical",
        actorUserId: userId,
        resource: { type: "Order", id, label: prevOrder?.orderNumber || id },
        changes: prevOrder ? { before: { orderNumber: prevOrder.orderNumber, status: prevOrder.status } } : undefined,
        req,
        message: `Deleted order ${prevOrder?.orderNumber || id}`,
      });
    } catch {}
    return ApiResponse.success(null, "Order deleted successfully");
  }

  static async adminGetRefunds(req: NextRequest) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    if (role !== "admin" && role !== "super_admin") {
      throw new ForbiddenError("Only Admins can view refund history logs");
    }
    const query = OrderValidator.validateAdminRefundsQuery(req);
    const result = await OrderService.getAdminRefunds(query);
    return ApiResponse.paginated(result.items, result.totalCount, query.page, query.limit);
  }

  static async adminRefundOrder(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    if (role !== "admin" && role !== "super_admin") {
      throw new ForbiddenError("Only Admins can initiate payment refunds");
    }
    const { amount, reason, restoreStock } = await OrderValidator.validateAdminRefund(req);
    let prevOrder: any = null;
    try {
      prevOrder = await OrderRepository.findById(id);
    } catch {}

    const result = await OrderService.requestRefund(id, amount, reason, {
      restoreStock,
      targetOrderStatus: "refunded",
    });

    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "PAYMENT",
        action: "ORDER_REFUND_INITIATED",
        severity: "critical",
        actorUserId: userId,
        resource: { type: "Order", id, label: prevOrder?.orderNumber || id },
        changes: {
          before: { status: prevOrder?.status },
          after: { paymentStatus: result.status, refundId: result.refundId, amount, reason, restoreStock },
        },
        req,
        message: `Initiated ${result.status === "refunded" ? "full" : "partial"} refund (Ref: ${result.refundId}) for order ${prevOrder?.orderNumber || id}`,
      });
    } catch {}

    return ApiResponse.success(result, "Refund initiated successfully");
  }

  static async adminAddNote(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowedStaff = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowedStaff.includes(role)) {
      throw new ForbiddenError("Staff access required to add order notes");
    }
    const { text } = await OrderValidator.validateAdminAddNote(req);
    const updated = await OrderService.addNote(id, userId, text);
    return ApiResponse.success(updated, "Note added to order");
  }

  static async requestReturn(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const { reason, images, items } = await OrderValidator.validateRequestReturn(req);
    const updated = await OrderService.requestReturn(id, userId, reason, images, items);
    return ApiResponse.success(updated, "Exchange requested successfully");
  }

  static async adminHandleReturn(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "order_manager"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff logistics/admin access required to manage exchanges");
    }
    const data = await OrderValidator.validateAdminHandleReturn(req);
    const updated = await OrderService.adminHandleReturn(id, data.action, data.adminNote, {
      exchangeId: data.exchangeId,
      shippingFee: data.shippingFee,
      reverseCourier: data.reverseCourier,
      reverseAwb: data.reverseAwb,
      reverseTrackingUrl: data.reverseTrackingUrl,
      warehouseId: data.warehouseId,
      triggerCourier: data.triggerCourier,
    });
    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "ADMIN",
        action: `EXCHANGE_${data.action.toUpperCase()}D`,
        severity: "warning",
        actorUserId: userId,
        resource: { type: "OrderExchange", id, label: (updated as any)?.orderNumber || id },
        changes: { after: { action: data.action, shippingFee: data.shippingFee, triggerCourier: data.triggerCourier } },
        req,
        message: `${data.action === "approve" ? "Approved" : "Rejected"} exchange request for order ${(updated as any)?.orderNumber || id}`,
      });
    } catch {}
    return ApiResponse.success(updated, `Exchange ${data.action}d successfully`);
  }

  static async adminExchangePickup(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "order_manager"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff logistics/admin access required");
    }
    const data = await OrderValidator.validateExchangePickup(req);
    const updated = await OrderService.adminExchangePickup(id, data);
    return ApiResponse.success(updated, "Reverse pickup details updated");
  }

  static async adminSubmitExchangeQc(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "order_manager"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff logistics/admin access required to submit QC");
    }
    const data = await OrderValidator.validateExchangeQc(req);
    const updated = await OrderService.adminSubmitExchangeQc(id, userId, data);
    return ApiResponse.success(updated, `Exchange QC marked as ${data.result.toUpperCase()}`);
  }

  static async adminSettleExchangeFee(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "order_manager"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff logistics/admin access required");
    }
    const data = await OrderValidator.validateExchangeFeeStatus(req);
    const updated = await OrderService.adminSettleExchangeFee(id, userId, data);
    return ApiResponse.success(updated, "Exchange shipping fee updated");
  }

  static async initiateExchangeFeePayment(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const data = await OrderValidator.validateExchangeFeePay(req);
    const result = await OrderService.initiateExchangeFeePayment(id, userId, data.paymentMethod, data.exchangeId);
    return ApiResponse.success(result, "Exchange shipping fee payment session initialized");
  }

  static async adminDispatchReplacement(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "order_manager"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff logistics/admin access required to dispatch replacement");
    }
    const data = await OrderValidator.validateExchangeDispatch(req);
    const updated = await OrderService.adminDispatchReplacement(id, userId, data);
    return ApiResponse.success(updated, "Replacement shipment dispatched successfully");
  }

  static async adminCompleteExchange(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowed = ["super_admin", "admin", "logistic", "order_manager"];
    if (!allowed.includes(role)) {
      throw new ForbiddenError("Staff logistics/admin access required");
    }
    const data = await OrderValidator.validateExchangeComplete(req);
    const updated = await OrderService.adminCompleteExchange(id, userId, data.exchangeId);
    return ApiResponse.success(updated, "Exchange marked as completed");
  }

  static async generateInvoice(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const isAdminRequested = req.nextUrl.searchParams.get("admin") === "true";
    let effectiveUserId = userId;
    if (isAdminRequested) {
      const role = await UserService.getRole(userId);
      const allowedStaff = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
      if (!allowedStaff.includes(role)) {
        throw new ForbiddenError("Staff access required");
      }
      effectiveUserId = "admin";
    }

    const invoiceUrl = await OrderService.getInvoiceUrl(id, effectiveUserId);
    return ApiResponse.success({ invoiceUrl }, "Invoice generated successfully");
  }

  static async adminResendInvoiceEmail(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowedStaff = ["super_admin", "admin", "logistic", "customer_care", "order_manager", "customer_support"];
    if (!allowedStaff.includes(role)) {
      throw new ForbiddenError("Staff access required to resend invoice emails");
    }
    const result = await OrderService.resendInvoiceEmail(id);
    return ApiResponse.success(result, `Invoice email sent to ${result.recipientEmail}`);
  }

  static async adminAssignWarehouse(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowedWarehouseStaff = ["super_admin", "admin", "logistic", "order_manager"];
    if (!allowedWarehouseStaff.includes(role)) {
      throw new ForbiddenError("Logistics or Admin access required to assign warehouses");
    }
    const body = await req.json();
    if (!body.warehouseId) {
      throw new ValidationError("warehouseId is required");
    }
    const updated = await OrderService.adminAssignWarehouse(id, body.warehouseId);
    return ApiResponse.success(updated, "Warehouse assigned to order successfully");
  }

  static async adminEditItems(req: NextRequest, id: string) {
    const userId = OrderValidator.extractUserId(req);
    const role = await UserService.getRole(userId);
    const allowedRoles = ["super_admin", "admin", "logistic", "order_manager"];
    if (!allowedRoles.includes(role)) {
      throw new ForbiddenError("Logistics or Admin access required to edit order items");
    }

    const data = await OrderValidator.validateAdminEditItems(req);
    let prevOrder: any = null;
    try {
      prevOrder = await OrderRepository.findById(id);
    } catch {}

    const updated = await OrderService.adminEditOrderItems(id, userId, data);

    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "ADMIN",
        action: "ORDER_ITEMS_EDITED",
        severity: "warning",
        actorUserId: userId,
        resource: {
          type: "Order",
          id,
          label: (updated as any)?.orderNumber || prevOrder?.orderNumber || id,
        },
        changes: {
          before: prevOrder
            ? {
                items: (prevOrder.items || []).map((i: any) => ({
                  productId: i.productId,
                  variantId: i.variantId,
                  sku: i.sku,
                  quantity: i.quantity,
                  unitPrice: i.unitPrice,
                })),
                total: prevOrder.pricing?.total,
              }
            : undefined,
          after: {
            items: (updated?.items || []).map((i: any) => ({
              productId: i.productId,
              variantId: i.variantId,
              sku: i.sku,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
            })),
            total: updated?.pricing?.total,
            reason: data.reason,
          },
        },
        req,
        message: `Edited items for order ${(updated as any)?.orderNumber || id} (Total: ₹${prevOrder?.pricing?.total ?? "?"} → ₹${updated?.pricing?.total ?? "?"})`,
      });
    } catch {}

    return ApiResponse.success(updated, "Order items updated successfully");
  }

  static async reportClientError(req: NextRequest) {
    const data = await OrderValidator.validateClientError(req);
    let userId: string | undefined;
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      userId = extractUserFromAuth(req);
    } catch {
      userId = undefined;
    }

    const methodLabel = data.paymentMethod ? data.paymentMethod.toUpperCase() : "CHECKOUT";
    const orderLabel = data.orderNumber ? ` for ${data.orderNumber}` : "";

    logger.warn(
      {
        event: "checkout.client_error",
        step: data.step,
        paymentMethod: data.paymentMethod,
        orderNumber: data.orderNumber,
        statusCode: data.statusCode,
        device: data.device,
        userId,
        error: data.errorMessage,
      },
      `Checkout client error (${data.step}/${methodLabel})${orderLabel}: ${data.errorMessage}`
    );

    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      void AuditLogService.record({
        category: "PAYMENT",
        action: "CHECKOUT_CLIENT_ERROR",
        severity: "warning",
        status: "failure",
        actorUserId: userId,
        resource: {
          type: "Payment",
          id: data.orderNumber || data.step,
          label: data.orderNumber || methodLabel,
        },
        req,
        message: `Customer checkout failed at ${data.step} (${methodLabel})${orderLabel}: ${data.errorMessage}`,
        metadata: {
          step: data.step,
          paymentMethod: data.paymentMethod,
          statusCode: data.statusCode,
          device: data.device,
          errorMessage: data.errorMessage,
        },
      }).catch(() => {});
    } catch {}

    return ApiResponse.success({ recorded: true }, "Client checkout error recorded");
  }

  static async adminEdgistifyPush(req: NextRequest, id: string) {
    OrderValidator.extractAdminId(req);
    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const result = await EdgistifyService.pushOrder(id, { trigger: "manual" });
    return ApiResponse.success(result, result.message);
  }

  static async adminEdgistifyCancel(req: NextRequest, id: string) {
    OrderValidator.extractAdminId(req);
    const { reason, lines } = await OrderValidator.validateEdgistifyCancelOrReturn(req, "cancel");
    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const result = await EdgistifyService.cancelOrder(id, lines, reason, { throwOnReject: true });
    return ApiResponse.success(result, result.message);
  }

  static async adminEdgistifyReturn(req: NextRequest, id: string) {
    OrderValidator.extractAdminId(req);
    const { reason, lines } = await OrderValidator.validateEdgistifyCancelOrReturn(req, "return");
    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const result = await EdgistifyService.returnOrder(id, lines, reason, { throwOnReject: true });
    return ApiResponse.success(result, result.message);
  }

  static async adminEdgistifyReplacement(req: NextRequest, id: string) {
    OrderValidator.extractAdminId(req);
    const { items } = await OrderValidator.validateEdgistifyReplacement(req);
    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const result = await EdgistifyService.createReplacementOrder(id, items, { throwOnReject: true });
    return ApiResponse.success(result, result.message, 201);
  }

  static async adminEdgistifySettlementExport(req: NextRequest) {
    OrderValidator.extractAdminId(req);
    const fromDate = req.nextUrl?.searchParams?.get("fromDate") || undefined;
    const toDate = req.nextUrl?.searchParams?.get("toDate") || undefined;
    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const { buffer, filename } = await EdgistifyService.exportSettlementXlsx({ fromDate, toDate });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  static async edgistifyInboundOrderStatusWebhook(req: NextRequest) {
    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    EdgistifyService.verifyInboundWebhookAuth({
      apiKey: req.headers.get("x-edgistify-api-key"),
      authorization: req.headers.get("authorization"),
    });
    const payload = await OrderValidator.validateEdgistifyInboundOrderStatus(req);
    const result = await EdgistifyService.handleInboundOrderStatusUpdate(payload);
    return ApiResponse.success(
      result,
      result.duplicate ? "Duplicate status update ignored" : "Order status updated successfully"
    );
  }

  static async edgistifyInboundInventoryWebhook(req: NextRequest) {
    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    EdgistifyService.verifyInboundWebhookAuth({
      apiKey: req.headers.get("x-edgistify-api-key"),
      authorization: req.headers.get("authorization"),
    });
    const items = await OrderValidator.validateEdgistifyInboundInventory(req);
    const result = await EdgistifyService.handleInboundInventoryUpdate(items);
    return ApiResponse.success(result, "Inventory update processed");
  }
}
