import { NextRequest } from "next/server";
import { ApiResponse } from "../../core/response/ApiResponse";
import { ShipmentService } from "./shipment.service";
import { ShippingSettingsModel } from "./models/shipping-settings.model";
import { ShippingProviderFactory } from "../../core/shipping/ShippingProviderFactory";
import { AppError } from "../../core/errors/AppError";
import { logger } from "../../core/utils/logger";

export class ShippingController {
  // -------------------------------------------------------------------------
  // 1. ADMIN DISPATCH ACTIONS
  // -------------------------------------------------------------------------

  /**
   * Action 1: Push Order to Shiprocket (Option B)
   * Admin fulfills and selects warehouse inside Shiprocket Dashboard.
   */
  static async pushOrderToShiprocket(req: NextRequest) {
    const body = await req.json();
    if (!body.orderId) {
      throw new AppError("orderId is required", 400);
    }
    let actorUserId: string | undefined;
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      actorUserId = extractUserFromAuth(req);
    } catch {}
    try {
      const result = await ShipmentService.pushOrderToShiprocket({
        orderId: body.orderId,
        warehouseId: body.warehouseId,
        weightKg:
          body.weightKg !== undefined && body.weightKg !== null
            ? Number(body.weightKg)
            : body.weight !== undefined && body.weight !== null
            ? Number(body.weight)
            : undefined,
        length: body.length !== undefined && body.length !== null ? Number(body.length) : undefined,
        breadth: body.breadth !== undefined && body.breadth !== null ? Number(body.breadth) : undefined,
        height: body.height !== undefined && body.height !== null ? Number(body.height) : undefined,
        autoAssignAwb: Boolean(body.autoAssignAwb),
        recipientPhone: body.recipientPhone || body.phone,
        recipientEmail: body.recipientEmail || body.email,
      });
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "SHIPPING",
        action: "SHIPMENT_CREATED_SHIPROCKET",
        severity: "info",
        actorUserId,
        resource: { type: "Shipment", id: String(body.orderId), label: result.shipment?.awb || String(body.orderId) },
        req,
        message: `Pushed order ${body.orderId} to Shiprocket (${result.message})`,
      });
      try {
        const { adminEventHub } = await import("../../core/events/adminEventHub");
        adminEventHub.publish("SHIPMENT_CREATED", {
          orderId: String(body.orderId),
          provider: "shiprocket",
          awb: result.shipment?.awb,
        });
        adminEventHub.publish("ORDER_STATUS_CHANGED", {
          orderId: String(body.orderId),
          status: "packed",
        });
      } catch {}
      return ApiResponse.success(result.shipment, result.message, 200);
    } catch (err: any) {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "SHIPPING",
        action: "SHIPMENT_FAILED_SHIPROCKET",
        severity: "warning",
        status: "failure",
        actorUserId,
        resource: { type: "Shipment", id: String(body.orderId), label: String(body.orderId) },
        req,
        message: `Shiprocket dispatch failed for order ${body.orderId}: ${err?.message || "Courier error"}`,
      });
      throw err;
    }
  }

  /**
   * Action 2: Direct Carrier Shipment (Failover / Alternative)
   * Dispatches directly via Delhivery or Xpressbees with chosen warehouse.
   */
  static async createDirectShipment(req: NextRequest) {
    const body = await req.json();
    if (!body.orderId || !body.provider || !body.warehouseId) {
      throw new AppError("orderId, provider, and warehouseId are required", 400);
    }
    let actorUserId: string | undefined;
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      actorUserId = extractUserFromAuth(req);
    } catch {}
    try {
      const result = await ShipmentService.createDirectShipment({
        orderId: body.orderId,
        provider: body.provider,
        warehouseId: body.warehouseId,
        weightKg: body.weightKg !== undefined ? Number(body.weightKg) : (body.weight !== undefined ? Number(body.weight) : undefined),
        length: body.length !== undefined && body.length !== null ? Number(body.length) : undefined,
        breadth: body.breadth !== undefined && body.breadth !== null ? Number(body.breadth) : undefined,
        height: body.height !== undefined && body.height !== null ? Number(body.height) : undefined,
        recipientPhone: body.recipientPhone || body.phone,
        recipientEmail: body.recipientEmail || body.email,
      });
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "SHIPPING",
        action: "SHIPMENT_CREATED_DIRECT",
        severity: "info",
        actorUserId,
        resource: { type: "Shipment", id: String(body.orderId), label: result.shipment?.awb || String(body.orderId) },
        req,
        message: `Created ${String(body.provider).toUpperCase()} shipment for order ${body.orderId}`,
      });
      try {
        const { adminEventHub } = await import("../../core/events/adminEventHub");
        adminEventHub.publish("SHIPMENT_CREATED", {
          orderId: String(body.orderId),
          provider: String(body.provider).toLowerCase(),
          awb: result.shipment?.awb,
        });
        adminEventHub.publish("ORDER_STATUS_CHANGED", {
          orderId: String(body.orderId),
          status: result.shipment?.awb ? "shipped" : "packed",
        });
      } catch {}
      return ApiResponse.success(result.shipment, result.message, 201);
    } catch (err: any) {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "SHIPPING",
        action: "SHIPMENT_FAILED_DIRECT",
        severity: "warning",
        status: "failure",
        actorUserId,
        resource: { type: "Shipment", id: String(body.orderId), label: String(body.orderId) },
        req,
        message: `${String(body.provider).toUpperCase()} shipment failed for order ${body.orderId}: ${err?.message || "Courier error"}`,
      });
      throw err;
    }
  }

  /**
   * Action 3: Manual AWB Entry (Emergency / Offline Franchise)
   */
  static async createManualShipment(req: NextRequest) {
    const body = await req.json();
    if (!body.orderId || !body.courierName || !body.awb) {
      throw new AppError("orderId, courierName, and awb are required", 400);
    }
    const result = await ShipmentService.createManualShipment({
      orderId: body.orderId,
      courierName: body.courierName,
      awb: body.awb,
      trackingUrl: body.trackingUrl,
    });
    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("SHIPMENT_CREATED", {
        orderId: String(body.orderId),
        provider: "manual",
        awb: result.shipment?.awb,
      });
      adminEventHub.publish("ORDER_STATUS_CHANGED", {
        orderId: String(body.orderId),
        status: "shipped",
      });
    } catch {}
    return ApiResponse.success(result.shipment, result.message, 201);
  }

  /**
   * Action 4: Discover or manually link an externally-created Shiprocket shipment
   */
  static async linkShiprocketShipment(req: NextRequest) {
    const { ShipmentValidator } = await import("./shipment.validator");
    const payload = await ShipmentValidator.validateLinkShiprocket(req);
    let actorUserId: string | undefined;
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      actorUserId = extractUserFromAuth(req);
    } catch {}

    const result = await ShipmentService.linkShiprocketShipment(payload);

    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "SHIPPING",
        action: "SHIPMENT_LINKED_SHIPROCKET",
        severity: "info",
        actorUserId,
        resource: {
          type: "Shipment",
          id: String(result.shipment?._id || payload.orderId),
          label: result.shipment?.awb || String(payload.orderId),
        },
        req,
        message: `Linked Shiprocket shipment to order ${payload.orderId} (${result.message})`,
      });
    } catch {}

    return ApiResponse.success(result.shipment, result.message, 200);
  }

  // -------------------------------------------------------------------------
  // 2. QUERY SHIPMENTS
  // -------------------------------------------------------------------------

  /**
   * Customer / Order tracking view
   */
  static async getShipmentsByOrderId(req: NextRequest, orderId: string, requesterUserId?: string) {
    let resolvedUserId = requesterUserId;
    if (!resolvedUserId) {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      resolvedUserId = extractUserFromAuth(req);
    }
    const shipments = await ShipmentService.getShipmentsByOrderId(orderId, resolvedUserId);
    return ApiResponse.success(shipments, "Shipments retrieved");
  }

  /**
   * Paginated shipments table for Admin Dashboard
   */
  static async getAdminShipments(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "10", 10);
    const provider = searchParams.get("provider");
    const status = searchParams.get("status");
    const search = searchParams.get("search");

    const query: any = {};
    if (provider) query.provider = provider;
    if (status) query.status = status.toUpperCase();
    if (search) {
      query.$or = [
        { awb: { $regex: search, $options: "i" } },
        { providerOrderId: { $regex: search, $options: "i" } },
      ];
    }

    const { items, total } = await ShipmentService.getPaginatedShipments(query, page, limit);
    return ApiResponse.paginated(items, total, page, limit);
  }

  /**
   * Single shipment view
   */
  static async getShipmentById(req: NextRequest, id: string) {
    const shipment = await ShipmentService.getShipmentById(id);
    return ApiResponse.success(shipment, "Shipment retrieved");
  }

  /**
   * Sync tracking with courier partner
   */
  static async syncTracking(req: NextRequest, id: string) {
    const shipment = await ShipmentService.syncTracking(id);
    return ApiResponse.success(shipment, "Tracking synchronized");
  }

  /**
   * Request pickup
   */
  static async requestPickup(req: NextRequest, id: string) {
    const result = await ShipmentService.requestPickup(id);
    return ApiResponse.success(result, "Pickup requested");
  }

  /**
   * Cancel a pre-pickup shipment and revert order so it can be re-shipped from another warehouse
   */
  static async cancelShipment(req: NextRequest, id: string) {
    const { ShipmentValidator } = await import("./shipment.validator");
    const { reason, forceLocal } = await ShipmentValidator.validateCancel(req);
    let actorUserId: string | undefined;
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      actorUserId = extractUserFromAuth(req);
    } catch {}

    const result = await ShipmentService.cancelShipment(id, reason, { forceLocal });

    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "SHIPPING",
        action: forceLocal ? "SHIPMENT_FORCE_CANCELLED_LOCALLY" : "SHIPMENT_CANCELLED",
        severity: forceLocal ? "warning" : "info",
        actorUserId,
        resource: {
          type: "Shipment",
          id: String(result.shipment?._id || id),
          label: result.shipment?.awb || String(result.shipment?.orderId || id),
        },
        req,
        message: `${forceLocal ? "Force-cancelled shipment locally (re-route)" : "Cancelled shipment"} ${id}${reason ? ` (${reason})` : ""}`,
      });
    } catch {}

    return ApiResponse.success(result.shipment, result.message, 200);
  }

  // -------------------------------------------------------------------------
  // 3. RATES & SERVICEABILITY
  // -------------------------------------------------------------------------

  static async calculateRates(req: NextRequest) {
    const body = await req.json();
    const provider = body.provider || "shiprocket";
    const providerInstance = ShippingProviderFactory.create(provider);

    const rates = await providerInstance.getRates({
      warehouseId: body.warehouseId,
      deliveryPincode: body.deliveryPincode || body.pincode,
      weightKg: Number(body.weightKg || 0.5),
      isCod: Boolean(body.isCod),
      length: body.length ? Number(body.length) : undefined,
      breadth: body.breadth ? Number(body.breadth) : undefined,
      height: body.height ? Number(body.height) : undefined,
    });

    return ApiResponse.success(rates, "Rates fetched successfully");
  }

  static async checkServiceability(req: NextRequest) {
    const body = await req.json();
    const result = await ShipmentService.checkServiceability(
      body.deliveryPincode || body.pincode,
      body.weightKg || 0.5,
      Boolean(body.isCod)
    );
    return ApiResponse.success(result, "Serviceability fetched successfully");
  }

  // -------------------------------------------------------------------------
  // 4. ADMIN SETTINGS
  // -------------------------------------------------------------------------

  static async getSettings(req: NextRequest) {
    let settings = await ShippingSettingsModel.findOne();
    if (!settings) {
      settings = await ShippingSettingsModel.create({
        providers: [
          { providerName: "shiprocket", isActive: true, priority: 1 },
          { providerName: "delhivery", isActive: true, priority: 2 },
          { providerName: "xpressbees", isActive: true, priority: 3 },
        ],
        globalShippingPause: false,
      });
    }
    return ApiResponse.success(settings, "Shipping settings fetched");
  }

  static async updateSettings(req: NextRequest) {
    const body = await req.json();
    let settings = await ShippingSettingsModel.findOne();
    if (!settings) {
      settings = new ShippingSettingsModel(body);
    } else {
      if (body.providers) settings.providers = body.providers;
      if (body.defaultStrategy) settings.defaultStrategy = body.defaultStrategy;
      if (body.globalShippingPause !== undefined) settings.globalShippingPause = body.globalShippingPause;
    }
    await settings.save();
    return ApiResponse.success(settings, "Shipping settings updated successfully");
  }

  // -------------------------------------------------------------------------
  // 5. WEBHOOK ENTRY POINT
  // -------------------------------------------------------------------------

  static async handleWebhookHealth(_req: NextRequest, provider: string) {
    return ApiResponse.success({ provider, active: true }, "Courier webhook endpoint active");
  }

  static async handleWebhook(req: NextRequest, provider: string) {
    const startedAt = Date.now();
    const rawBody = await req.text();
    let payload: any = {};
    const trimmed = rawBody.trim();
    if (trimmed) {
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          payload = JSON.parse(trimmed);
        } catch {
          payload = {};
        }
      } else if (trimmed.includes("=")) {
        const params = new URLSearchParams(trimmed);
        payload = Object.fromEntries(params.entries());
      }
    }

    const headers: Record<string, string> = {};
    req.headers.forEach((val, key) => {
      headers[key.toLowerCase()] = val;
    });

    const awbHint = String(
      payload?.awb || payload?.awb_code || payload?.waybill || payload?.Shipment?.AWB || ""
    ).trim();

    try {
      await ShipmentService.handleWebhook(provider, payload, headers, rawBody);
      logger.info(
        {
          event: "shipping.webhook.processed",
          provider,
          awb: awbHint || undefined,
          durationMs: Date.now() - startedAt,
        },
        `Processed ${provider.toUpperCase()} shipping webhook${awbHint ? ` (AWB: ${awbHint})` : ""}`
      );
      return ApiResponse.success({}, "Webhook processed successfully");
    } catch (err: any) {
      const statusCode = err?.statusCode || 500;
      const logPayload = {
        event: "shipping.webhook.failed",
        provider,
        awb: awbHint || undefined,
        statusCode,
        durationMs: Date.now() - startedAt,
        error: err?.message || "Shipping webhook error",
      };
      if (statusCode >= 500) {
        logger.error(logPayload, `${provider.toUpperCase()} shipping webhook error: ${err?.message}`);
      } else {
        logger.warn(logPayload, `${provider.toUpperCase()} shipping webhook rejected: ${err?.message}`);
      }
      try {
        const { AuditLogService } = await import("../audit-log/audit-log.service");
        void AuditLogService.record({
          category: "SHIPPING",
          action: "SHIPPING_WEBHOOK_ERROR",
          severity: statusCode >= 500 ? "critical" : "warning",
          status: "failure",
          resource: {
            type: "Shipment",
            id: awbHint || provider,
            label: awbHint || provider.toUpperCase(),
          },
          req,
          message: `${provider.toUpperCase()} shipping webhook failed${awbHint ? ` (AWB: ${awbHint})` : ""}: ${err?.message || "Invalid webhook"}`,
          metadata: { provider, statusCode, awb: awbHint || undefined },
        }).catch(() => {});
      } catch {}
      throw err;
    }
  }
}
