import { NextRequest } from "next/server";
import { PaymentService } from "./payment.service";
import { ApiResponse } from "../../core/response/ApiResponse";
import { logger } from "../../core/utils/logger";

export class PaymentController {
  
  static async handleWebhook(req: NextRequest, { params }: { params: { gateway: string } }) {
    const gateway = params.gateway;
    const startedAt = Date.now();
    
    // Read raw body for validation
    const rawBody = await req.text();
    const headers: Record<string, string> = {};
    req.headers.forEach((val, key) => { headers[key.toLowerCase()] = val; });

    logger.info(
      { event: "payment.webhook.received", gateway, bodyBytes: rawBody.length },
      `Payment webhook received for ${gateway}`
    );

    try {
      await PaymentService.processWebhook(gateway, rawBody, "", headers);
      logger.info(
        { event: "payment.webhook.succeeded", gateway, durationMs: Date.now() - startedAt },
        `Payment webhook processed for ${gateway}`
      );
      return ApiResponse.success(null, "Webhook processed successfully");
    } catch (err: any) {
      const statusCode = err?.statusCode || 500;
      const logPayload = {
        event: "payment.webhook.failed",
        gateway,
        statusCode,
        durationMs: Date.now() - startedAt,
        error: err?.message || "Unknown webhook error",
      };
      if (statusCode >= 500) {
        logger.error(logPayload, `Payment webhook error for ${gateway}: ${err?.message}`);
      } else {
        logger.warn(logPayload, `Payment webhook rejected for ${gateway}: ${err?.message}`);
      }
      return ApiResponse.error(err.message, statusCode);
    }
  }

  static async getPaymentStatus(req: NextRequest, { params }: { params: { id: string } }) {
    const paymentId = params.id;
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      const userId = extractUserFromAuth(req);
      const status = await PaymentService.getPaymentStatus(paymentId, userId);
      return ApiResponse.success(status, "Payment status fetched");
    } catch (err: any) {
      const statusCode = err?.statusCode || 500;
      if (statusCode >= 500) {
        logger.error(
          { event: "payment.status.error", paymentId, statusCode, error: err?.message },
          `Failed fetching payment status for ${paymentId}`
        );
      }
      return ApiResponse.error(err.message, statusCode);
    }
  }

  static async getSnapmintPlans() {
    try {
      const { SnapmintGateway } = await import("../../core/payments/SnapmintGateway");
      const gateway = new SnapmintGateway();
      const plans = await gateway.getMerchantPlans();
      return ApiResponse.success(plans, "Snapmint EMI plans fetched");
    } catch (err: any) {
      const statusCode = err?.statusCode || 500;
      return ApiResponse.error(err?.message || "Failed to fetch Snapmint EMI plans", statusCode);
    }
  }

  static async checkSnapmintVisibility(req: NextRequest) {
    try {
      const { z } = await import("zod");
      const schema = z.object({
        mobile: z.string().min(10).max(15),
        orderValue: z.number().positive(),
        fullName: z.string().min(1).max(120),
        email: z.string().email().max(200),
        shippingZip: z.string().min(6).max(10),
        shippingAddressLine1: z.string().min(1).max(300),
        shippingAddressLine2: z.string().max(300).optional(),
        shippingCity: z.string().min(1).max(100),
        shippingState: z.string().min(1).max(100),
      });
      const body = schema.parse(await req.json());
      const { SnapmintGateway } = await import("../../core/payments/SnapmintGateway");
      const gateway = new SnapmintGateway();
      const result = await gateway.checkVisibility(body);
      return ApiResponse.success(result, "Snapmint visibility checked");
    } catch (err: any) {
      const statusCode = err?.name === "ZodError" ? 400 : err?.statusCode || 500;
      return ApiResponse.error(
        err?.name === "ZodError" ? "Invalid visibility check payload" : err?.message || "Visibility check failed",
        statusCode
      );
    }
  }

  static async getSnapmintRefundStatus(req: NextRequest) {
    try {
      const { extractAdminFromAuth } = await import("../../core/middlewares/auth");
      extractAdminFromAuth(req);
      const { searchParams } = new URL(req.url);
      const orderId = searchParams.get("orderId") || searchParams.get("order_id") || undefined;
      const refundId = searchParams.get("refundId") || searchParams.get("refund_id") || undefined;
      const merchantRefundId =
        searchParams.get("merchantRefundId") || searchParams.get("merchant_refund_id") || undefined;
      const { SnapmintGateway } = await import("../../core/payments/SnapmintGateway");
      const gateway = new SnapmintGateway();
      const result = await gateway.getRefundStatus({ orderId, refundId, merchantRefundId });
      return ApiResponse.success(result, "Snapmint refund status fetched");
    } catch (err: any) {
      const statusCode = err?.statusCode || 500;
      return ApiResponse.error(err?.message || "Failed to fetch Snapmint refund status", statusCode);
    }
  }
}
