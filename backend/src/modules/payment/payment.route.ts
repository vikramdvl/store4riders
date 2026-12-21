import { NextRequest } from "next/server";
import { PaymentController } from "./payment.controller";
import { ApiResponse } from "../../core/response/ApiResponse";
import { extractUserFromAuth } from "../../core/middlewares/auth";

/**
 * @swagger
 * tags:
 *   name: Payments
 *   description: Payment management and webhooks
 */
export async function paymentRouter(req: NextRequest, routePath: string) {
  const method = req.method;
  const cleanPath = String(routePath || "").replace(/^\/+/, "");

  // Pattern: POST /api/v1/payments/webhook/:gateway
  if (method === "POST" && cleanPath.startsWith("webhook/")) {
    const gateway = cleanPath.split("/")[1];
    if (!gateway) return ApiResponse.error("Gateway required", 400);
    return PaymentController.handleWebhook(req, { params: { gateway } });
  }

  // Pattern: GET /api/v1/payments/snapmint/plans (Public EMI plans — v20250722 §9)
  if (method === "GET" && cleanPath === "snapmint/plans") {
    return PaymentController.getSnapmintPlans();
  }

  // Pattern: POST /api/v1/payments/snapmint/visibility (Eligibility check — v20250722 §8)
  if (method === "POST" && cleanPath === "snapmint/visibility") {
    return PaymentController.checkSnapmintVisibility(req);
  }

  // Pattern: GET /api/v1/payments/snapmint/refund-status (Admin/Staff refund status — v20250722 §6.4)
  if (method === "GET" && cleanPath === "snapmint/refund-status") {
    return PaymentController.getSnapmintRefundStatus(req);
  }

  // Pattern: GET /api/v1/payments/:id (Authenticated owner or staff only)
  if (method === "GET" && cleanPath.length > 0) {
    extractUserFromAuth(req);
    const id = cleanPath.split("/")[0];
    if (id) {
      return PaymentController.getPaymentStatus(req, { params: { id } });
    }
  }

  return ApiResponse.error("Method Not Allowed in Payment Router", 405);
}
