import { NextRequest } from "next/server";
import { AppError } from "../../core/errors/AppError";
import { ShippingController } from "./shipping.controller";
import { extractUserFromAuth } from "../../core/middlewares/auth";
import { checkPermission } from "../../core/middlewares/permission";
import { PermissionAction } from "../../core/config/permissions";
import { UserService } from "../user/user.service";
import {
  checkShippingRatesRateLimit,
  checkShippingServiceabilityRateLimit,
  resolveRateLimitKey,
} from "../../core/middlewares/rateLimiter";
import { getClientIp } from "../../core/utils/clientIp";

/**
 * @swagger
 * tags:
 *   name: Shipping
 *   description: Core Shipping Orchestration (Shiprocket, Delhivery, Xpressbees, Manual)
 * /api/v1/shipments/admin/push-shiprocket:
 *   post:
 *     summary: Push an order to Shiprocket with optional parcel weight and LxBxH overrides (Admin)
 *     tags: [Shipping]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [orderId]
 *             properties:
 *               orderId: { type: string }
 *               warehouseId: { type: string }
 *               weightKg: { type: number }
 *               length: { type: number }
 *               breadth: { type: number }
 *               height: { type: number }
 *               autoAssignAwb: { type: boolean }
 *               recipientPhone: { type: string }
 *               recipientEmail: { type: string }
 *     responses:
 *       200:
 *         description: Shipment pushed to Shiprocket
 * /api/v1/shipments/admin/link-shiprocket:
 *   post:
 *     summary: Discover or manually link an externally-created Shiprocket shipment to an order (Admin)
 *     tags: [Shipping]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [orderId]
 *             properties:
 *               orderId: { type: string }
 *               shiprocketOrderId: { type: string }
 *               shipmentId: { type: string }
 *               awb: { type: string }
 *               warehouseId: { type: string }
 *     responses:
 *       200:
 *         description: Shiprocket shipment linked to order
 * /api/v1/shipments/admin/direct:
 *   post:
 *     summary: Create direct Delhivery or Xpressbees shipment using catalog specs or custom LxBxH (Admin)
 *     tags: [Shipping]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [orderId, provider, warehouseId]
 *             properties:
 *               orderId: { type: string }
 *               provider: { type: string, enum: [delhivery, xpressbees] }
 *               warehouseId: { type: string }
 *               weightKg: { type: number }
 *               length: { type: number }
 *               breadth: { type: number }
 *               height: { type: number }
 *               recipientPhone: { type: string }
 *               recipientEmail: { type: string }
 *     responses:
 *       201:
 *         description: Direct shipment created
 * /api/v1/shipments/admin:
 *   get:
 *     summary: List paginated shipments with optional filters (Admin)
 *     tags: [Shipping]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 10 }
 *       - in: query
 *         name: provider
 *         schema: { type: string }
 *       - in: query
 *         name: status
 *         schema: { type: string }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Paginated shipments list
 * /api/v1/shipments/admin/{id}/pickup:
 *   post:
 *     summary: Request courier pickup for a shipment (Admin)
 *     tags: [Shipping]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Pickup requested
 * /api/v1/shipments/admin/{id}/cancel:
 *   post:
 *     summary: Cancel a pre-pickup shipment with the courier and mark order ready for re-dispatch (Admin)
 *     tags: [Shipping]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               reason: { type: string }
 *               forceLocal: { type: boolean, description: "Release pre-pickup shipment locally when courier rejects cancellation (e.g. Out for Pickup) so order can be re-shipped from another warehouse" }
 *     responses:
 *       200:
 *         description: Shipment cancelled successfully
 * /api/v1/shipments/webhooks/courier:
 *   post:
 *     summary: Shiprocket/Courier webhook callback (keyword-safe URL alias)
 *     tags: [Shipping]
 *     responses:
 *       200:
 *         description: Webhook processed successfully
 * /api/v1/shipments/webhooks/{provider}:
 *   post:
 *     summary: Courier tracking & warehouse webhook callback (shiprocket, delhivery, xpressbees)
 *     tags: [Shipping]
 *     parameters:
 *       - in: path
 *         name: provider
 *         required: true
 *         schema: { type: string, enum: [courier, shiprocket, delhivery, xpressbees] }
 *     responses:
 *       200:
 *         description: Webhook processed successfully
 */
const WEBHOOK_PROVIDER_ALIASES: Record<string, string> = {
  courier: "shiprocket",
  "courier-events": "shiprocket",
  logistics: "shiprocket",
};

export async function shippingRouter(req: NextRequest, routePath: string[]) {
  const method = req.method;

  // ---------------------------------------------------------------------------
  // 1. PUBLIC ROUTES (No Auth Required)
  // ---------------------------------------------------------------------------

  // Webhooks from Providers: POST/GET /api/v1/shipments/webhooks/:provider (or /shipping/webhooks/:provider)
  // Includes keyword-safe 'courier' alias for Shiprocket dashboards that block 'shiprocket'/'sr' in URLs.
  if (routePath[0] === "webhooks" && routePath.length === 2) {
    const rawProvider = String(routePath[1] || "").trim().toLowerCase();
    const provider = WEBHOOK_PROVIDER_ALIASES[rawProvider] || rawProvider;
    if (method === "GET") {
      return await ShippingController.handleWebhookHealth(req, provider);
    }
    if (method === "POST") {
      return await ShippingController.handleWebhook(req, provider);
    }
  }

  // Pincode Serviceability Check: POST /api/v1/shipping/serviceability
  if (method === "POST" && routePath.length === 1 && routePath[0] === "serviceability") {
    const key = resolveRateLimitKey(req, getClientIp(req));
    await checkShippingServiceabilityRateLimit(key);
    return await ShippingController.checkServiceability(req);
  }

  // Live Shipping Rates: POST /api/v1/shipping/rates
  if (method === "POST" && routePath.length === 1 && routePath[0] === "rates") {
    const key = resolveRateLimitKey(req, getClientIp(req));
    await checkShippingRatesRateLimit(key);
    return await ShippingController.calculateRates(req);
  }

  // ---------------------------------------------------------------------------
  // 2. AUTHENTICATED USER ROUTES (Customer or Admin)
  // ---------------------------------------------------------------------------
  const userId = extractUserFromAuth(req);

  // Customer Tracking: GET /api/v1/shipping/order/:orderId or /shipments/order/:orderId
  if (method === "GET" && routePath.length === 2 && routePath[0] === "order") {
    const orderId = routePath[1];
    return await ShippingController.getShipmentsByOrderId(req, orderId, userId);
  }

  // ---------------------------------------------------------------------------
  // 3. ADMIN ONLY ROUTES (Strict Permission Enforcement)
  // ---------------------------------------------------------------------------
  await checkPermission(userId, PermissionAction.MANAGE_ORDERS, UserService.getRole);

  // POST /api/v1/shipments/admin/push-shiprocket
  if (method === "POST" && routePath.length === 2 && routePath[0] === "admin" && routePath[1] === "push-shiprocket") {
    return await ShippingController.pushOrderToShiprocket(req);
  }

  // POST /api/v1/shipments/admin/link-shiprocket
  if (method === "POST" && routePath.length === 2 && routePath[0] === "admin" && routePath[1] === "link-shiprocket") {
    return await ShippingController.linkShiprocketShipment(req);
  }

  // POST /api/v1/shipments/admin/direct
  if (method === "POST" && routePath.length === 2 && routePath[0] === "admin" && routePath[1] === "direct") {
    return await ShippingController.createDirectShipment(req);
  }

  // POST /api/v1/shipments/admin/manual
  if (method === "POST" && routePath.length === 2 && routePath[0] === "admin" && routePath[1] === "manual") {
    return await ShippingController.createManualShipment(req);
  }

  // POST /api/v1/shipments/admin (General creation from fulfillment panel)
  if (method === "POST" && routePath.length === 1 && routePath[0] === "admin") {
    const body = await req.clone().json().catch(() => ({}));
    if (body.provider === "shiprocket") {
      return await ShippingController.pushOrderToShiprocket(req);
    } else if (body.provider === "manual") {
      return await ShippingController.createManualShipment(req);
    } else {
      return await ShippingController.createDirectShipment(req);
    }
  }

  // GET /api/v1/shipments/admin (List shipments)
  if (method === "GET" && routePath.length === 1 && routePath[0] === "admin") {
    return await ShippingController.getAdminShipments(req);
  }

  // GET /api/v1/shipments/admin/:id
  if (method === "GET" && routePath.length === 2 && routePath[0] === "admin") {
    return await ShippingController.getShipmentById(req, routePath[1]);
  }

  // POST /api/v1/shipments/admin/:id/sync
  if (method === "POST" && routePath.length === 3 && routePath[0] === "admin" && routePath[2] === "sync") {
    return await ShippingController.syncTracking(req, routePath[1]);
  }

  // POST /api/v1/shipments/admin/:id/pickup
  if (method === "POST" && routePath.length === 3 && routePath[0] === "admin" && routePath[2] === "pickup") {
    return await ShippingController.requestPickup(req, routePath[1]);
  }

  // POST /api/v1/shipments/admin/:id/cancel
  if (method === "POST" && routePath.length === 3 && routePath[0] === "admin" && routePath[2] === "cancel") {
    return await ShippingController.cancelShipment(req, routePath[1]);
  }

  // Settings Toggles: GET / PUT /api/v1/shipping/settings
  if (routePath[0] === "settings" && routePath.length === 1) {
    if (method === "GET") return await ShippingController.getSettings(req);
    if (method === "PUT") return await ShippingController.updateSettings(req);
  }

  throw new AppError(`Route not found: ${method} /api/v1/shipping/${routePath.join("/")}`, 404);
}
