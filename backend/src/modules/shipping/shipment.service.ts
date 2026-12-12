import crypto from "crypto";
import mongoose from "mongoose";
import { AppError, NotFoundError, ValidationError } from "../../core/errors/AppError";
import { ShipmentModel, ensureShipmentPartialIndexes } from "./shipment.model";
import { ShippingWebhookEventModel } from "./models/shipping-webhook-event.model";
import { ShipmentRepository } from "./shipment.repository";
import { OrderModel } from "../order/order.model";
import { PaymentModel } from "../payment/payment.model";
import { ProductModel } from "../product/product.model";
import { WarehouseRepository } from "../warehouse/warehouse.repository";
import { WarehouseModel } from "../warehouse/warehouse.model";
import { PincodeService } from "../pincode/pincode.service";
import { ShippingProviderFactory } from "../../core/shipping/ShippingProviderFactory";
import { CreateShipmentInput } from "../../core/shipping/ShippingProvider";
import { logger } from "../../core/utils/logger";
import { sendOrderShippedWhatsApp, sendOrderDeliveredWhatsApp, sendInvoicePdfWhatsApp } from "../../core/notifications/whatsapp";
import { getCache, setCache } from "../../core/cache/redis";
import { ENV } from "../../core/config/env";
import { SettingRepository } from "../settings/setting.repository";
import {
  estimateOrderPackageDimensions,
  calculateVolumetricWeight,
  calculateChargeableWeight,
  type IPackageSpecInputItem,
  type IPackageBoxPreset,
} from "@store4riders/shared-utils";

export class ShipmentService {
  /**
   * Ensure an order's status and gateway payment are settled before packing or dispatching.
   * Pure COD orders without gateway records remain dispatchable when confirmed;
   * online and partial-COD orders require a captured payment record if payment records exist.
   */
  private static async assertOrderDispatchable(order: any): Promise<void> {
    const blockedStatuses = ["pending_payment", "failed", "cancelled", "refunded", "returned"];
    const ordStatus = String(order.status || "").toLowerCase();
    if (blockedStatuses.includes(ordStatus)) {
      throw new AppError(
        `Cannot dispatch order #${order.orderNumber} because order status is "${order.status}". Only confirmed or paid orders can be packed and dispatched.`,
        400
      );
    }

    const orderIdStr = String(order._id || order.id || "");
    if (!orderIdStr) return;

    const payments = await PaymentModel.find({
      orderId: orderIdStr,
      paymentPurpose: { $ne: "exchange_fee" },
    })
      .select("status")
      .lean()
      .exec();

    if (payments && payments.length > 0) {
      const hasSettledPayment = payments.some((p: any) =>
        ["captured", "partially_refunded"].includes(String(p.status || "").toLowerCase())
      );
      if (!hasSettledPayment) {
        throw new AppError(
          `Cannot dispatch order #${order.orderNumber} because its gateway payment is not captured yet.`,
          400
        );
      }
    }
  }

  /**
   * Action 1: Push Order to Shiprocket (Option B flow).
   * Creates unfulfilled order in Shiprocket Dashboard where Admin can
   * open the order, select Pickup Location (Kolkata/Pune etc.), edit weight,
   * choose courier, and print labels.
   */
  static async pushOrderToShiprocket(
    orderIdOrParams: string | {
      orderId: string;
      warehouseId?: string;
      weightKg?: number;
      length?: number;
      breadth?: number;
      height?: number;
      autoAssignAwb?: boolean;
      recipientPhone?: string;
    },
    warehouseIdLegacy?: string
  ): Promise<any> {
    const opts = typeof orderIdOrParams === "string"
      ? { orderId: orderIdOrParams, warehouseId: warehouseIdLegacy }
      : orderIdOrParams;

    const { 
      orderId, 
      warehouseId, 
      weightKg, 
      length: customL, 
      breadth: customB, 
      height: customH,
      autoAssignAwb = false // Default to false: sends to Shiprocket dashboard for manual courier selection
    } = opts;
    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    await this.assertOrderDispatchable(order);

    if (opts.recipientPhone) {
      const cleanPhone = opts.recipientPhone.replace(/\D/g, "").slice(-10);
      if (cleanPhone.length === 10) {
        if (!order.shippingAddress) {
          (order as any).shippingAddress = {};
        }
        order.shippingAddress.phone = cleanPhone;
        await OrderModel.findByIdAndUpdate(orderId, { "shippingAddress.phone": cleanPhone });
      }
    }

    // Check if shipment already created for this order
    const existingShipment = await ShipmentModel.findOne({ orderId });
    if (existingShipment && existingShipment.provider === "shiprocket" && existingShipment.providerShipmentId) {
      return {
        shipment: existingShipment,
        message: "Order already pushed to Shiprocket",
      };
    }

    // Determine package weight & dimensions: user-provided > product/variant DB specs + warehouse presets > defaults
    const resolvedDims = await this.resolveOrderPackageDimensions(order, {
      weightKg,
      length: customL,
      breadth: customB,
      height: customH,
    });
    const totalWeight = resolvedDims.weight;
    const finalLength = resolvedDims.length;
    const finalBreadth = resolvedDims.breadth;
    const finalHeight = resolvedDims.height;
    const volumetricWeight = Number(calculateVolumetricWeight(finalLength, finalBreadth, finalHeight).toFixed(2));
    const chargeableWeight = Number(calculateChargeableWeight(totalWeight, volumetricWeight).toFixed(2));
    const packageEntry = {
      length: finalLength,
      breadth: finalBreadth,
      height: finalHeight,
      weight: totalWeight,
      volumetricWeight,
      chargeableWeight,
      skuList: (order.items || []).map((i: any) => i.sku).filter(Boolean),
    };

    // Resolve warehouse: explicitly passed > order.warehouseId > default warehouse
    let targetWarehouse: any = null;
    if (warehouseId) {
      targetWarehouse = await WarehouseRepository.findById(warehouseId);
    } else if (order.warehouseId) {
      targetWarehouse = await WarehouseRepository.findById(order.warehouseId);
    }
    if (!targetWarehouse) {
      targetWarehouse = await WarehouseRepository.findDefault();
    }
    const pickupLocation = targetWarehouse?.shiprocketLocationId || targetWarehouse?.pincode;

    const input: CreateShipmentInput = {
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      paymentMethod: order.paymentMethod === "cod" ? "cod" : "prepaid",
      totalAmount: order.pricing.codAmountToCollect || order.pricing.total,
      shippingAddress: {
        fullName: order.shippingAddress.fullName,
        phone: order.shippingAddress.phone,
        addressLine1: order.shippingAddress.addressLine1 || order.shippingAddress.street || "",
        addressLine2: order.shippingAddress.addressLine2 || "",
        city: order.shippingAddress.city,
        state: order.shippingAddress.state,
        pincode: order.shippingAddress.pincode,
        country: order.shippingAddress.country || "India",
      },
      email: order.guestEmail || "customer@store4riders.com",
      items: order.items.map((i: any) => ({
        name: i.name,
        sku: i.sku,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        ...(i.hsnCode ? { hsnCode: i.hsnCode } : {}),
      })),
      length: finalLength,
      breadth: finalBreadth,
      height: finalHeight,
      weight: Number(totalWeight.toFixed(2)),
      warehouseId: targetWarehouse ? String(targetWarehouse._id) : undefined,
      autoAssignAwb: Boolean(autoAssignAwb),
    };

    const providerInstance = ShippingProviderFactory.create("shiprocket");
    const result = await providerInstance.createShipment(input);

    // Save or update Shipment in DB
    let shipment = existingShipment;
    if (!shipment) {
      shipment = new ShipmentModel({
        orderId: String(order._id),
        warehouseId: targetWarehouse ? String(targetWarehouse._id) : undefined,
        provider: "shiprocket",
        shipmentType: "forward",
        status: result.awb ? "AWB_ASSIGNED" : "SHIPMENT_CREATED",
        providerOrderId: result.providerOrderId,
        providerShipmentId: result.shipmentId,
        shipmentId: result.shipmentId,
        awb: result.awb,
        courierName: result.courierName,
        labelUrl: result.labelUrl,
        providerStatus: result.awb ? "AWB Generated" : "Order Created in Shiprocket Dashboard (Pending Courier Selection)",
        packages: [packageEntry],
        totalWeight: totalWeight,
        customerShippingCharge: order.pricing?.shipping || 0,
        codFee: order.paymentMethod === "cod" ? (order.pricing?.codAmountToCollect || 0) : 0,
        idempotencyKey: `sr_${order._id}_${Date.now()}`,
      });
    } else {
      shipment.provider = "shiprocket";
      if (targetWarehouse) {
        shipment.warehouseId = String(targetWarehouse._id);
      }
      shipment.status = result.awb ? "AWB_ASSIGNED" : "SHIPMENT_CREATED";
      if (result.providerOrderId) shipment.providerOrderId = result.providerOrderId;
      shipment.providerShipmentId = result.shipmentId;
      shipment.shipmentId = result.shipmentId;
      shipment.awb = result.awb;
      shipment.courierName = result.courierName;
      shipment.labelUrl = result.labelUrl;
      shipment.providerStatus = result.awb ? "AWB Generated" : "Order Created in Shiprocket Dashboard (Pending Courier Selection)";
      shipment.packages = [packageEntry];
      shipment.totalWeight = totalWeight;
    }
    await ensureShipmentPartialIndexes?.();
    await shipment.save();

    if (targetWarehouse) {
      order.warehouseId = String(targetWarehouse._id);
    }

    // Update Order with note
    if (!order.notes) {
      order.notes = [];
    }
    order.notes.push({
      text: result.awb
        ? `Dispatched via Shiprocket (${result.courierName || "Shiprocket"}). AWB: ${result.awb}`
        : `Pushed to Shiprocket Dashboard (Shipment ID: ${result.shipmentId}). Admin can select courier in Shiprocket.`,
      author: "admin",
      timestamp: new Date(),
    });
    if (order.status === "confirmed" || order.status === "processing") {
      order.status = "packed";
    }
    await order.save();

    if (result.awb) {
      this.notifyWhatsAppDispatchAndInvoice(order, {
        courierName: result.courierName || "Shiprocket",
        awb: result.awb,
        trackingUrl: shipment.trackingUrl || this.resolveProviderTrackingUrl("shiprocket", result.awb),
      });
      this.notifySnapmintTrackingIfEligible(shipment, order);
    }

    logger.info(`[ShipmentService] Order ${order.orderNumber} successfully pushed to Shiprocket (ID: ${result.shipmentId})`);

    return {
      success: true,
      shipment,
      message: result.awb
        ? `Order dispatched and AWB ${result.awb} assigned via Shiprocket`
        : `Order pushed to Shiprocket Dashboard (Shipment ID: ${result.shipmentId}). You can select courier inside Shiprocket.`,
    };
  }

  /**
   * Action 2: Direct Carrier Shipment (Failover / Alternative flow).
   * Dispatches order directly via Delhivery or Xpressbees using merchant's direct credentials.
   * Admin selects warehouse (Kolkata/Pune) directly in Store4Riders modal.
   */
  static async createDirectShipment(params: {
    orderId: string;
    provider: "delhivery" | "xpressbees";
    warehouseId: string;
    weightKg?: number;
    length?: number;
    breadth?: number;
    height?: number;
    recipientPhone?: string;
  }): Promise<any> {
    const { orderId, provider, warehouseId, weightKg, recipientPhone } = params;

    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    await this.assertOrderDispatchable(order);

    if (recipientPhone) {
      const cleanPhone = recipientPhone.replace(/\D/g, "").slice(-10);
      if (cleanPhone.length === 10) {
        if (!order.shippingAddress) {
          (order as any).shippingAddress = {};
        }
        order.shippingAddress.phone = cleanPhone;
        await OrderModel.findByIdAndUpdate(orderId, { "shippingAddress.phone": cleanPhone });
      }
    }

    const resolvedDims = await this.resolveOrderPackageDimensions(order, {
      weightKg,
      length: params.length,
      breadth: params.breadth,
      height: params.height,
    });
    const finalWeight = resolvedDims.weight;
    const finalLength = resolvedDims.length;
    const finalBreadth = resolvedDims.breadth;
    const finalHeight = resolvedDims.height;
    const volumetricWeight = Number(calculateVolumetricWeight(finalLength, finalBreadth, finalHeight).toFixed(2));
    const chargeableWeight = Number(calculateChargeableWeight(finalWeight, volumetricWeight).toFixed(2));
    const packageEntry = {
      length: finalLength,
      breadth: finalBreadth,
      height: finalHeight,
      weight: finalWeight,
      volumetricWeight,
      chargeableWeight,
      skuList: (order.items || []).map((i: any) => i.sku).filter(Boolean),
    };

    const warehouse = await WarehouseRepository.findById(warehouseId);
    if (!warehouse) {
      throw new NotFoundError("Warehouse");
    }

    const input: CreateShipmentInput = {
      warehouseId,
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      paymentMethod: order.paymentMethod === "cod" ? "cod" : "prepaid",
      totalAmount: order.pricing.codAmountToCollect || order.pricing.total,
      shippingAddress: {
        fullName: order.shippingAddress.fullName,
        phone: order.shippingAddress.phone,
        addressLine1: order.shippingAddress.addressLine1 || order.shippingAddress.street || "",
        addressLine2: order.shippingAddress.addressLine2 || "",
        city: order.shippingAddress.city,
        state: order.shippingAddress.state,
        pincode: order.shippingAddress.pincode,
        country: order.shippingAddress.country || "India",
      },
      email: order.guestEmail || "customer@store4riders.com",
      items: order.items.map((i: any) => ({
        name: i.name,
        sku: i.sku,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        ...(i.hsnCode ? { hsnCode: i.hsnCode } : {}),
      })),
      length: finalLength,
      breadth: finalBreadth,
      height: finalHeight,
      weight: finalWeight,
    };

    const providerInstance = ShippingProviderFactory.create(provider);
    const result = await providerInstance.createShipment(input);

    let shipment = await ShipmentModel.findOne({ orderId });
    if (!shipment) {
      shipment = new ShipmentModel({
        orderId: String(order._id),
        provider,
        shipmentType: "forward",
        status: result.awb ? "AWB_ASSIGNED" : "SHIPMENT_CREATED",
        providerShipmentId: result.shipmentId,
        awb: result.awb,
        warehouseId,
        courierName: result.courierName || provider,
        labelUrl: result.labelUrl,
        providerStatus: `Dispatched via ${provider} from ${warehouse.name}`,
        packages: [packageEntry],
        totalWeight: finalWeight,
        customerShippingCharge: order.pricing?.shipping || 0,
        codFee: order.paymentMethod === "cod" ? (order.pricing?.codAmountToCollect || 0) : 0,
        idempotencyKey: `direct_${provider}_${order._id}_${Date.now()}`,
      });
    } else {
      shipment.provider = provider;
      shipment.warehouseId = warehouseId;
      shipment.status = result.awb ? "AWB_ASSIGNED" : "SHIPMENT_CREATED";
      shipment.providerShipmentId = result.shipmentId;
      shipment.awb = result.awb;
      shipment.courierName = result.courierName || provider;
      shipment.labelUrl = result.labelUrl;
      shipment.providerStatus = `Dispatched via ${provider} from ${warehouse.name}`;
      shipment.packages = [packageEntry];
      shipment.totalWeight = finalWeight;
    }
    await ensureShipmentPartialIndexes?.();
    await shipment.save();

    // Transition Order to shipped if AWB assigned
    if (result.awb) {
      order.status = "shipped";
    } else {
      order.status = "packed";
    }
    order.warehouseId = warehouseId;
    if (!order.notes) {
      order.notes = [];
    }
    order.notes.push({
      text: `Dispatched directly via ${provider.toUpperCase()} from ${warehouse.name} (AWB: ${result.awb || "Pending"})`,
      author: "admin",
      timestamp: new Date(),
    });
    await order.save();

    if (result.awb) {
      this.notifyWhatsAppDispatchAndInvoice(order, {
        courierName: provider.toUpperCase(),
        awb: result.awb,
        trackingUrl: shipment.trackingUrl || this.resolveProviderTrackingUrl(provider, result.awb),
      });
      this.notifySnapmintTrackingIfEligible(shipment, order);
    }

    logger.info(`[ShipmentService] Order ${order.orderNumber} dispatched via direct ${provider} (AWB: ${result.awb})`);

    return {
      success: true,
      shipment,
      message: `Dispatched successfully via ${provider.toUpperCase()}`,
    };
  }

  /**
   * Action 3: Manual AWB Entry (Emergency / Offline Franchise).
   */
  static async createManualShipment(params: {
    orderId: string;
    courierName: string;
    awb: string;
    trackingUrl?: string;
  }): Promise<any> {
    const { orderId, courierName, awb, trackingUrl } = params;

    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    await this.assertOrderDispatchable(order);

    if (!awb || !courierName) {
      throw new ValidationError("Courier name and AWB number are required");
    }

    const shipment = new ShipmentModel({
      orderId: String(order._id),
      provider: "manual",
      shipmentType: "forward",
      status: "AWB_ASSIGNED",
      awb,
      courierName,
      trackingUrl,
      providerStatus: `Manually dispatched via ${courierName}`,
      customerShippingCharge: order.pricing.shipping,
      idempotencyKey: `manual_${order._id}_${Date.now()}`,
    });
    await ensureShipmentPartialIndexes?.();
    await shipment.save();

    order.status = "shipped";
    if (!order.notes) order.notes = [];
    order.notes.push({
      text: `Manually dispatched via ${courierName} (AWB: ${awb})`,
      author: "admin",
      timestamp: new Date(),
    });
    await order.save();

    this.notifyWhatsAppDispatchAndInvoice(order, { courierName, awb, trackingUrl });
    this.notifySnapmintTrackingIfEligible(shipment, order);

    return {
      success: true,
      shipment,
      message: "Manual shipment recorded and order marked as shipped",
    };
  }

  private static async resolveOrderPackageDimensions(
    order: any,
    overrides?: { weightKg?: number; length?: number; breadth?: number; height?: number }
  ) {
    let specItems: IPackageSpecInputItem[] = [];
    const orderItems = Array.isArray(order?.items) ? order.items : [];

    try {
      const productIds = orderItems.map((i: any) => i.productId).filter(Boolean);
      const products =
        productIds.length > 0
          ? await ProductModel.find({ _id: { $in: productIds } })
              .select("sku weight weightUnit length breadth height dimensionUnit variants")
              .lean()
              .exec()
          : [];

      const productMap = new Map(products.map((p: any) => [String(p._id), p]));

      specItems = orderItems.map((item: any) => {
        const p: any = productMap.get(String(item.productId));
        const variant = (p?.variants || []).find(
          (v: any) =>
            (item.variantId && (v.id === item.variantId || v.sku === item.variantId)) ||
            (item.sku && v.sku === item.sku)
        );

        const vW = Number(variant?.weight);
        const pW = Number(p?.weight);
        const itemW = Number(item.weight);

        let weight: number | undefined;
        let weightUnit: string = "kg";
        if (vW > 0) {
          weight = vW;
          weightUnit = variant?.weightUnit || p?.weightUnit || item.weightUnit || "kg";
        } else if (pW > 0) {
          weight = pW;
          weightUnit = p?.weightUnit || item.weightUnit || "kg";
        } else if (itemW > 0) {
          weight = itemW;
          weightUnit = item.weightUnit || "kg";
        }

        const vL = Number(variant?.length);
        const vB = Number(variant?.breadth);
        const vH = Number(variant?.height);
        const pL = Number(p?.length);
        const pB = Number(p?.breadth);
        const pH = Number(p?.height);
        const itemL = Number(item.length);
        const itemB = Number(item.breadth || item.width);
        const itemH = Number(item.height);

        return {
          sku: item.sku,
          quantity: item.quantity || 1,
          weight,
          weightUnit,
          length: vL > 0 ? vL : pL > 0 ? pL : itemL > 0 ? itemL : undefined,
          breadth: vB > 0 ? vB : pB > 0 ? pB : itemB > 0 ? itemB : undefined,
          height: vH > 0 ? vH : pH > 0 ? pH : itemH > 0 ? itemH : undefined,
          dimensionUnit: variant?.dimensionUnit || p?.dimensionUnit || item.dimensionUnit || "cm",
        };
      });
    } catch {
      specItems = orderItems.map((item: any) => ({
        sku: item.sku,
        quantity: item.quantity || 1,
        weight: Number(item.weight) > 0 ? Number(item.weight) : undefined,
        weightUnit: item.weightUnit || "kg",
        length: Number(item.length) > 0 ? Number(item.length) : undefined,
        breadth: Number(item.breadth || item.width) > 0 ? Number(item.breadth || item.width) : undefined,
        height: Number(item.height) > 0 ? Number(item.height) : undefined,
        dimensionUnit: item.dimensionUnit || "cm",
      }));
    }

    const hasAnyDimensions = specItems.some(
      (i) => (i.length || 0) > 0 && (i.breadth || 0) > 0 && (i.height || 0) > 0
    );
    const needsAutoDimensions =
      hasAnyDimensions &&
      !(
        overrides?.length &&
        Number(overrides.length) > 0 &&
        overrides?.breadth &&
        Number(overrides.breadth) > 0 &&
        overrides?.height &&
        Number(overrides.height) > 0
      );

    let packagePresets: IPackageBoxPreset[] | undefined;
    if (needsAutoDimensions) {
      try {
        const settings = await SettingRepository.getSettings();
        if (Array.isArray(settings?.packagePresets)) {
          packagePresets = settings.packagePresets;
        }
      } catch {
        packagePresets = undefined;
      }
    }

    const estimated = estimateOrderPackageDimensions(specItems, packagePresets);

    const finalWeight =
      overrides?.weightKg !== undefined && overrides.weightKg !== null && Number(overrides.weightKg) > 0
        ? Number(Number(overrides.weightKg).toFixed(2))
        : estimated.weight;
    const finalLength =
      overrides?.length !== undefined && overrides.length !== null && Number(overrides.length) > 0
        ? Math.round(Number(overrides.length))
        : estimated.length;
    const finalBreadth =
      overrides?.breadth !== undefined && overrides.breadth !== null && Number(overrides.breadth) > 0
        ? Math.round(Number(overrides.breadth))
        : estimated.breadth;
    const finalHeight =
      overrides?.height !== undefined && overrides.height !== null && Number(overrides.height) > 0
        ? Math.round(Number(overrides.height))
        : estimated.height;

    return {
      weight: finalWeight > 0 ? finalWeight : 0.5,
      length: Math.max(1, finalLength),
      breadth: Math.max(1, finalBreadth),
      height: Math.max(1, finalHeight),
    };
  }

  private static resolveProviderTrackingUrl(provider: string, awb?: string): string | undefined {
    if (!awb) return undefined;
    if (provider === "shiprocket") return `https://shiprocket.co/tracking/${awb}`;
    if (provider === "delhivery") return `https://www.delhivery.com/track/package/${awb}`;
    if (provider === "xpressbees") return `https://www.xpressbees.com/track?awb=${awb}`;
    return undefined;
  }

  private static resolveScopedExchangeItems(order: any, exchangeItems?: any[]) {
    const orderItems = Array.isArray(order?.items) ? order.items : [];
    if (!Array.isArray(exchangeItems) || exchangeItems.length === 0) {
      return orderItems;
    }

    const matched: any[] = [];
    for (const exItem of exchangeItems) {
      const exOrderItemId = exItem.orderItemId ? String(exItem.orderItemId) : "";
      const exProductId = exItem.productId ? String(exItem.productId) : "";
      const exVariantId = exItem.variantId ? String(exItem.variantId) : "";
      const exSku = exItem.sku ? String(exItem.sku).toLowerCase() : "";

      const orderItem = orderItems.find((oi: any) => {
        if (exOrderItemId && String(oi._id || oi.id || "") === exOrderItemId) return true;
        const sameProduct = exProductId && String(oi.productId || "") === exProductId;
        if (sameProduct) {
          if (exVariantId) return String(oi.variantId || "") === exVariantId;
          if (exSku) return String(oi.sku || "").toLowerCase() === exSku;
          return true;
        }
        return exSku && String(oi.sku || "").toLowerCase() === exSku;
      });

      if (orderItem) {
        matched.push({
          ...orderItem,
          quantity: exItem.quantity || orderItem.quantity || 1,
          unitPrice: exItem.unitPrice ?? orderItem.unitPrice,
        });
      } else if (exItem.name || exItem.sku) {
        matched.push({
          productId: exItem.productId,
          variantId: exItem.variantId,
          name: exItem.name || "Exchange Gear",
          sku: exItem.sku || "EXCHANGE",
          quantity: exItem.quantity || 1,
          unitPrice: exItem.unitPrice || 1,
        });
      }
    }

    return matched.length > 0 ? matched : orderItems;
  }

  /**
   * Creates a Reverse Pickup Shipment (Customer Doorstep -> Warehouse Hub) for an Exchange.
   * Supports Shiprocket, Delhivery, Xpressbees, or Manual courier entry without touching forward checkout shipments.
   */
  static async createExchangeReverseShipment(params: {
    orderId: string;
    provider: "shiprocket" | "delhivery" | "xpressbees" | "manual";
    warehouseId?: string;
    courierName?: string;
    awb?: string;
    trackingUrl?: string;
    exchangeItems?: any[];
    weightKg?: number;
    length?: number;
    breadth?: number;
    height?: number;
  }): Promise<any> {
    const { orderId, provider, warehouseId, courierName, awb, trackingUrl, exchangeItems } = params;
    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    await this.assertOrderDispatchable(order);

    if (provider === "manual") {
      if (!courierName?.trim() || !awb?.trim()) {
        throw new ValidationError("Reverse courier name and AWB number are required for manual entry");
      }
      const shipment = new ShipmentModel({
        orderId: String(order._id),
        warehouseId: warehouseId || order.warehouseId,
        provider: "manual",
        shipmentType: "reverse",
        status: "AWB_ASSIGNED",
        awb: awb.trim(),
        courierName: courierName.trim(),
        trackingUrl: trackingUrl?.trim() || undefined,
        pickupStatus: "SCHEDULED",
        providerStatus: `Exchange Reverse Pickup scheduled via ${courierName.trim()}`,
        idempotencyKey: `exchange_rev_manual_${order._id}_${Date.now()}`,
      });
      await ensureShipmentPartialIndexes?.();
      await shipment.save();
      return {
        shipment,
        awb: shipment.awb,
        courierName: shipment.courierName,
        trackingUrl: shipment.trackingUrl,
        message: `Reverse pickup recorded (${shipment.courierName}: ${shipment.awb})`,
      };
    }

    let targetWarehouse: any = null;
    if (warehouseId) {
      targetWarehouse = await WarehouseRepository.findById(warehouseId);
    } else if (order.warehouseId) {
      targetWarehouse = await WarehouseRepository.findById(order.warehouseId);
    }
    if (!targetWarehouse) {
      targetWarehouse = await WarehouseRepository.findDefault();
    }

    if ((provider === "delhivery" || provider === "xpressbees") && !targetWarehouse) {
      throw new AppError(`Please select a return warehouse before scheduling a ${provider} reverse pickup`, 400);
    }

    const scopedItems = this.resolveScopedExchangeItems(order, exchangeItems);
    const dims = await this.resolveOrderPackageDimensions({ ...order, items: scopedItems }, params);
    const reverseOrderRef = `${order.orderNumber}-REV-${Date.now().toString().slice(-4)}`;

    const providerInstance = ShippingProviderFactory.create(provider);
    if (!providerInstance.createReverseShipment) {
      throw new AppError(`Selected shipping provider (${provider}) does not support reverse pickup creation`, 400);
    }

    const scopedTotal = scopedItems.reduce(
      (sum: number, i: any) => sum + Math.max(1, Number(i.unitPrice) || 0) * (i.quantity || 1),
      0
    );

    const input: CreateShipmentInput = {
      orderId: String(order._id),
      orderNumber: reverseOrderRef,
      paymentMethod: "prepaid",
      totalAmount: Math.max(1, scopedTotal || order.pricing?.total || 1),
      shippingAddress: {
        fullName: order.shippingAddress.fullName,
        phone: order.shippingAddress.phone,
        addressLine1: order.shippingAddress.addressLine1 || order.shippingAddress.street || "",
        addressLine2: order.shippingAddress.addressLine2 || "",
        city: order.shippingAddress.city,
        state: order.shippingAddress.state,
        pincode: order.shippingAddress.pincode,
        country: order.shippingAddress.country || "India",
      },
      email: order.guestEmail || order.customerEmail || "customer@store4riders.com",
      items: scopedItems.map((i: any) => ({
        name: i.name,
        sku: i.sku,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
      ...dims,
      warehouseId: targetWarehouse ? String(targetWarehouse._id) : undefined,
      autoAssignAwb: true,
    };

    const result = await providerInstance.createReverseShipment(input);
    const resolvedTrackingUrl = this.resolveProviderTrackingUrl(provider, result.awb);
    const providerDisplayName =
      provider === "shiprocket"
        ? "Shiprocket Reverse"
        : provider === "delhivery"
        ? "Delhivery Reverse"
        : "Xpressbees Reverse";

    const shipment = new ShipmentModel({
      orderId: String(order._id),
      warehouseId: targetWarehouse ? String(targetWarehouse._id) : undefined,
      provider,
      shipmentType: "reverse",
      status: result.awb ? "AWB_ASSIGNED" : "SHIPMENT_CREATED",
      providerOrderId: result.providerOrderId || reverseOrderRef,
      providerShipmentId: result.shipmentId,
      shipmentId: result.shipmentId,
      awb: result.awb,
      courierName: result.courierName || providerDisplayName,
      trackingUrl: resolvedTrackingUrl,
      pickupStatus: "SCHEDULED",
      providerStatus: result.message || `Reverse pickup created in ${provider.toUpperCase()}`,
      totalWeight: dims.weight,
      idempotencyKey: `exchange_rev_${provider}_${order._id}_${Date.now()}`,
    });
    await ensureShipmentPartialIndexes?.();
    await shipment.save();

    return {
      shipment,
      awb: result.awb,
      courierName: shipment.courierName,
      trackingUrl: resolvedTrackingUrl,
      message: result.message || `Reverse pickup pushed via ${provider.toUpperCase()}`,
    };
  }

  /**
   * Creates the Forward Replacement Dispatch Shipment after QC passes & shipping fee is settled/COD-marked.
   */
  static async createExchangeReplacementShipment(params: {
    orderId: string;
    provider: "shiprocket" | "delhivery" | "xpressbees" | "manual";
    warehouseId?: string;
    courierName?: string;
    awb?: string;
    trackingUrl?: string;
    replacementVariant?: string;
    exchangeItems?: any[];
    isCodFee?: boolean;
    codFeeAmount?: number;
    weightKg?: number;
    length?: number;
    breadth?: number;
    height?: number;
    autoAssignAwb?: boolean;
  }): Promise<any> {
    const {
      orderId,
      provider,
      warehouseId,
      courierName,
      awb,
      trackingUrl,
      replacementVariant,
      exchangeItems,
      isCodFee = false,
      codFeeAmount = 0,
      autoAssignAwb = true,
    } = params;

    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    await this.assertOrderDispatchable(order);

    const effectiveCodAmount = isCodFee && codFeeAmount > 0 ? Number(codFeeAmount) : 0;

    if (provider === "manual") {
      if (!courierName?.trim() || !awb?.trim()) {
        throw new ValidationError("Replacement courier name and AWB number are required for manual dispatch");
      }
      const shipment = new ShipmentModel({
        orderId: String(order._id),
        warehouseId: warehouseId || order.warehouseId,
        provider: "manual",
        shipmentType: "forward",
        status: "AWB_ASSIGNED",
        awb: awb.trim(),
        courierName: courierName.trim(),
        trackingUrl: trackingUrl?.trim() || undefined,
        providerStatus: `Exchange Replacement dispatched via ${courierName.trim()}`,
        codFee: effectiveCodAmount,
        customerShippingCharge: effectiveCodAmount,
        idempotencyKey: `exchange_fwd_manual_${order._id}_${Date.now()}`,
      });
      await ensureShipmentPartialIndexes?.();
      await shipment.save();

      return {
        shipment,
        awb: shipment.awb,
        courierName: shipment.courierName,
        trackingUrl: shipment.trackingUrl,
        message: `Replacement dispatched via ${shipment.courierName} (AWB: ${shipment.awb})`,
      };
    }

    let targetWarehouse: any = null;
    if (warehouseId) {
      targetWarehouse = await WarehouseRepository.findById(warehouseId);
    } else if (order.warehouseId) {
      targetWarehouse = await WarehouseRepository.findById(order.warehouseId);
    }
    if (!targetWarehouse) {
      targetWarehouse = await WarehouseRepository.findDefault();
    }

    if ((provider === "delhivery" || provider === "xpressbees") && !targetWarehouse) {
      throw new AppError("Please select a dispatch warehouse for direct carrier replacement dispatch", 400);
    }

    const scopedItems = this.resolveScopedExchangeItems(order, exchangeItems);
    const dims = await this.resolveOrderPackageDimensions({ ...order, items: scopedItems }, params);
    const replacementOrderRef = `${order.orderNumber}-EX-${Date.now().toString().slice(-4)}`;

    // When collecting ONLY the 2-way exchange shipping fee as COD (e.g. Rs. 299),
    // lock courier manifest COD + sub_total strictly to effectiveCodAmount so the
    // rider does not accidentally charge the original item price again at doorstep.
    const primaryExItem = scopedItems[0];
    const shipmentItems = effectiveCodAmount > 0
      ? [
          {
            name: `${primaryExItem?.name || "Exchange Gear"} (${replacementVariant || "Replacement"}) - Exchange Fee COD`,
            sku: `${primaryExItem?.sku || "EXCHANGE"}-EX`,
            quantity: 1,
            unitPrice: effectiveCodAmount,
          },
        ]
      : scopedItems.map((i: any) => ({
          name: replacementVariant ? `${i.name} [${replacementVariant}]` : i.name,
          sku: i.sku,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          ...(i.hsnCode ? { hsnCode: i.hsnCode } : {}),
        }));

    const scopedTotal = scopedItems.reduce(
      (sum: number, i: any) => sum + Math.max(1, Number(i.unitPrice) || 0) * (i.quantity || 1),
      0
    );
    const shipmentTotalAmount = effectiveCodAmount > 0
      ? effectiveCodAmount
      : Math.max(1, scopedTotal || order.pricing?.total || 1);

    const input: CreateShipmentInput = {
      warehouseId: targetWarehouse ? String(targetWarehouse._id) : undefined,
      orderId: String(order._id),
      orderNumber: replacementOrderRef,
      paymentMethod: effectiveCodAmount > 0 ? "cod" : "prepaid",
      totalAmount: shipmentTotalAmount,
      shippingAddress: {
        fullName: order.shippingAddress.fullName,
        phone: order.shippingAddress.phone,
        addressLine1: order.shippingAddress.addressLine1 || order.shippingAddress.street || "",
        addressLine2: order.shippingAddress.addressLine2 || "",
        city: order.shippingAddress.city,
        state: order.shippingAddress.state,
        pincode: order.shippingAddress.pincode,
        country: order.shippingAddress.country || "India",
      },
      email: order.guestEmail || order.customerEmail || "customer@store4riders.com",
      items: shipmentItems,
      ...dims,
      autoAssignAwb: Boolean(autoAssignAwb),
    };

    const providerInstance = ShippingProviderFactory.create(provider);
    const result = await providerInstance.createShipment(input);

    const defaultTrackingUrl = this.resolveProviderTrackingUrl(provider, result.awb);

    const shipment = new ShipmentModel({
      orderId: String(order._id),
      warehouseId: targetWarehouse ? String(targetWarehouse._id) : undefined,
      provider,
      shipmentType: "forward",
      status: result.awb ? "AWB_ASSIGNED" : "SHIPMENT_CREATED",
      providerOrderId: result.providerOrderId || replacementOrderRef,
      providerShipmentId: result.shipmentId,
      shipmentId: result.shipmentId,
      awb: result.awb,
      courierName: result.courierName || provider,
      labelUrl: result.labelUrl,
      trackingUrl: defaultTrackingUrl,
      providerStatus: `Replacement dispatched via ${provider.toUpperCase()}`,
      totalWeight: dims.weight,
      customerShippingCharge: effectiveCodAmount,
      codFee: effectiveCodAmount,
      idempotencyKey: `exchange_fwd_${provider}_${order._id}_${Date.now()}`,
    });
    await ensureShipmentPartialIndexes?.();
    await shipment.save();

    return {
      shipment,
      awb: result.awb,
      courierName: shipment.courierName,
      trackingUrl: defaultTrackingUrl,
      message: result.message || `Replacement pushed via ${provider.toUpperCase()}`,
    };
  }

  /**
   * Fetch shipments for a customer order (strictly enforcing order ownership or staff role)
   */
  static async getShipmentsByOrderId(orderId: string, requesterUserId?: string) {
    if (requesterUserId) {
      const isObjectId = mongoose.Types.ObjectId.isValid(orderId);
      const order: any = await OrderModel.findOne(
        isObjectId ? { $or: [{ _id: orderId }, { orderNumber: orderId }] } : { orderNumber: orderId }
      )
        .select("_id orderNumber userId")
        .lean()
        .exec();

      if (!order) {
        const { UserService } = await import("../user/user.service");
        const role = await UserService.getRole(requesterUserId);
        if (role === "customer") {
          throw new NotFoundError("Order");
        }
        return ShipmentRepository.findByOrderId(orderId);
      }

      const isOwner = Boolean(order.userId && String(order.userId) === String(requesterUserId));
      if (!isOwner) {
        const { UserService } = await import("../user/user.service");
        const role = await UserService.getRole(requesterUserId);
        if (role === "customer") {
          const { ForbiddenError } = await import("../../core/errors/AppError");
          throw new ForbiddenError("You do not have permission to view shipments for this order");
        }
      }
    }

    return ShipmentRepository.findByOrderId(orderId);
  }

  /**
   * Paginated shipments list for Admin Dashboard
   */
  static async getPaginatedShipments(query: any, page: number, limit: number) {
    return ShipmentRepository.findPaginated(query, page, limit);
  }

  /**
   * Single shipment by ID
   */
  static async getShipmentById(id: string) {
    const shipment = await ShipmentRepository.findById(id);
    if (!shipment) {
      throw new NotFoundError("Shipment");
    }
    return shipment;
  }

  static normalizeCourierStatus(
    rawStatus?: string
  ):
    | "RTO_DELIVERED"
    | "RTO_IN_TRANSIT"
    | "RTO_INITIATED"
    | "NDR"
    | "CANCELLED"
    | "DISPOSED_OFF"
    | "DESTROYED"
    | "MISROUTED"
    | "LOST"
    | "DAMAGED"
    | "DELIVERED"
    | "OUT_FOR_DELIVERY"
    | "IN_TRANSIT"
    | "PICKED_UP"
    | "READY_TO_SHIP"
    | "AWB_ASSIGNED"
    | null {
    const raw = String(rawStatus || "").trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    const compact = lower.replace(/[\s_-]+/g, "");

    if (compact.includes("rto") || lower.includes("return to origin")) {
      if (compact.includes("delivered")) return "RTO_DELIVERED";
      if (compact.includes("transit")) return "RTO_IN_TRANSIT";
      return "RTO_INITIATED";
    }

    // Check NDR / Undelivered BEFORE Delivered because "undelivered" contains "delivered"
    if (
      compact.includes("undelivered") ||
      /\bndr\b/.test(lower) ||
      compact.includes("notdelivered") ||
      compact.includes("deliveryattempt") ||
      compact.includes("deliveryfailed") ||
      compact.includes("faileddelivery")
    ) {
      return "NDR";
    }

    if (compact.includes("cancel")) return "CANCELLED";
    if (compact.includes("disposed")) return "DISPOSED_OFF";
    if (compact.includes("destroy")) return "DESTROYED";
    if (compact.includes("misrout")) return "MISROUTED";
    if (compact.includes("lost")) return "LOST";
    if (compact.includes("damage")) return "DAMAGED";
    if (compact.includes("delivered")) return "DELIVERED";
    if (compact.includes("outfordelivery")) return "OUT_FOR_DELIVERY";
    if (compact.includes("transit") || compact.includes("shipped") || compact.includes("dispatched")) {
      return "IN_TRANSIT";
    }
    if (compact.includes("picked")) return "PICKED_UP";
    if (compact.includes("readytoship") || compact.includes("manifest") || compact.includes("pickupscheduled")) {
      return "READY_TO_SHIP";
    }
    if (compact.includes("awbassigned")) return "AWB_ASSIGNED";
    return null;
  }

  private static async applyNormalizedShipmentTransition(params: {
    shipment: any;
    mappedStatus: ReturnType<typeof ShipmentService.normalizeCourierStatus>;
    isReverse: boolean;
    isExchangeFwd: boolean;
    order: any;
    providerKey: string;
  }): Promise<void> {
    const { shipment, mappedStatus, isReverse, isExchangeFwd, order, providerKey } = params;
    if (!mappedStatus) return;

    const existingUpperStatus = String(shipment.status || "").toUpperCase();
    const isTerminalForwardStatus = ["DELIVERED", "RTO_DELIVERED", "CANCELLED", "LOST", "DAMAGED", "DESTROYED", "DISPOSED_OFF"].includes(
      existingUpperStatus
    );
    const targetOrderId = order?._id || shipment.orderId;

    if (isReverse) {
      if (mappedStatus === "DELIVERED") {
        shipment.status = "DELIVERED";
        shipment.pickupStatus = "PICKED";
        if (targetOrderId && (order ? order.exchangeDetails : true)) {
          await OrderModel.findByIdAndUpdate(targetOrderId, {
            $set: {
              ...(order?.status === "returned" ? {} : { status: "return_picked" }),
              "exchangeDetails.reverseStatus": "delivered_to_hub",
              ...(order?.exchangeDetails?.stage === "approved"
                ? { "exchangeDetails.stage": "picked_up", "exchangeDetails.pickedUpAt": new Date() }
                : {}),
            },
          });
        }
      } else if (existingUpperStatus !== "DELIVERED" && (mappedStatus === "PICKED_UP" || mappedStatus === "IN_TRANSIT")) {
        shipment.status = "IN_TRANSIT";
        shipment.pickupStatus = "PICKED";
        if (targetOrderId && (order ? order.exchangeDetails : true)) {
          await OrderModel.findByIdAndUpdate(targetOrderId, {
            $set: {
              ...(order?.status === "returned" ? {} : { status: "return_picked" }),
              "exchangeDetails.reverseStatus": "in_transit",
              ...(order?.exchangeDetails?.stage === "approved"
                ? { "exchangeDetails.stage": "picked_up", "exchangeDetails.pickedUpAt": new Date() }
                : {}),
            },
          });
        }
      }
      return;
    }

    if (isTerminalForwardStatus) return;

    if (isExchangeFwd) {
      shipment.status = mappedStatus;
      if (mappedStatus === "DELIVERED" && targetOrderId && (order ? order.exchangeDetails : true)) {
        await OrderModel.findByIdAndUpdate(targetOrderId, {
          $set: {
            status: "returned",
            "exchangeDetails.stage": "completed",
            "exchangeDetails.replacementCompletedAt": new Date(),
          },
        });
      }
      return;
    }

    shipment.status = mappedStatus;
    if (mappedStatus === "PICKED_UP") {
      shipment.pickupStatus = "PICKED";
    }

    if (!targetOrderId) return;

    if (mappedStatus === "RTO_DELIVERED") {
      const rtoNoteText = `Shipment RTO delivered back to warehouse (${providerKey.toUpperCase()} AWB: ${shipment.awb || "N/A"}). Review before issuing any refund.`;
      const hasNote = Array.isArray(order?.notes) && order.notes.some((n: any) => n?.text === rtoNoteText);
      if (!hasNote) {
        await OrderModel.findByIdAndUpdate(targetOrderId, {
          $push: { notes: { text: rtoNoteText, author: "system", timestamp: new Date() } },
        });
      }
      return;
    }

    if (mappedStatus === "DELIVERED") {
      const currentOrdStatus = String(order?.status || "").toLowerCase();
      const updateOps: any = { $unset: { invoiceUrl: 1 } };
      if (!["return_requested", "return_approved", "return_picked", "returned"].includes(currentOrdStatus)) {
        updateOps.status = "delivered";
      }
      if (!order?.deliveredAt) {
        updateOps.deliveredAt = new Date();
      }
      await OrderModel.findByIdAndUpdate(targetOrderId, updateOps);
      if (order && existingUpperStatus !== "DELIVERED") {
        void sendOrderDeliveredWhatsApp(order).catch(() => {});
      }
      return;
    }

    if (mappedStatus === "PICKED_UP" || mappedStatus === "IN_TRANSIT" || mappedStatus === "OUT_FOR_DELIVERY") {
      if (order && !["shipped", "delivered", "cancelled", "refunded"].includes(String(order.status || "").toLowerCase())) {
        await OrderModel.findByIdAndUpdate(targetOrderId, { status: "shipped" });
      }
      return;
    }

    if (mappedStatus === "READY_TO_SHIP") {
      if (order && ["confirmed", "processing"].includes(String(order.status || "").toLowerCase())) {
        await OrderModel.findByIdAndUpdate(targetOrderId, { status: "packed" });
      }
    }
  }

  private static parseValidEtdDate(raw: unknown): Date | undefined {
    if (!raw) return undefined;
    const d = new Date(String(raw));
    if (Number.isNaN(d.getTime())) return undefined;
    return d;
  }

  private static notifyWhatsAppDispatchAndInvoice(
    order: any,
    shipmentMeta: { courierName?: string; awb?: string; trackingUrl?: string }
  ) {
    void sendOrderShippedWhatsApp(order, shipmentMeta).catch(() => {});
    if ((process.env.WHATSAPP_TEMPLATE_INVOICE_PDF || "").trim()) {
      void (async () => {
        try {
          const { InvoiceGenerator } = await import("../../core/utils/invoiceGenerator");
          const invoiceUrl = order?.invoiceUrl || (await InvoiceGenerator.generateAndSaveInvoice(order));
          if (invoiceUrl) {
            await sendInvoicePdfWhatsApp(order, invoiceUrl);
          }
        } catch {}
      })();
    }
  }

  private static notifySnapmintTrackingIfEligible(shipment: any, order?: any) {
    try {
      import("../../core/payments/SnapmintWebhookService")
        .then(({ SnapmintWebhookService }) => {
          void SnapmintWebhookService.notifyOrderTrackingStatus(shipment, order).catch(() => {});
        })
        .catch(() => {});
    } catch {}
  }

  private static publishShipmentUpdatedEvent(shipment: any, orderNumber?: string) {
    try {
      import("../../core/events/adminEventHub")
        .then(({ adminEventHub }) => {
          adminEventHub.publish("SHIPMENT_UPDATED", {
            shipmentId: String(shipment._id),
            orderId: String(shipment.orderId),
            orderNumber,
            awb: shipment.awb,
            courierName: shipment.courierName,
            status: shipment.status,
          });
        })
        .catch(() => {});
    } catch {}
  }

  /**
   * Live tracking sync from Courier Provider
   */
  static async syncTracking(shipmentId: string): Promise<any> {
    const shipment = await ShipmentModel.findById(shipmentId);
    if (!shipment) {
      throw new NotFoundError("Shipment");
    }

    if (!shipment.awb) {
      if (shipment.provider === "shiprocket" && (shipment.providerOrderId || shipment.providerShipmentId || shipment.shipmentId)) {
        const orderIdToQuery = shipment.providerOrderId || shipment.providerShipmentId || shipment.shipmentId;
        const { ShiprocketProvider } = await import("../../core/shipping/ShiprocketProvider");
        const srProvider = new ShiprocketProvider();
        try {
          const orderDetails = await srProvider.getOrderDetails(orderIdToQuery!);
          const firstShipment = orderDetails?.shipments?.[0];
          const foundAwb = firstShipment?.awb || orderDetails?.awb_code;
          const foundCourier = firstShipment?.courier || orderDetails?.courier_name;

          if (foundAwb) {
            shipment.awb = foundAwb;
            shipment.courierName = foundCourier || "Shiprocket";
            shipment.status = "AWB_ASSIGNED";
            shipment.providerStatus = "AWB Assigned in Shiprocket Dashboard";
            shipment.trackingUrl = `https://shiprocket.co/tracking/${foundAwb}`;
            await shipment.save();

            const order = await OrderModel.findById(shipment.orderId);
            if (order) {
              const isReverse = shipment.shipmentType === "reverse";
              const isExchangeFwd = Boolean(shipment.idempotencyKey?.startsWith("exchange_fwd_"));
              if (isReverse) {
                order.set("exchangeDetails.reverseAwb", foundAwb);
                order.set("exchangeDetails.reverseCourier", shipment.courierName);
                order.set("exchangeDetails.reverseTrackingUrl", shipment.trackingUrl);
              } else if (isExchangeFwd) {
                order.set("exchangeDetails.replacementAwb", foundAwb);
                order.set("exchangeDetails.replacementCourier", shipment.courierName);
                order.set("exchangeDetails.replacementTrackingUrl", shipment.trackingUrl);
              } else {
                order.status = "packed";
              }
              if (!order.notes) order.notes = [];
              order.notes.push({
                text: `AWB ${foundAwb} synced from Shiprocket (${shipment.courierName})`,
                author: "admin",
                timestamp: new Date(),
              });
              await order.save();
              if (!isReverse && !isExchangeFwd) {
                this.notifyWhatsAppDispatchAndInvoice(order, {
                  courierName: shipment.courierName || "Shiprocket",
                  awb: foundAwb,
                  trackingUrl: shipment.trackingUrl,
                });
              }
              this.notifySnapmintTrackingIfEligible(shipment, order);
            }
          } else {
            return {
              ...shipment.toObject(),
              message: "Order is in Shiprocket Dashboard, but AWB has not been assigned yet. Please assign courier inside Shiprocket.",
            };
          }
        } catch (srErr: any) {
          logger.warn(`Failed to check Shiprocket order status: ${srErr.message}`);
          throw new AppError("No AWB assigned yet. Please assign a courier in Shiprocket first.", 400);
        }
      } else {
        throw new AppError("No AWB assigned to this shipment yet", 400);
      }
    }

    let activeProvider = shipment.provider;
    if (activeProvider === "manual") {
      const cName = (shipment.courierName || "").toLowerCase();
      if (cName.includes("shiprocket")) {
        activeProvider = "shiprocket";
      } else if (cName.includes("delhivery")) {
        activeProvider = "delhivery";
      } else if (cName.includes("xpressbees")) {
        activeProvider = "xpressbees";
      } else {
        return shipment;
      }
    }

    if (!shipment.trackingUrl && shipment.awb) {
      if (activeProvider === "shiprocket") {
        shipment.trackingUrl = `https://shiprocket.co/tracking/${shipment.awb}`;
      } else if (activeProvider === "delhivery") {
        shipment.trackingUrl = `https://www.delhivery.com/track/package/${shipment.awb}`;
      } else if (activeProvider === "xpressbees") {
        shipment.trackingUrl = `https://www.xpressbees.com/track?awb=${shipment.awb}`;
      }
    }

    const providerInstance = ShippingProviderFactory.create(activeProvider);
    const trackingInfo = await providerInstance.getTrackingInfo(shipment.awb);

    if (trackingInfo.success) {
      shipment.providerStatus = trackingInfo.currentStatus;

      const mappedStatus = this.normalizeCourierStatus(trackingInfo.currentStatus);
      const isReverse = shipment.shipmentType === "reverse";
      let linkedOrder: any = null;
      if (isReverse || !shipment.idempotencyKey || mappedStatus) {
        const orderQuery: any = OrderModel.findById(shipment.orderId);
        linkedOrder =
          orderQuery && typeof orderQuery.lean === "function"
            ? await orderQuery.lean().exec()
            : await orderQuery;
      }
      const isExchangeFwd = Boolean(
        shipment.idempotencyKey?.startsWith("exchange_fwd_") ||
        (linkedOrder?.exchangeDetails?.replacementShipmentId &&
          String(linkedOrder.exchangeDetails.replacementShipmentId) === String(shipment._id))
      );

      const prevStatus = shipment.status;
      const prevEtdMs = shipment.estimatedDeliveryDate ? new Date(shipment.estimatedDeliveryDate).getTime() : 0;
      const prevAwb = shipment.awb || "";
      const prevCourier = shipment.courierName || "";

      await this.applyNormalizedShipmentTransition({
        shipment,
        mappedStatus,
        isReverse,
        isExchangeFwd,
        order: linkedOrder,
        providerKey: activeProvider,
      });

      const parsedSyncEtd = this.parseValidEtdDate(trackingInfo.estimatedDelivery);
      if (parsedSyncEtd) {
        shipment.estimatedDeliveryDate = parsedSyncEtd;
      }

      await shipment.save();

      const nextEtdMs = shipment.estimatedDeliveryDate ? new Date(shipment.estimatedDeliveryDate).getTime() : 0;
      if (
        shipment.status !== prevStatus ||
        nextEtdMs !== prevEtdMs ||
        (shipment.awb || "") !== prevAwb ||
        (shipment.courierName || "") !== prevCourier
      ) {
        this.notifySnapmintTrackingIfEligible(shipment, linkedOrder);
      }

      if (trackingInfo.events && trackingInfo.events.length > 0) {
        try {
          const { ShippingTrackingEventModel } = await import("./models/shipping-tracking-event.model");
          for (const ev of trackingInfo.events) {
            const evTimestamp = ev.timestamp ? new Date(ev.timestamp) : new Date();
            const evState =
              this.normalizeCourierStatus(String(ev.providerStatus || ev.status || trackingInfo.currentStatus)) ||
              shipment.status;
            await ShippingTrackingEventModel.updateOne(
              {
                shipmentId: String(shipment._id),
                internalState: evState,
                eventTimestamp: evTimestamp,
              },
              {
                $setOnInsert: {
                  shipmentId: String(shipment._id),
                  awb: shipment.awb,
                  provider: shipment.provider,
                  internalState: evState,
                  providerState: ev.providerStatus || ev.status || trackingInfo.currentStatus,
                  location: ev.location,
                  message: ev.activity || ev.description,
                  eventTimestamp: evTimestamp,
                },
              },
              { upsert: true }
            );
          }
        } catch {
          // Gracefully continue
        }
      }

      this.publishShipmentUpdatedEvent(shipment, linkedOrder?.orderNumber);
    }

    return shipment;
  }

  /**
   * Request Courier Pickup
   */
  static async requestPickup(shipmentId: string): Promise<any> {
    const shipment = await ShipmentModel.findById(shipmentId);
    if (!shipment) {
      throw new NotFoundError("Shipment");
    }

    if (shipment.provider === "manual") {
      shipment.pickupStatus = "PICKED";
      await shipment.save();
      return { success: true, message: "Manual pickup recorded" };
    }

    const providerInstance = ShippingProviderFactory.create(shipment.provider);
    const result = await providerInstance.requestPickup(shipment.providerShipmentId || shipment.awb || "");

    if (result.success) {
      shipment.pickupStatus = "SCHEDULED";
      await shipment.save();
    }

    return result;
  }

  /**
   * Check Pincode Serviceability with Redis Caching & Fast Parallel Provider Lookup
   */
  static async checkServiceability(deliveryPincode: string, weightKg: number = 0.5, isCod: boolean = false) {
    const cleanPincode = (deliveryPincode || "").trim();
    const isValidIndianPincode = /^[1-9][0-9]{5}$/.test(cleanPincode);

    // If pincode is not 6 digits, it cannot be serviced
    if (!isValidIndianPincode) {
      return {
        serviceable: false,
        codAvailable: false,
        message: "Please enter a valid 6-digit Indian PIN code",
      };
    }

    const isPlaceholder = (val?: string) =>
      !val ||
      val.includes("example.com") ||
      val.includes("your_") ||
      val.includes("placeholder") ||
      val.trim() === "";

    const hasConfiguredCredentials = Boolean(
      (!isPlaceholder(ENV.SHIPROCKET_EMAIL) && !isPlaceholder(ENV.SHIPROCKET_PASSWORD)) ||
      !isPlaceholder(ENV.DELHIVERY_API_KEY) ||
      !isPlaceholder(ENV.XPRESSBEES_API_KEY)
    );

    // 1. If carrier API credentials are not yet configured (e.g. dev/sandbox testing or flat rate delivery),
    // verify against our master database of 19,586 authentic Indian Post Office PIN codes!
    if (!hasConfiguredCredentials) {
      const pincodeDoc = await PincodeService.findByPincodeOrNull(cleanPincode);
      if (!pincodeDoc) {
        return {
          serviceable: false,
          codAvailable: false,
          message: `PIN code ${cleanPincode} is not a valid Indian postal location`,
        };
      }
      return {
        serviceable: true,
        codAvailable: true,
        provider: "standard",
        district: pincodeDoc.district,
        state: pincodeDoc.state,
      };
    }

    const exactCacheKey = `shipping:serviceability:${cleanPincode}:${weightKg}:${isCod}`;
    const pinCacheKey = `shipping:serviceability:pin:${cleanPincode}:cod_${isCod}`;
    const generalPinCacheKey = `shipping:serviceability:pin:${cleanPincode}:cod_false`;

    const [cachedExact, cachedPin, cachedGeneral] = await Promise.all([
      getCache(exactCacheKey),
      getCache(pinCacheKey),
      !isCod ? Promise.resolve(null) : getCache(generalPinCacheKey),
    ]);

    const fastCached =
      (cachedExact && (cachedExact as any).serviceable ? cachedExact : null) ||
      (cachedPin && (cachedPin as any).serviceable ? cachedPin : null) ||
      (!isCod || (cachedGeneral && (cachedGeneral as any).serviceable && (cachedGeneral as any).codAvailable)
        ? cachedGeneral && (cachedGeneral as any).serviceable
          ? cachedGeneral
          : null
        : null);

    if (fastCached) {
      return fastCached;
    }

    const providers = ShippingProviderFactory.getAllProviders();
    let serviceable = false;
    let codAvailable = false;
    let fastestDays = 999;
    let selectedProvider = "standard";
    let hasLiveSuccessfulResponse = false;

    const SERVICEABILITY_BUDGET_MS = 2500;
    await new Promise<void>((resolve) => {
      let settled = false;
      const eligibleProviders = providers.filter((p) => typeof p.checkServiceability === "function");
      if (eligibleProviders.length === 0) {
        resolve();
        return;
      }

      let remaining = eligibleProviders.length;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(budgetTimer);
        resolve();
      };

      const budgetTimer = setTimeout(finish, SERVICEABILITY_BUDGET_MS);

      for (const provider of eligibleProviders) {
        Promise.resolve()
          .then(() => provider.checkServiceability!(cleanPincode, weightKg, isCod))
          .then((res) => {
            if (!settled && res) {
              hasLiveSuccessfulResponse = true;
              if (res.serviceable) {
                serviceable = true;
                if (res.codAvailable) codAvailable = true;
                if (res.estimatedDays && res.estimatedDays < fastestDays) {
                  fastestDays = res.estimatedDays;
                  selectedProvider = res.provider;
                }
                // Short-circuit as soon as a live provider confirms serviceability (and COD if required)
                if (!isCod || res.codAvailable) {
                  finish();
                  return;
                }
              }
            }
          })
          .catch((err: any) => {
            logger.warn(`Serviceability check failed for a provider: ${err?.message || "unknown"}`);
          })
          .finally(() => {
            remaining--;
            if (remaining <= 0) {
              finish();
            }
          });
      }
    });

    // 2. If live provider APIs were unreachable, slow (>2.5s), or failed authentication,
    // check against our verified master database of 19,586 Indian Post Office PIN codes!
    if (!hasLiveSuccessfulResponse) {
      const pincodeDoc = await PincodeService.findByPincodeOrNull(cleanPincode);
      if (pincodeDoc) {
        const fallbackResult = {
          serviceable: true,
          codAvailable: true,
          provider: "standard",
          district: pincodeDoc.district,
          state: pincodeDoc.state,
        };
        await Promise.all([
          setCache(exactCacheKey, fallbackResult, 1800),
          setCache(pinCacheKey, fallbackResult, 1800),
        ]);
        return fallbackResult;
      }
      return {
        serviceable: false,
        codAvailable: false,
        message: `PIN code ${cleanPincode} is not a valid Indian postal location`,
      };
    }

    const result = {
      serviceable,
      codAvailable,
      estimatedDays: fastestDays === 999 ? undefined : fastestDays,
      provider: selectedProvider,
    };

    // Cache successful serviceability for 24 hours across both weight-specific and weight-agnostic keys
    if (serviceable) {
      await Promise.all([
        setCache(exactCacheKey, result, 86400),
        setCache(pinCacheKey, result, 86400),
      ]);
    }
    return result;
  }

  /**
   * Handle Webhook from Shiprocket / Delhivery / Xpressbees
   * Automatically syncs:
   * 1. AWB & Live Tracking Status
   * 2. Pickup Warehouse chosen in Courier Dashboard (Shiprocket / Delhivery / Xpressbees)
   * 3. Order Origin State for Intra-State vs Inter-State GST Tax Invoices
   */
  static async handleWebhook(
    provider: string,
    payload: any,
    headers: Record<string, string>,
    rawBody?: string
  ): Promise<void> {
    const providerKey = String(provider || "").trim().toLowerCase();
    const providerInstance = ShippingProviderFactory.create(providerKey);
    const isValid = providerInstance.verifyWebhookSignature(payload, headers, rawBody);
    if (!isValid) {
      throw new AppError("Invalid webhook signature", 401);
    }

    const safePayload = payload && typeof payload === "object" ? payload : {};
    logger.info(`[ShipmentService] Processing webhook for provider: ${providerKey}`);

    // Universal normalization across courier payloads (including empty dashboard test pings)
    let orderRef: string | undefined;
    let awb: string | undefined;
    let courierName: string | undefined;
    let currentStatusRaw: string = "";
    let pickupLocationName: string | undefined;
    let pickupLocationId: string | undefined;
    let pickupPincode: string | undefined;
    let pickupState: string | undefined;
    let pickupCity: string | undefined;

    let scanLocation: string | undefined;
    let scanMessage: string | undefined;
    let scanTimestamp: Date | undefined;
    let rawProviderStatusText: string | undefined;
    let rawEtd: unknown;

    if (providerKey === "shiprocket") {
      orderRef = safePayload.channel_order_id || safePayload.order_id;
      awb = safePayload.awb || safePayload.awb_code;
      courierName = safePayload.courier_name;
      rawProviderStatusText = safePayload.current_status || safePayload.shipment_status || safePayload.status;
      currentStatusRaw = String(rawProviderStatusText || "").toLowerCase();
      pickupLocationName = String(safePayload.pickup_location || safePayload.pickup_location_name || safePayload.origin || "").trim();
      pickupLocationId = safePayload.pickup_location_id ? String(safePayload.pickup_location_id) : undefined;
      pickupPincode = safePayload.pickup_pincode || safePayload.origin_pincode;
      pickupState = safePayload.pickup_state || safePayload.origin_state;
      pickupCity = safePayload.pickup_city || safePayload.origin_city;
      scanLocation = safePayload.scans?.[0]?.location || pickupCity || undefined;
      scanMessage = safePayload.scans?.[0]?.activity || safePayload.current_status || undefined;
      rawEtd = safePayload.etd || safePayload.edd || safePayload.estimated_delivery_date;
      if (safePayload.current_timestamp || safePayload.scans?.[0]?.date) {
        const d = new Date(safePayload.current_timestamp || safePayload.scans?.[0]?.date);
        if (!Number.isNaN(d.getTime())) scanTimestamp = d;
      }
    } else if (providerKey === "delhivery") {
      // Support both flat payloads and Delhivery Push API nested `{ Shipment: { ... } }` format
      const dlv = safePayload.Shipment && typeof safePayload.Shipment === "object" ? safePayload.Shipment : safePayload;
      const dlvStatus = dlv.Status && typeof dlv.Status === "object" ? dlv.Status : undefined;
      orderRef = dlv.ReferenceNo || safePayload.ref_num || safePayload.order_id || safePayload.client;
      awb = dlv.AWB || safePayload.waybill || safePayload.awb;
      courierName = "Delhivery";
      rawProviderStatusText = dlvStatus?.Status || safePayload.status || safePayload.current_status;
      currentStatusRaw = String(rawProviderStatusText || "").toLowerCase();
      pickupLocationName = String(dlv.PickupLocation || safePayload.pickup_location || safePayload.origin || "").trim();
      pickupPincode = dlv.OriginPincode || safePayload.origin_pincode || safePayload.pickup_pincode;
      pickupState = dlv.OriginState || safePayload.origin_state || safePayload.pickup_state;
      pickupCity = dlvStatus?.StatusLocation || dlv.OriginCity || safePayload.origin_city || safePayload.pickup_city;
      scanLocation = dlvStatus?.StatusLocation || pickupCity || undefined;
      scanMessage = dlvStatus?.Instructions || dlvStatus?.Status || safePayload.status || undefined;
      rawEtd = dlv.ExpectedDeliveryDate || dlv.PromisedDeliveryDate || safePayload.expected_delivery_date;
      if (dlvStatus?.StatusDateTime) {
        const d = new Date(dlvStatus.StatusDateTime);
        if (!Number.isNaN(d.getTime())) scanTimestamp = d;
      }
    } else if (providerKey === "xpressbees") {
      const xb = safePayload.data && typeof safePayload.data === "object" ? { ...safePayload, ...safePayload.data } : safePayload;
      orderRef = xb.order_number || xb.order_id;
      awb = xb.awb || xb.awb_number || xb.tracking_id;
      courierName = "Xpressbees";
      rawProviderStatusText = xb.status || xb.current_status;
      currentStatusRaw = String(rawProviderStatusText || "").toLowerCase();
      pickupLocationName = String(xb.pickup_location || xb.origin || "").trim();
      pickupLocationId = xb.warehouse_id || xb.pickup_location_id;
      pickupPincode = xb.origin_pincode || xb.pickup_pincode;
      pickupState = xb.origin_state || xb.pickup_state;
      pickupCity = xb.location || xb.origin_city;
      scanLocation = xb.location || pickupCity || undefined;
      scanMessage = xb.activity || xb.message || xb.status || xb.current_status || undefined;
      rawEtd = xb.expected_delivery || xb.estimated_delivery_date || xb.edd;
      if (xb.status_time || xb.status_date) {
        const d = new Date(xb.status_time || xb.status_date);
        if (!Number.isNaN(d.getTime())) scanTimestamp = d;
      }
    }

    let webhookAuditRecord: any = null;
    if (mongoose.connection?.readyState === 1 && (orderRef || awb || currentStatusRaw)) {
      const headerEventId = String(
        headers?.["x-shiprocket-event-id"] ||
          headers?.["x-delhivery-event-id"] ||
          headers?.["x-xpressbees-event-id"] ||
          headers?.["x-webhook-id"] ||
          safePayload.event_id ||
          safePayload.id ||
          ""
      ).trim();
      const eventDigest = crypto
        .createHash("sha256")
        .update(
          JSON.stringify({
            providerKey,
            orderRef: orderRef || "",
            awb: awb || "",
            status: currentStatusRaw,
            timestamp:
              safePayload.current_timestamp ||
              safePayload.Shipment?.Status?.StatusDateTime ||
              safePayload.data?.status_time ||
              "",
            pickupLocationName: pickupLocationName || "",
          })
        )
        .digest("hex")
        .slice(0, 24);
      const providerEventId = headerEventId || `${providerKey}:${eventDigest}`;
      try {
        webhookAuditRecord = await ShippingWebhookEventModel.create({
          provider: providerKey,
          providerEventId,
          awb,
          payload: safePayload,
          status: "PENDING",
        });
      } catch (auditErr: any) {
        if (auditErr?.code === 11000) {
          logger.info(`[ShipmentService] Duplicate ${providerKey} webhook event ${providerEventId} ignored`);
          return;
        }
        logger.warn(`[ShipmentService] Could not persist webhook audit event: ${auditErr?.message || auditErr}`);
      }
    }

    try {
      // Resolve Order in DB (strip optional -REV-xxxx or -EX-xxxx suffix for exchange shipments)
      let order: any = null;
    if (orderRef) {
      const baseOrderRef = String(orderRef).replace(/-(REV|EX)(-\d+)?$/i, "");
      order = await OrderModel.findOne({
        $or: [
          { orderNumber: orderRef },
          { orderNumber: baseOrderRef },
          ...(mongoose.Types.ObjectId.isValid(orderRef) ? [{ _id: orderRef }] : []),
        ],
      });
    }

    // Resolve Shipment in DB
    let shipment: any = null;
    const shipmentQuery: any[] = [];
    if (awb) shipmentQuery.push({ awb });
    if (orderRef) shipmentQuery.push({ providerOrderId: orderRef });
    if (order && shipmentQuery.length === 0) shipmentQuery.push({ orderId: String(order._id) });
    if (orderRef && shipmentQuery.length === 0) shipmentQuery.push({ orderId: orderRef });

    if (shipmentQuery.length > 0) {
      shipment = await ShipmentModel.findOne({ $or: shipmentQuery }, undefined, {
        sort: { createdAt: -1 },
      });
    }

    if (!shipment && order) {
      shipment = await ShipmentModel.findOne({ orderId: String(order._id) }, undefined, {
        sort: { createdAt: -1 },
      });
    }

    if (!order && shipment?.orderId) {
      order = await OrderModel.findById(shipment.orderId);
    }

    // Match or Register Warehouse selected in Courier Dashboard
    let matchedWarehouse: any = null;
    if (pickupLocationName || pickupLocationId || pickupPincode) {
      const whQueries: any[] = [];
      if (providerKey === "shiprocket" && pickupLocationName) {
        whQueries.push({ shiprocketLocationId: pickupLocationName });
      }
      if (providerKey === "delhivery" && pickupLocationName) {
        whQueries.push({ delhiveryWarehouseName: pickupLocationName });
      }
      if (providerKey === "xpressbees" && pickupLocationId) {
        whQueries.push({ xpressbeesWarehouseId: pickupLocationId });
      }
      if (pickupLocationName) {
        const escapedPickupName = pickupLocationName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        whQueries.push({ name: new RegExp(`^${escapedPickupName}$`, "i") });
        whQueries.push({ warehouseCode: new RegExp(`^${escapedPickupName}$`, "i") });
      }
      if (pickupPincode) {
        whQueries.push({ pincode: String(pickupPincode).trim() });
      }

      if (whQueries.length > 0) {
        matchedWarehouse = await WarehouseModel.findOne({ $or: whQueries }).lean();
      }

      // Auto-register warehouse if new pickup location & state arrived from courier
      if (!matchedWarehouse && pickupLocationName && pickupState) {
        try {
          matchedWarehouse = await WarehouseModel.create({
            name: pickupLocationName,
            warehouseCode: pickupLocationName.toUpperCase().replace(/[^A-Z0-9]/g, "_").slice(0, 15) || "WH_" + Date.now(),
            contactPerson: "Courier Dispatch Hub",
            phone: "0000000000",
            email: "logistics@store4riders.com",
            addressLine1: pickupLocationName,
            city: pickupCity || pickupState,
            state: pickupState,
            pincode: pickupPincode ? String(pickupPincode).trim() : "411001",
            shiprocketLocationId: provider === "shiprocket" ? pickupLocationName : undefined,
            delhiveryWarehouseName: provider === "delhivery" ? pickupLocationName : undefined,
            xpressbeesWarehouseId: provider === "xpressbees" ? pickupLocationId : undefined,
            isDefault: false,
            isActive: true,
          });
          logger.info(`[ShipmentService] Auto-registered warehouse '${pickupLocationName}' in '${pickupState}' from ${provider} webhook`);
        } catch (err: any) {
          logger.warn(`[ShipmentService] Could not auto-create warehouse: ${err.message}`);
        }
      }
    }

    if (shipment) {
      if (awb && !shipment.awb) shipment.awb = awb;
      if (courierName) shipment.courierName = courierName;
      shipment.providerStatus = rawProviderStatusText || payload.current_status || payload.status || shipment.providerStatus;

      const parsedWebhookEtd = this.parseValidEtdDate(rawEtd);
      if (parsedWebhookEtd) {
        shipment.estimatedDeliveryDate = parsedWebhookEtd;
      }

      if (matchedWarehouse) {
        shipment.warehouseId = String(matchedWarehouse._id);
      }

      const isReverseShipment = shipment.shipmentType === "reverse";
      const isExchangeForwardShipment = Boolean(
        shipment.idempotencyKey?.startsWith("exchange_fwd_") ||
        (order?.exchangeDetails?.replacementShipmentId &&
          String(order.exchangeDetails.replacementShipmentId) === String(shipment._id))
      );

      const prevWebhookStatus = shipment.status;
      const prevWebhookEtdMs = shipment.estimatedDeliveryDate ? new Date(shipment.estimatedDeliveryDate).getTime() : 0;
      const prevWebhookAwb = shipment.awb || "";
      const prevWebhookCourier = shipment.courierName || "";

      const mappedStatus = this.normalizeCourierStatus(currentStatusRaw);
      await this.applyNormalizedShipmentTransition({
        shipment,
        mappedStatus,
        isReverse: isReverseShipment,
        isExchangeFwd: isExchangeForwardShipment,
        order,
        providerKey,
      });

      await shipment.save();
      logger.info(`[ShipmentService] Updated shipment status from ${provider} webhook to ${shipment.status}`);

      const nextWebhookEtdMs = shipment.estimatedDeliveryDate ? new Date(shipment.estimatedDeliveryDate).getTime() : 0;
      if (
        shipment.status !== prevWebhookStatus ||
        nextWebhookEtdMs !== prevWebhookEtdMs ||
        (shipment.awb || "") !== prevWebhookAwb ||
        (shipment.courierName || "") !== prevWebhookCourier
      ) {
        this.notifySnapmintTrackingIfEligible(shipment, order);
      }

      if (mongoose.connection?.readyState === 1 && mappedStatus) {
        try {
          const { ShippingTrackingEventModel } = await import("./models/shipping-tracking-event.model");
          const evTs = scanTimestamp || new Date();
          await ShippingTrackingEventModel.updateOne(
            {
              shipmentId: String(shipment._id),
              internalState: shipment.status,
              eventTimestamp: evTs,
            },
            {
              $setOnInsert: {
                shipmentId: String(shipment._id),
                awb: shipment.awb,
                provider: providerKey,
                internalState: shipment.status,
                providerState: shipment.providerStatus || currentStatusRaw,
                location: scanLocation || "",
                message: scanMessage || shipment.providerStatus || shipment.status,
                eventTimestamp: evTs,
              },
            },
            { upsert: true }
          );
        } catch {
          // Non-fatal timeline history insert
        }
      }

      this.publishShipmentUpdatedEvent(shipment, order?.orderNumber);
    }

      // Sync Order warehouse and invalidate cached invoice URL (skip overriding main order warehouse on reverse pickup webhooks)
      if (order && matchedWarehouse && shipment?.shipmentType !== "reverse") {
        const warehouseNote = {
          text: `Dispatch warehouse synced from ${providerKey.toUpperCase()} Dashboard: ${matchedWarehouse.name} (${matchedWarehouse.state} - ${matchedWarehouse.pincode})`,
          author: "system",
          timestamp: new Date(),
        };
        const alreadySameWarehouse =
          String(order.warehouseId || "") === String(matchedWarehouse._id) &&
          Array.isArray(order.notes) &&
          order.notes.some((n: any) => n?.text === warehouseNote.text);

        if (!alreadySameWarehouse) {
          order.warehouseId = String(matchedWarehouse._id);
          order.invoiceUrl = undefined; // Invalidate cached invoice URL so PDF regenerates with live warehouse origin state
          if (!order.notes) order.notes = [];
          order.notes.push(warehouseNote);
          if (typeof order.save === "function") {
            await order.save();
          } else if (order._id) {
            await OrderModel.findByIdAndUpdate(order._id, {
              $set: { warehouseId: String(matchedWarehouse._id) },
              $unset: { invoiceUrl: 1 },
              $push: { notes: warehouseNote },
            });
          }
          logger.info(`[ShipmentService] Order ${order.orderNumber} warehouse updated to ${matchedWarehouse.name} (${matchedWarehouse.state})`);
        }
      }

      if (webhookAuditRecord) {
        webhookAuditRecord.status = "PROCESSED";
        webhookAuditRecord.shipmentId = shipment ? String(shipment._id) : undefined;
        webhookAuditRecord.processedAt = new Date();
        await webhookAuditRecord.save().catch(() => {});
      }
    } catch (webhookErr: any) {
      if (webhookAuditRecord) {
        webhookAuditRecord.status = "FAILED";
        webhookAuditRecord.errorReason = webhookErr?.message || "Webhook processing failed";
        await webhookAuditRecord.save().catch(() => {});
      }
      throw webhookErr;
    }
  }
}
