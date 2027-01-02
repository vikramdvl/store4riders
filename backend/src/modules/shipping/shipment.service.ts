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
import {
  clearOrderNotificationIssue,
  recordOrderNotificationIssue,
  sendOrderShippedWhatsApp,
  sendOrderShippedWhatsAppOnce,
  sendOrderReachedDestinationHubWhatsApp,
  sendOrderDeliveredWhatsApp,
  sendOrderDeliveredWhatsAppOnce,
  sendInvoicePdfWhatsApp,
  sendExchangeUpdateWhatsApp,
} from "../../core/notifications/whatsapp";
import { addEmailJob, QueuedAttachment } from "../../core/queue/email.queue";
import { isEmailConfigured } from "../../core/email/ses";
import {
  EmailSubjects,
  getInlineBrandLogoBase64,
  renderDestinationHubEmail,
  renderOrderDeliveredEmail,
  renderShipmentDispatchedEmail,
  renderTransactionalNoticeEmail,
} from "../../core/email/emailTemplates";
import { UserRepository } from "../user/user.repository";
import { getCache, setCache } from "../../core/cache/redis";
import { ENV } from "../../core/config/env";
import { SettingRepository } from "../settings/setting.repository";
import {
  estimateOrderPackageDimensions,
  calculateVolumetricWeight,
  calculateChargeableWeight,
  validateCustomerEmail,
  extractValidCustomerEmail,
  type IPackageSpecInputItem,
  type IPackageBoxPreset,
} from "@store4riders/shared-utils";

export class ShipmentService {
  /**
   * Non-fatally probes the courier provider for a pre-pickup forward shipment's live status
   * and marks it CANCELLED locally if it was already cancelled on the courier's own dashboard.
   */
  private static async probeAndMarkRemoteCancellation(
    shipment: any,
    options?: { markPendingSuperseded?: boolean; supersededReason?: string }
  ): Promise<boolean> {
    if (!shipment || shipment.shipmentType === "reverse") return false;
    const upperStatus = String(shipment.status || "").toUpperCase();
    if (["CANCELLED", "FAILED", "DELIVERED", "RTO_DELIVERED", "LOST", "DAMAGED", "DESTROYED", "DISPOSED_OFF"].includes(upperStatus)) {
      return upperStatus === "CANCELLED";
    }
    if (["PENDING", "UNKNOWN"].includes(upperStatus)) {
      if (!options?.markPendingSuperseded) return false;
      shipment.status = "CANCELLED";
      shipment.providerStatus = options.supersededReason || "Superseded by new shipment";
      await shipment.save();
      return true;
    }
    if (!["SHIPMENT_CREATED", "AWB_ASSIGNED", "READY_TO_SHIP"].includes(upperStatus)) {
      return false;
    }

    const providerKey = String(shipment.provider || "").trim().toLowerCase();
    if (!providerKey || providerKey === "manual") return false;

    let remotelyCancelled = false;
    try {
      const providerInstance: any = ShippingProviderFactory.create(providerKey);
      if (!providerInstance) return false;

      if (providerKey === "shiprocket") {
        const orderIdToQuery = shipment.providerOrderId || shipment.providerShipmentId || shipment.shipmentId;
        if (orderIdToQuery && typeof providerInstance.getOrderDetails === "function") {
          const details = await providerInstance.getOrderDetails(String(orderIdToQuery)).catch(() => null);
          if (details) {
            const rawShipments = details?.shipments;
            const shipmentList = Array.isArray(rawShipments) ? rawShipments : rawShipments ? [rawShipments] : [];
            const matchingShip = shipment.providerShipmentId
              ? shipmentList.find((s: any) => String(s?.id || s?.shipment_id || "") === String(shipment.providerShipmentId))
              : shipmentList[0];
            const rawSrStatus = String(
              matchingShip?.status || details?.status || details?.shipment_status || ""
            ).trim();
            if (Number(details?.status_code) === 5 || this.normalizeCourierStatus(rawSrStatus) === "CANCELLED") {
              remotelyCancelled = true;
            }
          }
        }
      } else if (providerKey === "delhivery") {
        if (shipment.awb && typeof providerInstance.getTrackingInfo === "function") {
          const track = await providerInstance.getTrackingInfo(String(shipment.awb)).catch(() => null);
          if (track?.success && this.normalizeCourierStatus(track.currentStatus) === "CANCELLED") {
            remotelyCancelled = true;
          }
        } else if (typeof providerInstance.getShipmentByReference === "function") {
          let refToQuery = shipment.providerOrderId;
          if (!refToQuery && shipment.orderId) {
            const ord: any = await OrderModel.findById(shipment.orderId).select("orderNumber").lean().exec().catch(() => null);
            refToQuery = ord?.orderNumber;
          }
          if (refToQuery) {
            const refRes = await providerInstance.getShipmentByReference(String(refToQuery)).catch(() => null);
            if (refRes?.status && this.normalizeCourierStatus(refRes.status) === "CANCELLED") {
              remotelyCancelled = true;
            }
          }
        }
      } else if (providerKey === "xpressbees") {
        const xbId = shipment.providerShipmentId || shipment.shipmentId;
        if (xbId && typeof providerInstance.getShipmentDetails === "function") {
          const details = await providerInstance.getShipmentDetails(String(xbId)).catch(() => null);
          if (details?.status && this.normalizeCourierStatus(details.status) === "CANCELLED") {
            remotelyCancelled = true;
          }
        }
        if (!remotelyCancelled && shipment.awb && typeof providerInstance.getTrackingInfo === "function") {
          const track = await providerInstance.getTrackingInfo(String(shipment.awb)).catch(() => null);
          if (track?.success && this.normalizeCourierStatus(track.currentStatus) === "CANCELLED") {
            remotelyCancelled = true;
          }
        }
      }
    } catch {
      return false;
    }

    if (!remotelyCancelled) return false;

    shipment.status = "CANCELLED";
    shipment.providerStatus = `Cancelled in ${providerKey.toUpperCase()} Dashboard`;
    await shipment.save();

    const linkedOrder = shipment.orderId
      ? await OrderModel.findById(shipment.orderId).lean().exec().catch(() => null)
      : null;
    await this.handleForwardShipmentCancelled(
      shipment,
      linkedOrder,
      `Shipment cancelled in ${providerKey.toUpperCase()} Dashboard`
    );
    return true;
  }

  /**
   * Non-fatally reconciles any older pre-pickup forward shipments on an order after a new
   * forward shipment has been created/linked so stale cancelled shipments do not stay active.
   */
  private static async reconcileOlderPrePickupShipments(orderId: string, activeShipmentId: string): Promise<void> {
    if (!orderId || typeof ShipmentModel.find !== "function") return;
    try {
      const query: any = ShipmentModel.find({
        orderId: String(orderId),
        _id: { $ne: activeShipmentId },
        shipmentType: { $ne: "reverse" },
        status: { $in: ["PENDING", "UNKNOWN", "SHIPMENT_CREATED", "AWB_ASSIGNED", "READY_TO_SHIP"] },
      });
      const olderShipments =
        query && typeof query.exec === "function"
          ? await query.exec()
          : await query;
      if (!Array.isArray(olderShipments) || olderShipments.length === 0) return;

      for (const oldShip of olderShipments) {
        if (!oldShip || String(oldShip._id) === String(activeShipmentId)) continue;
        if (String(oldShip.idempotencyKey || "").startsWith("exchange_fwd_")) continue;
        await this.probeAndMarkRemoteCancellation(oldShip, {
          markPendingSuperseded: true,
          supersededReason: "Superseded by newly linked shipment",
        }).catch(() => false);
      }
    } catch {
      // Non-fatal cleanup
    }
  }

  /**
   * Resolves an Order from raw courier reference strings, stripping leading '#' and
   * common clone / re-shipment suffixes (-R1, -1, _1, (1), -DUP, -NEW, -RESHIP).
   */
  private static async resolveOrderFromWebhookRefs(rawRefs: Array<string | undefined>): Promise<any> {
    const orderNumberCandidates = new Set<string>();
    const objectIdCandidates = new Set<string>();

    for (const raw of rawRefs) {
      const trimmed = String(raw || "").trim();
      if (!trimmed) continue;

      const withoutHash = trimmed.replace(/^#+/, "").trim();
      for (const candidate of [trimmed, withoutHash]) {
        if (!candidate) continue;
        orderNumberCandidates.add(candidate);

        if (mongoose.Types.ObjectId.isValid(candidate)) {
          objectIdCandidates.add(candidate);
        }

        const stripped = candidate
          .replace(/\s*\(\d+\)\s*$/i, "")
          .replace(/(?:-(?:REV|EX|R\d+|RESHIP|NEW|DUP|COPY|WH\d+|\d+))+$/i, "")
          .replace(/(?:_(?:R\d+|RESHIP|NEW|DUP|COPY|\d+))+$/i, "")
          .trim();
        if (stripped) {
          orderNumberCandidates.add(stripped);
        }

        const canonicalMatch = candidate.match(/(OD-S4R-[A-Z0-9]+)/i);
        if (canonicalMatch?.[1]) {
          orderNumberCandidates.add(canonicalMatch[1].toUpperCase());
          orderNumberCandidates.add(canonicalMatch[1]);
        }
      }
    }

    if (orderNumberCandidates.size === 0 && objectIdCandidates.size === 0) {
      return null;
    }

    const orClauses: any[] = [];
    for (const num of orderNumberCandidates) {
      orClauses.push({ orderNumber: num });
    }
    for (const oid of objectIdCandidates) {
      orClauses.push({ _id: oid });
    }

    return OrderModel.findOne({ $or: orClauses });
  }

  /**
   * Checks whether an existing shipment document is compatible with an incoming webhook
   * rather than being a superseded/cancelled/other-warehouse shipment caught via orderId fallback.
   */
  private static isCompatibleWebhookShipment(
    candidate: any,
    params: {
      providerKey: string;
      awb?: string;
      shipmentIdRef?: string;
      srOrderId?: string;
      isReverseOrderRef: boolean;
      isExchangeOrderRef: boolean;
      matchedByDirectId: boolean;
    }
  ): boolean {
    if (!candidate) return false;
    const {
      providerKey,
      awb,
      shipmentIdRef,
      srOrderId,
      isReverseOrderRef,
      isExchangeOrderRef,
      matchedByDirectId,
    } = params;

    const candStatus = String(candidate.status || "").toUpperCase();
    const candPid = String(candidate.providerShipmentId || candidate.shipmentId || "").trim();
    const candAwb = String(candidate.awb || "").trim();
    const candProviderOrderId = String(candidate.providerOrderId || "").trim();
    const candProvider = String(candidate.provider || "").trim().toLowerCase();
    const candIsReverse = candidate.shipmentType === "reverse";
    const candIsExchangeFwd = Boolean(String(candidate.idempotencyKey || "").startsWith("exchange_fwd_"));

    // Never allow a webhook with a different AWB or shipment_id to hijack a different shipment
    if (awb && candAwb && candAwb !== awb) return false;
    if (shipmentIdRef && candPid && candPid !== shipmentIdRef) return false;

    if (matchedByDirectId) {
      return true;
    }

    // Fallback (orderId / orderRef) must never resurrect cancelled/failed shipments or cross providers
    if (["CANCELLED", "FAILED"].includes(candStatus)) return false;
    if (isReverseOrderRef !== candIsReverse) return false;
    if (isExchangeOrderRef !== candIsExchangeFwd) return false;
    if (candProvider && candProvider !== providerKey && !["PENDING", "UNKNOWN"].includes(candStatus)) {
      return false;
    }
    if (srOrderId && candProviderOrderId && candProviderOrderId !== srOrderId && !["PENDING", "UNKNOWN"].includes(candStatus)) {
      return false;
    }

    return true;
  }

  /**
   * Resolves or auto-registers a Warehouse document from courier pickup location fields.
   */
  private static async resolveOrAutoRegisterWarehouse(params: {
    providerKey: string;
    providerRaw: string;
    pickupLocationName?: string;
    pickupLocationId?: string;
    pickupPincode?: string;
    pickupState?: string;
    pickupCity?: string;
  }): Promise<any> {
    const {
      providerKey,
      providerRaw,
      pickupLocationName,
      pickupLocationId,
      pickupPincode,
      pickupState,
      pickupCity,
    } = params;

    if (!pickupLocationName && !pickupLocationId && !pickupPincode) {
      return null;
    }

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

    let matchedWarehouse: any = null;
    if (whQueries.length > 0) {
      matchedWarehouse = await WarehouseModel.findOne({ $or: whQueries }).lean();
    }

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
          shiprocketLocationId: providerRaw === "shiprocket" ? pickupLocationName : undefined,
          delhiveryWarehouseName: providerRaw === "delhivery" ? pickupLocationName : undefined,
          xpressbeesWarehouseId: providerRaw === "xpressbees" ? pickupLocationId : undefined,
          isDefault: false,
          isActive: true,
        });
        logger.info(`[ShipmentService] Auto-registered warehouse '${pickupLocationName}' in '${pickupState}' from ${providerRaw} webhook`);
      } catch (err: any) {
        logger.warn(`[ShipmentService] Could not auto-create warehouse: ${err.message}`);
      }
    }

    return matchedWarehouse;
  }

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

    if (order?.cancellationRequest?.status === "pending") {
      throw new AppError(
        `Cannot dispatch order #${order.orderNumber} while a customer cancellation request is pending review. Please approve or reject the cancellation request first.`,
        409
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
      recipientEmail?: string;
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

    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const shipmentScope = await EdgistifyService.resolveShipmentScope(order);
    if (shipmentScope.mode === "edgistify") {
      throw new AppError(
        shipmentScope.blockedReason || "This order contains only Rynox/Cramster items fulfilled by Edgistify.",
        400
      );
    }
    const shippableItems = shipmentScope.mode === "mixed" ? shipmentScope.items : order.items;
    const shippableTotalAmount =
      shipmentScope.mode === "mixed"
        ? shipmentScope.totalAmount
        : order.pricing?.codAmountToCollect || order.pricing?.total || 0;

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

    const recipientEmailOverride = await this.applyRecipientEmailOverride(order, orderId, opts.recipientEmail);

    // Check if an active forward shipment already exists for this order (ignore CANCELLED / FAILED)
    let existingShipment = await ShipmentModel.findOne(
      {
        orderId: String(order._id),
        shipmentType: { $ne: "reverse" },
        status: { $nin: ["CANCELLED", "FAILED"] },
      },
      undefined,
      { sort: { createdAt: -1 } }
    );
    if (existingShipment && existingShipment.provider === "shiprocket" && existingShipment.providerShipmentId) {
      const existingWhId = existingShipment.warehouseId ? String(existingShipment.warehouseId) : "";
      const requestedDiffWarehouse = Boolean(warehouseId && existingWhId && String(warehouseId) !== existingWhId);
      const existingStatusUpper = String(existingShipment.status || "").toUpperCase();
      const shouldProbeRemoteCancel =
        requestedDiffWarehouse ||
        ["SHIPMENT_CREATED", "AWB_ASSIGNED", "READY_TO_SHIP"].includes(existingStatusUpper);

      if (shouldProbeRemoteCancel) {
        const wasCancelledRemotely = await this.probeAndMarkRemoteCancellation(existingShipment);
        if (wasCancelledRemotely) {
          existingShipment = null;
        }
      }

      if (existingShipment && requestedDiffWarehouse) {
        throw new AppError(
          `An active SHIPROCKET shipment already exists for this order${existingShipment.awb ? ` (AWB: ${existingShipment.awb})` : ""}. Cancel it first before pushing from another warehouse.`,
          400
        );
      }

      if (existingShipment) {
        return {
          shipment: existingShipment,
          message: "Order already pushed to Shiprocket",
        };
      }
    }
    if (
      existingShipment &&
      !["PENDING", "UNKNOWN"].includes(String(existingShipment.status || "").toUpperCase())
    ) {
      const wasCancelledRemotely = await this.probeAndMarkRemoteCancellation(existingShipment);
      if (wasCancelledRemotely) {
        existingShipment = null;
      } else {
        throw new AppError(
          `An active ${String(existingShipment.provider || "courier").toUpperCase()} shipment already exists for this order. Cancel it first before pushing to Shiprocket.`,
          400
        );
      }
    }

    const priorCancelledSrCount =
      typeof ShipmentModel.countDocuments === "function"
        ? await ShipmentModel.countDocuments({
            orderId: String(order._id),
            provider: "shiprocket",
            shipmentType: { $ne: "reverse" },
            status: "CANCELLED",
          })
        : 0;
    const shiprocketOrderNumber =
      priorCancelledSrCount > 0
        ? `${order.orderNumber}-R${priorCancelledSrCount}`
        : order.orderNumber;

    // Determine package weight & dimensions: user-provided > product/variant DB specs + warehouse presets > defaults
    const plainOrderForDims =
      shipmentScope.mode === "mixed"
        ? { ...(typeof order.toObject === "function" ? order.toObject() : order), items: shippableItems }
        : order;
    const resolvedDims = await this.resolveOrderPackageDimensions(plainOrderForDims, {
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
      skuList: (shippableItems || []).map((i: any) => i.sku).filter(Boolean),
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

    const customerEmail = recipientEmailOverride || (await this.resolveOrderEmailRecipient(order)) || "";

    const input: CreateShipmentInput = {
      orderId: String(order._id),
      orderNumber: shiprocketOrderNumber,
      paymentMethod: order.paymentMethod === "cod" ? "cod" : "prepaid",
      totalAmount: shippableTotalAmount,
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
      email: customerEmail,
      items: (shippableItems || []).map((i: any) => ({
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
    let result: any;
    try {
      result = await providerInstance.createShipment(input);
    } catch (createErr: any) {
      const errMsg = String(createErr?.message || "");
      if (/already\s*exist|duplicate\s*order|order\s*id\s*exists/i.test(errMsg)) {
        const retryOrderNumber = `${order.orderNumber}-R${Math.max(1, priorCancelledSrCount + 1)}`;
        try {
          result = await providerInstance.createShipment({ ...input, orderNumber: retryOrderNumber });
        } catch (retryErr: any) {
          const retryMsg = String(retryErr?.message || "");
          if (/already\s*exist|duplicate\s*order|order\s*id\s*exists/i.test(retryMsg)) {
            const uniqueSuffix = Date.now().toString().slice(-4);
            result = await providerInstance.createShipment({
              ...input,
              orderNumber: `${order.orderNumber}-R${uniqueSuffix}`,
            });
          } else {
            throw retryErr;
          }
        }
      } else {
        throw createErr;
      }
    }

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
      // Do not send AiSensy "Order Shipped" tracking link on AWB assignment alone;
      // dispatch notifications fire once the courier actually picks up the parcel (PICKED_UP / IN_TRANSIT).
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
    recipientEmail?: string;
  }): Promise<any> {
    const { orderId, provider, warehouseId, weightKg, recipientPhone, recipientEmail } = params;

    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    await this.assertOrderDispatchable(order);

    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const directScope = await EdgistifyService.resolveShipmentScope(order);
    if (directScope.mode === "edgistify") {
      throw new AppError(
        directScope.blockedReason || "This order contains only Rynox/Cramster items fulfilled by Edgistify.",
        400
      );
    }
    const directShippableItems = directScope.mode === "mixed" ? directScope.items : order.items;
    const directTotalAmount =
      directScope.mode === "mixed"
        ? directScope.totalAmount
        : order.pricing?.codAmountToCollect || order.pricing?.total || 0;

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

    const recipientEmailOverride = await this.applyRecipientEmailOverride(order, orderId, recipientEmail);

    const plainDirectOrderForDims =
      directScope.mode === "mixed"
        ? { ...(typeof order.toObject === "function" ? order.toObject() : order), items: directShippableItems }
        : order;
    const resolvedDims = await this.resolveOrderPackageDimensions(plainDirectOrderForDims, {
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
      skuList: (directShippableItems || []).map((i: any) => i.sku).filter(Boolean),
    };

    const warehouse = await WarehouseRepository.findById(warehouseId);
    if (!warehouse) {
      throw new NotFoundError("Warehouse");
    }

    const customerEmail = recipientEmailOverride || (await this.resolveOrderEmailRecipient(order)) || "";

    const input: CreateShipmentInput = {
      warehouseId,
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      paymentMethod: order.paymentMethod === "cod" ? "cod" : "prepaid",
      totalAmount: directTotalAmount,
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
      email: customerEmail,
      items: (directShippableItems || []).map((i: any) => ({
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

    let existingActiveDirect = await ShipmentModel.findOne(
      {
        orderId: String(order._id),
        shipmentType: { $ne: "reverse" },
        status: { $nin: ["CANCELLED", "FAILED"] },
      },
      undefined,
      { sort: { createdAt: -1 } }
    );
    if (
      existingActiveDirect &&
      !["PENDING", "UNKNOWN"].includes(String(existingActiveDirect.status || "").toUpperCase())
    ) {
      const wasCancelledRemotely = await this.probeAndMarkRemoteCancellation(existingActiveDirect);
      if (wasCancelledRemotely) {
        existingActiveDirect = null;
      } else {
        throw new AppError(
          `An active ${String(existingActiveDirect.provider || "courier").toUpperCase()} shipment already exists for this order. Cancel it first before creating a new shipment.`,
          400
        );
      }
    }

    const priorCancelledDirectCount =
      typeof ShipmentModel.countDocuments === "function"
        ? await ShipmentModel.countDocuments({
            orderId: String(order._id),
            provider,
            shipmentType: { $ne: "reverse" },
            status: "CANCELLED",
          })
        : 0;
    if (priorCancelledDirectCount > 0) {
      input.orderNumber = `${order.orderNumber}-R${priorCancelledDirectCount}`;
    }

    const providerInstance = ShippingProviderFactory.create(provider);
    const result = await providerInstance.createShipment(input);

    let shipment = existingActiveDirect;
    if (!shipment) {
      shipment = new ShipmentModel({
        orderId: String(order._id),
        provider,
        shipmentType: "forward",
        status: result.awb ? "AWB_ASSIGNED" : "SHIPMENT_CREATED",
        providerOrderId: result.providerOrderId || order.orderNumber,
        providerShipmentId: result.shipmentId,
        awb: result.awb,
        warehouseId,
        courierName: result.courierName || provider,
        labelUrl: result.labelUrl,
        trackingUrl: result.awb ? this.resolveProviderTrackingUrl(provider, result.awb) : undefined,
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
      shipment.providerOrderId = result.providerOrderId || order.orderNumber;
      shipment.providerShipmentId = result.shipmentId;
      shipment.awb = result.awb;
      shipment.courierName = result.courierName || provider;
      shipment.labelUrl = result.labelUrl;
      if (result.awb && !shipment.trackingUrl) {
        shipment.trackingUrl = this.resolveProviderTrackingUrl(provider, result.awb);
      }
      shipment.providerStatus = `Dispatched via ${provider} from ${warehouse.name}`;
      shipment.packages = [packageEntry];
      shipment.totalWeight = finalWeight;
    }
    await ensureShipmentPartialIndexes?.();
    await shipment.save();

    // Mark order as packed when shipment is created; it transitions to "shipped" on actual courier pickup
    if (["pending", "confirmed", "processing"].includes(String(order.status || "").toLowerCase())) {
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
      // Dispatch WhatsApp/Email fires on actual pickup/in-transit scan, not at pre-pickup AWB generation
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

    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const manualScope = await EdgistifyService.resolveShipmentScope(order);
    if (manualScope.mode === "edgistify") {
      throw new AppError(
        manualScope.blockedReason || "This order contains only Rynox/Cramster items fulfilled by Edgistify.",
        400
      );
    }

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

    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("SHIPMENT_CREATED", {
        orderId: String(order._id),
        orderNumber: order.orderNumber,
        shipmentId: String(shipment._id),
        awb,
        courierName,
        status: shipment.status,
      });
      adminEventHub.publish("ORDER_STATUS_CHANGED", {
        orderId: String(order._id),
        orderNumber: order.orderNumber,
        status: "shipped",
      });
    } catch {}

    return {
      success: true,
      shipment,
      message: "Manual shipment recorded and order marked as shipped",
    };
  }

  /**
   * Action 4: Discover or manually link an externally-created Shiprocket shipment
   * (e.g. created directly in Shiprocket Dashboard after a warehouse stockout) to an order.
   */
  static async linkShiprocketShipment(params: {
    orderId: string;
    shiprocketOrderId?: string;
    shipmentId?: string;
    awb?: string;
    warehouseId?: string;
  }): Promise<{ success: boolean; shipment: any; message: string }> {
    const cleanOrderId = String(params.orderId || "").trim();
    let order: any = null;
    if (/^OD-/i.test(cleanOrderId)) {
      order = await OrderModel.findOne({ orderNumber: cleanOrderId });
    } else if (mongoose.Types.ObjectId.isValid(cleanOrderId)) {
      order = await OrderModel.findById(cleanOrderId);
    } else {
      try {
        order = await OrderModel.findById(cleanOrderId);
      } catch {
        order = null;
      }
      if (!order) {
        order = await OrderModel.findOne({ orderNumber: cleanOrderId });
      }
    }
    if (!order) {
      throw new NotFoundError("Order");
    }

    await this.assertOrderDispatchable(order);

    const cleanSrOrderId = String(params.shiprocketOrderId || "").trim();
    const cleanShipmentId = String(params.shipmentId || "").trim();
    const cleanAwb = String(params.awb || "").trim();
    const cleanWarehouseId = String(params.warehouseId || "").trim();

    const { ShiprocketProvider } = await import("../../core/shipping/ShiprocketProvider");
    const srProvider = new ShiprocketProvider();

    let srOrder: any = null;
    let srShipmentObj: any = null;
    let awbMeta: any = null;

    if (cleanSrOrderId) {
      srOrder = await srProvider.getOrderDetails(cleanSrOrderId).catch(() => null);
      if (!srOrder) {
        const searched = await srProvider.searchOrders(cleanSrOrderId);
        srOrder = searched[0] || null;
      }
    } else if (cleanShipmentId) {
      srShipmentObj = await srProvider.getShipmentDetails(cleanShipmentId).catch(() => null);
      if (srShipmentObj?.order_id) {
        srOrder = await srProvider.getOrderDetails(String(srShipmentObj.order_id)).catch(() => null);
      }
    } else if (cleanAwb) {
      awbMeta = await srProvider.getTrackingMetadataByAwb(cleanAwb);
      if (awbMeta?.orderId) {
        srOrder = await srProvider.getOrderDetails(awbMeta.orderId).catch(() => null);
      }
      if (!srOrder) {
        const searched = await srProvider.searchOrders(cleanAwb);
        srOrder = searched[0] || null;
      }
    } else {
      // Auto-discover active Shiprocket orders matching this orderNumber
      const candidates = await srProvider.searchOrders(order.orderNumber);
      const existingCancelledRows =
        typeof ShipmentModel.find === "function"
          ? await (async () => {
              const q: any = ShipmentModel.find({
                orderId: String(order._id),
                provider: "shiprocket",
                status: "CANCELLED",
              });
              return q && typeof q.lean === "function" ? q.lean().exec() : q;
            })().catch(() => [])
          : [];
      const cancelledPidSet = new Set(
        (Array.isArray(existingCancelledRows) ? existingCancelledRows : [])
          .map((s: any) => String(s?.providerShipmentId || s?.shipmentId || "").trim())
          .filter(Boolean)
      );
      const cancelledOrdSet = new Set(
        (Array.isArray(existingCancelledRows) ? existingCancelledRows : [])
          .map((s: any) => String(s?.providerOrderId || "").trim())
          .filter(Boolean)
      );

      const expectedOrderNorm = String(order.orderNumber || "").trim().toUpperCase();
      const matching = (candidates || []).filter((c: any) => {
        if (!c) return false;
        const statusCode = Number(c.status_code);
        const mapped = this.normalizeCourierStatus(String(c.status || ""));
        if (statusCode === 5 || mapped === "CANCELLED") return false;

        const candRef = String(c.channel_order_id || c.order_id || "").trim().replace(/^#+/, "").toUpperCase();
        const stripped = candRef
          .replace(/\s*\(\d+\)\s*$/i, "")
          .replace(/(?:-(?:R\d+|RESHIP|NEW|DUP|COPY|WH\d+|\d+))+$/i, "")
          .replace(/(?:_(?:R\d+|RESHIP|NEW|DUP|COPY|\d+))+$/i, "")
          .trim();
        const canonical = candRef.match(/(OD-S4R-[A-Z0-9]+)/i)?.[1]?.toUpperCase();
        const matchesRef =
          candRef === expectedOrderNorm ||
          stripped === expectedOrderNorm ||
          canonical === expectedOrderNorm;
        if (!matchesRef) return false;

        const rawShips = c.shipments;
        const shipArr = Array.isArray(rawShips) ? rawShips : rawShips ? [rawShips] : [];
        const activeShipInCandidate = shipArr.find(
          (s: any) => this.normalizeCourierStatus(String(s?.status || "")) !== "CANCELLED"
        );
        const candSid = String(activeShipInCandidate?.id || activeShipInCandidate?.shipment_id || "").trim();
        const candOid = String(c.id || "").trim();
        if (candSid && cancelledPidSet.has(candSid)) return false;
        if (!candSid && candOid && cancelledOrdSet.has(candOid)) return false;
        return true;
      });

      matching.sort((a: any, b: any) => (Number(b?.id) || 0) - (Number(a?.id) || 0));
      const chosen = matching[0];
      if (chosen?.id) {
        srOrder = (await srProvider.getOrderDetails(String(chosen.id)).catch(() => null)) || chosen;
      }
    }

    if (!srShipmentObj && srOrder?.shipments) {
      const shipList = Array.isArray(srOrder.shipments) ? srOrder.shipments : [srOrder.shipments];
      srShipmentObj =
        (cleanShipmentId
          ? shipList.find((s: any) => String(s?.id || s?.shipment_id || "") === cleanShipmentId)
          : undefined) ||
        (cleanAwb
          ? shipList.find((s: any) => String(s?.awb || s?.awb_code || "").trim() === cleanAwb)
          : undefined) ||
        shipList.find((s: any) => this.normalizeCourierStatus(String(s?.status || "")) !== "CANCELLED") ||
        shipList[0];
    }

    const resolvedSrOrderId = String(srOrder?.id || srOrder?.order_id || awbMeta?.orderId || cleanSrOrderId || "").trim() || undefined;
    const resolvedChannelOrderId = String(srOrder?.channel_order_id || srOrder?.order_id || "").trim();
    const resolvedSrShipmentId =
      String(srShipmentObj?.id || srShipmentObj?.shipment_id || awbMeta?.shipmentId || cleanShipmentId || "").trim() || undefined;
    const resolvedAwb =
      String(srShipmentObj?.awb || srShipmentObj?.awb_code || srOrder?.awb_code || awbMeta?.awb || cleanAwb || "").trim() || undefined;
    const resolvedCourier =
      String(srShipmentObj?.courier || srShipmentObj?.courier_name || srOrder?.courier_name || awbMeta?.courierName || "").trim() || undefined;
    const resolvedStatusText =
      String(srShipmentObj?.status || srOrder?.status || srOrder?.shipment_status || awbMeta?.currentStatus || "").trim();
    const resolvedPickupLocation =
      String(srOrder?.pickup_location || srOrder?.pickup_address?.pickup_location || awbMeta?.origin || "").trim() || undefined;
    const resolvedPickupPincode =
      String(srOrder?.pickup_address?.pin_code || srOrder?.pickup_pincode || "").trim() || undefined;
    const resolvedLabelUrl =
      String(srShipmentObj?.label_url || srOrder?.label_url || "").trim() || undefined;

    if (!resolvedSrShipmentId && !resolvedAwb && !resolvedSrOrderId) {
      throw new AppError(
        `No active Shiprocket shipment found for Order #${order.orderNumber}. Enter the Shiprocket Order ID, Shipment ID, or AWB manually.`,
        404
      );
    }

    if (
      Number(srOrder?.status_code) === 5 ||
      this.normalizeCourierStatus(resolvedStatusText) === "CANCELLED"
    ) {
      throw new AppError(
        "The matched Shiprocket order/shipment is CANCELLED. Please provide the active Shiprocket Order ID, Shipment ID, or AWB.",
        400
      );
    }

    // Prevent cross-order mislinking if Shiprocket order references a different OD-S4R order
    const canonicalChannelOrder = resolvedChannelOrderId.match(/(OD-S4R-[A-Z0-9]+)/i)?.[1];
    if (
      canonicalChannelOrder &&
      order.orderNumber &&
      canonicalChannelOrder.toUpperCase() !== String(order.orderNumber).trim().toUpperCase()
    ) {
      throw new ValidationError(
        `Shiprocket order "${resolvedChannelOrderId}" belongs to a different order (${canonicalChannelOrder}), not #${order.orderNumber}.`
      );
    }

    // Ensure the same AWB / Shiprocket shipment isn't already linked to a different order
    const conflictClauses: any[] = [];
    if (resolvedAwb) conflictClauses.push({ awb: resolvedAwb });
    if (resolvedSrShipmentId) {
      conflictClauses.push({ providerShipmentId: resolvedSrShipmentId });
      conflictClauses.push({ shipmentId: resolvedSrShipmentId });
    }
    if (conflictClauses.length > 0) {
      const existingByIdentity = await ShipmentModel.findOne({ $or: conflictClauses });
      if (existingByIdentity && String(existingByIdentity.orderId) !== String(order._id)) {
        const { ConflictError } = await import("../../core/errors/AppError");
        throw new ConflictError(
          `Shiprocket shipment (${resolvedAwb || resolvedSrShipmentId}) is already linked to another order.`
        );
      }
    }

    // Resolve warehouse
    let targetWarehouse: any = null;
    if (cleanWarehouseId) {
      targetWarehouse = await WarehouseRepository.findById(cleanWarehouseId);
    }
    if (!targetWarehouse && (resolvedPickupLocation || resolvedPickupPincode)) {
      targetWarehouse = await this.resolveOrAutoRegisterWarehouse({
        providerKey: "shiprocket",
        providerRaw: "shiprocket",
        pickupLocationName: resolvedPickupLocation,
        pickupPincode: resolvedPickupPincode,
        pickupState: srOrder?.pickup_address?.state,
        pickupCity: srOrder?.pickup_address?.city,
      });
    }
    if (!targetWarehouse && order.warehouseId) {
      targetWarehouse = await WarehouseRepository.findById(order.warehouseId);
    }

    // Check if this exact Shiprocket shipment already exists on this order
    const sameOrderMatchClauses: any[] = [];
    if (resolvedAwb) sameOrderMatchClauses.push({ awb: resolvedAwb });
    if (resolvedSrShipmentId) {
      sameOrderMatchClauses.push({ providerShipmentId: resolvedSrShipmentId });
      sameOrderMatchClauses.push({ shipmentId: resolvedSrShipmentId });
    }

    let shipment: any =
      sameOrderMatchClauses.length > 0
        ? await ShipmentModel.findOne({
            orderId: String(order._id),
            $or: sameOrderMatchClauses,
            status: { $nin: ["CANCELLED", "FAILED"] },
          })
        : null;

    const isNewRecord = !shipment;
    if (!shipment) {
      const resolvedDims = await this.resolveOrderPackageDimensions(order).catch(() => ({
        weight: 0.5,
        length: 15,
        breadth: 15,
        height: 10,
      }));
      shipment = new ShipmentModel({
        orderId: String(order._id),
        warehouseId: targetWarehouse ? String(targetWarehouse._id) : undefined,
        provider: "shiprocket",
        shipmentType: "forward",
        status: resolvedAwb ? "AWB_ASSIGNED" : "SHIPMENT_CREATED",
        providerOrderId: resolvedSrOrderId,
        providerShipmentId: resolvedSrShipmentId,
        shipmentId: resolvedSrShipmentId,
        awb: resolvedAwb,
        courierName: resolvedCourier || (resolvedAwb ? "Shiprocket" : undefined),
        labelUrl: resolvedLabelUrl,
        trackingUrl: resolvedAwb ? this.resolveProviderTrackingUrl("shiprocket", resolvedAwb) : undefined,
        providerStatus: resolvedStatusText || (resolvedAwb ? "AWB Linked from Shiprocket" : "Linked from Shiprocket Dashboard"),
        totalWeight: resolvedDims.weight,
        customerShippingCharge: order.pricing?.shipping || 0,
        codFee: order.paymentMethod === "cod" ? (order.pricing?.codAmountToCollect || 0) : 0,
        idempotencyKey: `sr_link_${order._id}_${resolvedSrShipmentId || resolvedAwb || resolvedSrOrderId || Date.now()}`,
      });
    } else {
      if (targetWarehouse) shipment.warehouseId = String(targetWarehouse._id);
      if (resolvedSrOrderId && !shipment.providerOrderId) shipment.providerOrderId = resolvedSrOrderId;
      if (resolvedSrShipmentId && !shipment.providerShipmentId) shipment.providerShipmentId = resolvedSrShipmentId;
      if (resolvedSrShipmentId && !shipment.shipmentId) shipment.shipmentId = resolvedSrShipmentId;
      if (resolvedAwb && !shipment.awb) shipment.awb = resolvedAwb;
      if (resolvedCourier) shipment.courierName = resolvedCourier;
      if (resolvedLabelUrl && !shipment.labelUrl) shipment.labelUrl = resolvedLabelUrl;
      if (shipment.awb && !shipment.trackingUrl) {
        shipment.trackingUrl = this.resolveProviderTrackingUrl("shiprocket", shipment.awb);
      }
      if (resolvedStatusText) shipment.providerStatus = resolvedStatusText;
    }

    // Hydrate live tracking & transitions if AWB is already assigned
    let liveTracking: any = null;
    if (shipment.awb) {
      liveTracking = await srProvider.getTrackingInfo(shipment.awb).catch(() => null);
    }

    const mappedStatus =
      (liveTracking?.success ? this.normalizeCourierStatus(liveTracking.currentStatus) : null) ||
      this.normalizeCourierStatus(resolvedStatusText) ||
      (shipment.awb ? "AWB_ASSIGNED" : null);

    if (mappedStatus && mappedStatus !== "CANCELLED") {
      await this.applyNormalizedShipmentTransition({
        shipment,
        mappedStatus,
        isReverse: false,
        isExchangeFwd: false,
        order,
        providerKey: "shiprocket",
        scanLocation: liveTracking?.events?.[0]?.location,
        scanMessage: liveTracking?.events?.[0]?.activity,
        rawStatusText: liveTracking?.currentStatus || resolvedStatusText,
        eventTimestamp: liveTracking?.events?.[0]?.timestamp || liveTracking?.events?.[0]?.date,
        trackingEvents: Array.isArray(liveTracking?.events) ? liveTracking.events : undefined,
      });
    } else if (shipment.awb && ["PENDING", "SHIPMENT_CREATED"].includes(String(shipment.status || "").toUpperCase())) {
      shipment.status = "AWB_ASSIGNED";
    }

    const parsedEtd = this.parseValidEtdDate(liveTracking?.estimatedDelivery || srOrder?.etd || awbMeta?.estimatedDelivery);
    if (parsedEtd) {
      shipment.estimatedDeliveryDate = parsedEtd;
    }

    await ensureShipmentPartialIndexes?.();
    await shipment.save();

    if (liveTracking?.success && Array.isArray(liveTracking.events) && liveTracking.events.length > 0 && mongoose.connection?.readyState === 1) {
      try {
        const { ShippingTrackingEventModel } = await import("./models/shipping-tracking-event.model");
        for (const ev of liveTracking.events.slice(0, 25)) {
          const parsedTs = this.parseCourierTimestamp(ev.timestamp) || new Date();
          const evTs = parsedTs;
          const evState = this.normalizeCourierStatus(String(ev.providerStatus || ev.status || "")) || shipment.status;
          await ShippingTrackingEventModel.updateOne(
            {
              shipmentId: String(shipment._id),
              internalState: evState,
              eventTimestamp: evTs,
            },
            {
              $setOnInsert: {
                shipmentId: String(shipment._id),
                awb: shipment.awb,
                provider: "shiprocket",
                internalState: evState,
                providerState: ev.providerStatus || ev.status || shipment.status,
                location: ev.location || "",
                message: ev.activity || ev.description || ev.status,
                eventTimestamp: evTs,
              },
            },
            { upsert: true }
          );
        }
      } catch {
        // Non-fatal timeline history insert
      }
    }

    await this.reconcileOlderPrePickupShipments(String(order._id), String(shipment._id));

    // Sync Order warehouse & status
    let orderChanged = false;
    if (targetWarehouse && String(order.warehouseId || "") !== String(targetWarehouse._id)) {
      order.warehouseId = String(targetWarehouse._id);
      order.invoiceUrl = undefined;
      orderChanged = true;
    }
    if (["pending", "confirmed", "processing"].includes(String(order.status || "").toLowerCase())) {
      order.status = "packed";
      orderChanged = true;
    }
    const linkNoteText = shipment.awb
      ? `Linked Shiprocket shipment (AWB: ${shipment.awb}${shipment.courierName ? ` • ${shipment.courierName}` : ""})`
      : `Linked Shiprocket order/shipment (Shipment ID: ${shipment.providerShipmentId || shipment.providerOrderId})`;
    if (!order.notes) order.notes = [];
    if (!order.notes.some((n: any) => n?.text === linkNoteText)) {
      order.notes.push({
        text: linkNoteText,
        author: "admin",
        timestamp: new Date(),
      });
      orderChanged = true;
    }
    if (orderChanged) {
      await order.save();
    }

    if (shipment.awb) {
      this.notifySnapmintTrackingIfEligible(shipment, order);
    }

    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      if (isNewRecord) {
        adminEventHub.publish("SHIPMENT_CREATED", {
          shipmentId: String(shipment._id),
          orderId: String(order._id),
          orderNumber: order.orderNumber,
          provider: "shiprocket",
          awb: shipment.awb,
        });
      }
      this.publishShipmentUpdatedEvent(shipment, order.orderNumber);
    } catch {}

    return {
      success: true,
      shipment,
      message: shipment.awb
        ? `Linked Shiprocket shipment (AWB: ${shipment.awb})`
        : `Linked Shiprocket shipment (ID: ${shipment.providerShipmentId || shipment.providerOrderId})`,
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
    if (provider === "shiprocket") return `https://store4riders.shiprocket.co/tracking/${awb}`;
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

    const plainRevOrder = typeof order.toObject === "function" ? order.toObject() : order;
    const rawScopedRevItems = this.resolveScopedExchangeItems(order, exchangeItems);
    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const revScope = await EdgistifyService.resolveShipmentScope({ ...plainRevOrder, items: rawScopedRevItems });
    if (revScope.mode === "edgistify") {
      throw new AppError(
        "Rynox/Cramster exchange returns are fulfilled via Edgistify return API, not Store4Riders couriers.",
        400
      );
    }
    const scopedItems = revScope.mode === "mixed" ? revScope.items : rawScopedRevItems;
    const dims = await this.resolveOrderPackageDimensions({ ...plainRevOrder, items: scopedItems }, params);
    const reverseOrderRef = `${order.orderNumber}-REV-${Date.now().toString().slice(-4)}`;

    const providerInstance = ShippingProviderFactory.create(provider);
    if (!providerInstance.createReverseShipment) {
      throw new AppError(`Selected shipping provider (${provider}) does not support reverse pickup creation`, 400);
    }

    const scopedTotal = scopedItems.reduce(
      (sum: number, i: any) => sum + Math.max(1, Number(i.unitPrice) || 0) * (i.quantity || 1),
      0
    );

    const customerEmail = (await this.resolveOrderEmailRecipient(order)) || "";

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
      email: customerEmail,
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

    const plainRepOrder = typeof order.toObject === "function" ? order.toObject() : order;
    const rawScopedRepItems = this.resolveScopedExchangeItems(order, exchangeItems);
    const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
    const repScope = await EdgistifyService.resolveShipmentScope({ ...plainRepOrder, items: rawScopedRepItems });
    if (repScope.mode === "edgistify") {
      throw new AppError(
        "Rynox/Cramster replacement shipments are fulfilled via Edgistify, not Store4Riders couriers.",
        400
      );
    }
    const scopedItems = repScope.mode === "mixed" ? repScope.items : rawScopedRepItems;
    const dims = await this.resolveOrderPackageDimensions({ ...plainRepOrder, items: scopedItems }, params);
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

    const customerEmail = (await this.resolveOrderEmailRecipient(order)) || "";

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
      email: customerEmail,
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
    if (compact.includes("readytoship") || compact.includes("manifest") || compact.includes("pickupscheduled") || compact.includes("labelgenerated")) {
      return "READY_TO_SHIP";
    }
    if (
      compact.includes("awbassigned") ||
      compact.includes("awbgenerated") ||
      compact.includes("awbcreated") ||
      compact.includes("courierassigned") ||
      compact.includes("shipmentbooked") ||
      compact.includes("softdatareceived")
    ) {
      return "AWB_ASSIGNED";
    }
    return null;
  }

  static parseCourierTimestamp(raw: Date | string | number | null | undefined): Date | null {
    if (raw === null || raw === undefined || raw === "") return null;
    if (raw instanceof Date) {
      return Number.isNaN(raw.getTime()) ? null : raw;
    }
    if (typeof raw === "number" && Number.isFinite(raw)) {
      const ms = raw < 1e12 ? raw * 1000 : raw;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    let str = String(raw).trim();
    if (!str) return null;

    // Normalize numeric strings (Unix seconds or milliseconds)
    if (/^\d{10,13}$/.test(str)) {
      const num = Number(str);
      const d = new Date(str.length <= 10 ? num * 1000 : num);
      return Number.isNaN(d.getTime()) ? null : d;
    }

    // Strip explicit trailing "IST" marker and treat as +05:30
    const hadIstLabel = /\s+IST$/i.test(str);
    if (hadIstLabel) {
      str = str.replace(/\s+IST$/i, "").trim();
    }

    // Match 12h AM/PM suffix on naive ISO or DD-MM-YYYY strings
    const ampmMatch = str.match(/\s*(AM|PM)$/i);
    const meridiem = ampmMatch ? ampmMatch[1].toUpperCase() : null;
    const baseStr = meridiem ? str.replace(/\s*(AM|PM)$/i, "").trim() : str;

    const to24hTime = (timePart: string): string => {
      if (!meridiem) return timePart;
      const m = timePart.match(/^(\d{1,2}):(\d{2})(:\d{2}(?:\.\d+)?)?$/);
      if (!m) return timePart;
      let hh = Number(m[1]);
      if (meridiem === "PM" && hh < 12) hh += 12;
      if (meridiem === "AM" && hh === 12) hh = 0;
      return `${String(hh).padStart(2, "0")}:${m[2]}${m[3] || ""}`;
    };

    const pad = (n: string) => n.padStart(2, "0");

    // 1. Naive YYYY-MM-DD[ T]HH:MM(:SS)?(.fraction)? (no explicit timezone offset)
    const naiveIsoMatch = baseStr.match(
      /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/
    );
    // 2. Naive DD-MM-YYYY or DD/MM/YYYY [ T]HH:MM(:SS)?
    const naiveDmyMatch = !naiveIsoMatch
      ? baseStr.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})[ T](\d{1,2}:\d{2}(?::\d{2})?)$/)
      : null;

    if (naiveIsoMatch || naiveDmyMatch) {
      const year = naiveIsoMatch ? Number(naiveIsoMatch[1]) : Number(naiveDmyMatch![3]);
      const month = naiveIsoMatch ? Number(naiveIsoMatch[2]) : Number(naiveDmyMatch![2]);
      const day = naiveIsoMatch ? Number(naiveIsoMatch[3]) : Number(naiveDmyMatch![1]);
      const time24 = to24hTime(naiveIsoMatch ? naiveIsoMatch[4] : naiveDmyMatch![4]);
      const [hhRaw, mmRaw, ssRaw] = time24.split(":");
      const hh = Number(hhRaw);
      const mm = Number(mmRaw);
      if (month < 1 || month > 12 || day < 1 || day > 31 || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
        return null;
      }
      // Guard calendar rollover (e.g. Feb 31 -> Mar 3)
      const checkUtc = new Date(Date.UTC(year, month - 1, day));
      if (
        checkUtc.getUTCFullYear() !== year ||
        checkUtc.getUTCMonth() !== month - 1 ||
        checkUtc.getUTCDate() !== day
      ) {
        return null;
      }
      const ssPart = ssRaw ? `:${ssRaw.includes(".") ? `${pad(ssRaw.split(".")[0])}.${ssRaw.split(".")[1].slice(0, 3)}` : pad(ssRaw)}` : ":00";
      const iso = `${year}-${pad(String(month))}-${pad(String(day))}T${pad(hhRaw)}:${pad(mmRaw)}${ssPart}+05:30`;
      const parsed = new Date(iso);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }

    const parsed = new Date(hadIstLabel ? `${str} GMT+0530` : str);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private static parseValidEventDate(raw: Date | string | null | undefined): Date | null {
    const parsed = this.parseCourierTimestamp(raw);
    if (!parsed) return null;
    // Reject absurd timestamps (>1 day in future or before 2020)
    if (parsed.getTime() > Date.now() + 24 * 60 * 60 * 1000) return null;
    if (parsed.getUTCFullYear() < 2020) return null;
    return parsed;
  }

  private static resolvePickupEventDate(
    trackingEvents: Array<{ status?: string; message?: string; activity?: string; timestamp?: Date | string }> | undefined,
    fallbackEventDate: Date
  ): Date {
    if (Array.isArray(trackingEvents) && trackingEvents.length > 0) {
      const pickupTimestamps: number[] = [];
      for (const ev of trackingEvents) {
        const rawText = String(ev?.status || ev?.activity || ev?.message || "");
        const normalized = this.normalizeCourierStatus(rawText);
        if (normalized === "PICKED_UP") {
          const parsed = this.parseValidEventDate(ev?.timestamp);
          if (parsed) pickupTimestamps.push(parsed.getTime());
        }
      }
      if (pickupTimestamps.length > 0) {
        return new Date(Math.min(...pickupTimestamps));
      }
    }
    return fallbackEventDate;
  }

  private static async applyNormalizedShipmentTransition(params: {
    shipment: any;
    mappedStatus: ReturnType<typeof ShipmentService.normalizeCourierStatus>;
    isReverse: boolean;
    isExchangeFwd: boolean;
    order: any;
    providerKey: string;
    existingUpperStatusOverride?: string;
    scanLocation?: string;
    scanMessage?: string;
    rawStatusText?: string;
    eventTimestamp?: Date | string | null;
    trackingEvents?: Array<{ status?: string; message?: string; activity?: string; timestamp?: Date | string }>;
  }): Promise<void> {
    const {
      shipment,
      mappedStatus,
      isReverse,
      isExchangeFwd,
      order,
      providerKey,
      existingUpperStatusOverride,
      scanLocation,
      scanMessage,
      rawStatusText,
      eventTimestamp,
      trackingEvents,
    } = params;
    if (!mappedStatus) return;

    const effectiveEventDate = this.parseValidEventDate(eventTimestamp) || new Date();

    const existingUpperStatus = existingUpperStatusOverride || String(shipment.status || "").toUpperCase();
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
        if (order && existingUpperStatus !== "DELIVERED") {
          void this.notifyExchangeMilestone(order, {
            subject: `Exchange Parcel Received at Warehouse — Order #${order.orderNumber} | Store4Riders`,
            title: "Exchange Parcel Received at Warehouse",
            stageLabel: "Received at Warehouse (QC Pending)",
            details: `Courier ${shipment.courierName || providerKey.toUpperCase()} delivered your return parcel (AWB: ${shipment.awb || "N/A"}) to our warehouse for Quality Check.`,
            paragraphs: [
              `Your return parcel for Order #${order.orderNumber} has reached our warehouse.`,
              `Our team will complete the Quality Check (QC) shortly and keep you updated on your replacement dispatch.`,
            ],
            highlightBox: `Courier: ${shipment.courierName || providerKey.toUpperCase()} | Reverse AWB: ${shipment.awb || "N/A"}`,
            tone: "neutral",
          }).catch(() => {});
        }
      } else if (existingUpperStatus !== "DELIVERED" && (mappedStatus === "PICKED_UP" || mappedStatus === "IN_TRANSIT")) {
        const shouldNotifyPickup =
          existingUpperStatus !== "IN_TRANSIT" &&
          existingUpperStatus !== "PICKED_UP" &&
          order?.exchangeDetails?.stage === "approved";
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
        if (order && shouldNotifyPickup) {
          void this.notifyExchangeMilestone(order, {
            subject: `Exchange Pickup Collected — Order #${order.orderNumber} | Store4Riders`,
            title: "Exchange Reverse Pickup Collected",
            stageLabel: "Reverse Pickup Collected",
            details: `Picked up by ${shipment.courierName || providerKey.toUpperCase()} (AWB: ${shipment.awb || "N/A"})`,
            paragraphs: [
              `Your gear for Order #${order.orderNumber} has been picked up by ${shipment.courierName || providerKey.toUpperCase()}.`,
              `Once it arrives at our warehouse, we will inspect it (QC) and dispatch your replacement.`,
            ],
            highlightBox: `Courier: ${shipment.courierName || providerKey.toUpperCase()} | Reverse AWB: ${shipment.awb || "N/A"}`,
            tone: "neutral",
          }).catch(() => {});
        }
      } else if (
        existingUpperStatus !== "DELIVERED" &&
        ["NDR", "CANCELLED", "LOST", "DAMAGED"].includes(mappedStatus)
      ) {
        shipment.status = mappedStatus;
        if (targetOrderId) {
          const revIssueNote = `Exchange reverse pickup ${mappedStatus.replace(/_/g, " ")} (${providerKey.toUpperCase()} AWB: ${shipment.awb || "N/A"}).`;
          const hasNote = Array.isArray(order?.notes) && order.notes.some((n: any) => n?.text === revIssueNote);
          if (!hasNote) {
            await OrderModel.findByIdAndUpdate(targetOrderId, {
              $push: { notes: { text: revIssueNote, author: "system", timestamp: new Date() } },
            });
          }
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
        if (order && existingUpperStatus !== "DELIVERED") {
          void this.notifyExchangeMilestone(order, {
            subject: `Exchange Completed: Replacement Delivered — Order #${order.orderNumber} | Store4Riders`,
            title: "Replacement Gear Delivered! 🏍️",
            stageLabel: "Exchange Completed (Delivered)",
            details: `Your replacement gear for Order #${order.orderNumber} has been delivered.`,
            paragraphs: [
              `Your replacement parcel for Order #${order.orderNumber} has been delivered via ${shipment.courierName || providerKey.toUpperCase()}.`,
              `Thank you for riding with Store4Riders!`,
            ],
            highlightBox: `Courier: ${shipment.courierName || providerKey.toUpperCase()} | AWB: ${shipment.awb || "N/A"}`,
            tone: "success",
          }).catch(() => {});
        }
      } else if (mappedStatus === "RTO_DELIVERED" && targetOrderId) {
        const exRtoNote = `Exchange replacement RTO delivered back to warehouse (${providerKey.toUpperCase()} AWB: ${shipment.awb || "N/A"}). Review before re-dispatching or refunding.`;
        const hasNote = Array.isArray(order?.notes) && order.notes.some((n: any) => n?.text === exRtoNote);
        if (!hasNote) {
          await OrderModel.findByIdAndUpdate(targetOrderId, {
            $push: { notes: { text: exRtoNote, author: "system", timestamp: new Date() } },
          });
        }
      } else if (mappedStatus === "NDR" && targetOrderId) {
        const exNdrNote = `Exchange replacement delivery attempt failed (NDR) (${providerKey.toUpperCase()} AWB: ${shipment.awb || "N/A"}).`;
        const hasNote = Array.isArray(order?.notes) && order.notes.some((n: any) => n?.text === exNdrNote);
        if (!hasNote) {
          await OrderModel.findByIdAndUpdate(targetOrderId, {
            $push: { notes: { text: exNdrNote, author: "system", timestamp: new Date() } },
          });
        }
      }
      return;
    }

    shipment.status = mappedStatus;
    if (mappedStatus === "PICKED_UP") {
      shipment.pickupStatus = "PICKED";
      if (!shipment.pickupDate) {
        shipment.pickupDate = this.resolvePickupEventDate(trackingEvents, effectiveEventDate);
      }
    } else if (mappedStatus === "IN_TRANSIT" && !shipment.pickupDate) {
      shipment.pickupDate = this.resolvePickupEventDate(trackingEvents, effectiveEventDate);
    } else if (mappedStatus === "NDR" && !shipment.firstAttemptDate) {
      shipment.firstAttemptDate = effectiveEventDate;
    } else if (mappedStatus === "DELIVERED" && !shipment.deliveredDate) {
      shipment.deliveredDate = effectiveEventDate;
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
        updateOps.deliveredAt = effectiveEventDate;
      }
      await OrderModel.findByIdAndUpdate(targetOrderId, updateOps);
      if (order && existingUpperStatus !== "DELIVERED") {
        void sendOrderDeliveredWhatsAppOnce(order, undefined, sendOrderDeliveredWhatsApp).catch(() => {});
        void this.dispatchOrderDeliveredEmail(order).catch(() => {});
      }
      return;
    }

    if (mappedStatus === "PICKED_UP" || mappedStatus === "IN_TRANSIT" || mappedStatus === "OUT_FOR_DELIVERY") {
      const currentOrdStatus = String(order?.status || "").toLowerCase();
      const wasPrePickup = !["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED"].includes(existingUpperStatus);
      const shouldNotifyDispatch =
        Boolean(order) &&
        wasPrePickup &&
        !["shipped", "delivered", "cancelled", "refunded"].includes(currentOrdStatus) &&
        Boolean(shipment.awb);

      if (order && !["shipped", "delivered", "cancelled", "refunded"].includes(currentOrdStatus)) {
        await OrderModel.findByIdAndUpdate(targetOrderId, { status: "shipped" });
      }

      if (shouldNotifyDispatch) {
        this.notifyWhatsAppDispatchAndInvoice(order, {
          courierName: shipment.courierName || providerKey.toUpperCase(),
          awb: shipment.awb,
          trackingUrl: shipment.trackingUrl || this.resolveProviderTrackingUrl(providerKey, shipment.awb),
        });
      }

      if (mappedStatus === "IN_TRANSIT" || mappedStatus === "OUT_FOR_DELIVERY") {
        void this.notifyDestinationHubIfReached({
          shipment,
          order,
          mappedStatus,
          existingUpperStatus,
          scanLocation,
          scanMessage,
          rawStatusText,
        }).catch(() => {});
      }
      return;
    }

    if (mappedStatus === "READY_TO_SHIP") {
      if (order && ["confirmed", "processing"].includes(String(order.status || "").toLowerCase())) {
        await OrderModel.findByIdAndUpdate(targetOrderId, { status: "packed" });
      }
      return;
    }

    if (mappedStatus === "CANCELLED") {
      await this.handleForwardShipmentCancelled(
        shipment,
        order,
        `Shipment cancelled by ${providerKey.toUpperCase()}`
      );
    }
  }

  /**
   * Reverts order status back to "confirmed" when its only active forward shipment is cancelled,
   * enabling admins to re-pack and dispatch from another warehouse.
   */
  private static async handleForwardShipmentCancelled(
    shipment: any,
    order: any,
    reasonText: string
  ): Promise<void> {
    const isReverse = shipment.shipmentType === "reverse";
    const isExchangeFwd = Boolean(
      shipment.idempotencyKey?.startsWith("exchange_fwd_") ||
      (order?.exchangeDetails?.replacementShipmentId &&
        String(order.exchangeDetails.replacementShipmentId) === String(shipment._id))
    );
    if (isReverse || isExchangeFwd) return;

    const targetOrderId = order?._id || shipment.orderId;
    if (!targetOrderId) return;

    const otherActiveShipment = await ShipmentModel.findOne({
      orderId: String(targetOrderId),
      _id: { $ne: shipment._id },
      shipmentType: { $ne: "reverse" },
      status: { $nin: ["CANCELLED", "FAILED"] },
    });

    if (otherActiveShipment) return;

    const resolvedOrder = order || (await OrderModel.findById(targetOrderId).lean().exec().catch(() => null));
    const currentOrderStatus = String(resolvedOrder?.status || "").toLowerCase();
    const shouldRevertStatus = ["packed", "shipped"].includes(currentOrderStatus);
    const noteText = `${reasonText}${shipment.awb ? ` (AWB: ${shipment.awb})` : ""}. Order ready to re-pack from another warehouse.`;
    const hasNote = Array.isArray(resolvedOrder?.notes) && resolvedOrder.notes.some((n: any) => n?.text === noteText);

    const updateOps: any = {};
    if (shouldRevertStatus) {
      updateOps.$set = { status: "confirmed" };
    }
    if (!hasNote) {
      updateOps.$push = {
        notes: {
          text: noteText,
          author: "system",
          timestamp: new Date(),
        },
      };
    }

    if (Object.keys(updateOps).length > 0) {
      await OrderModel.findByIdAndUpdate(targetOrderId, updateOps);
    }

    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("SHIPMENT_UPDATED", {
        shipmentId: String(shipment._id),
        orderId: String(targetOrderId),
        orderNumber: resolvedOrder?.orderNumber,
        status: "CANCELLED",
        provider: shipment.provider,
      });
      if (shouldRevertStatus) {
        adminEventHub.publish("ORDER_STATUS_CHANGED", {
          orderId: String(targetOrderId),
          status: "confirmed",
        });
      }
    } catch {}
  }

  /**
   * Cancels a pre-pickup shipment from Admin Dashboard (and with the courier provider if already pushed)
   * so the order can be re-packed and shipped from a different warehouse.
   */
  static async cancelShipment(
    shipmentId: string,
    reason?: string,
    options?: { forceLocal?: boolean }
  ): Promise<{ success: boolean; shipment: any; message: string }> {
    const shipment = await ShipmentModel.findById(shipmentId);
    if (!shipment) {
      throw new NotFoundError("Shipment");
    }

    const currentState = String(shipment.status || "").toUpperCase();
    const cleanReason = String(reason || "").trim() || "Cancelled from Admin Dashboard";
    const forceLocal = Boolean(options?.forceLocal);

    if (currentState === "CANCELLED") {
      const order = shipment.orderId
        ? await OrderModel.findById(shipment.orderId).lean().exec().catch(() => null)
        : null;
      await this.handleForwardShipmentCancelled(shipment, order, "Shipment cancelled");
      return {
        success: true,
        shipment,
        message: "Shipment is already cancelled.",
      };
    }

    if (["DELIVERED", "FAILED", "RTO_DELIVERED", "LOST", "DAMAGED", "DESTROYED", "DISPOSED_OFF"].includes(currentState)) {
      throw new AppError(`Cannot cancel shipment in terminal state: ${currentState}`, 400);
    }

    if (["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "NDR", "RTO_INITIATED", "RTO_IN_TRANSIT"].includes(currentState)) {
      throw new AppError(
        "Shipment has already been picked up or is in transit. It cannot be cancelled directly.",
        400
      );
    }

    if (!forceLocal && !["PENDING", "UNKNOWN"].includes(currentState) && shipment.provider !== "manual") {
      const providerInstance = ShippingProviderFactory.create(shipment.provider);
      await providerInstance.cancelShipment(
        shipment.providerShipmentId || shipment.shipmentId || "",
        shipment.awb || "",
        shipment.providerOrderId
      );
    }

    shipment.status = "CANCELLED";
    shipment.providerStatus = forceLocal
      ? `Force re-routed locally (do not hand over${shipment.awb ? ` AWB ${shipment.awb}` : ""}): ${cleanReason}`
      : `Cancelled: ${cleanReason}`;
    await shipment.save();

    const order = shipment.orderId
      ? await OrderModel.findById(shipment.orderId).lean().exec().catch(() => null)
      : null;
    await this.handleForwardShipmentCancelled(
      shipment,
      order,
      forceLocal
        ? `Shipment force re-routed locally (${String(shipment.provider || "courier").toUpperCase()} — do NOT hand over old parcel): ${cleanReason}`
        : `Shipment cancelled (${String(shipment.provider || "courier").toUpperCase()}): ${cleanReason}`
    );

    logger.info(
      `[ShipmentService] Shipment ${shipmentId} ${forceLocal ? "force-cancelled locally for re-route" : "cancelled"} (${cleanReason})`
    );

    return {
      success: true,
      shipment,
      message: forceLocal
        ? "Shipment force-cancelled locally. Do NOT hand over the old parcel to pickup. You can now pack and ship from another warehouse."
        : "Shipment cancelled. You can now create a new shipment from another warehouse.",
    };
  }

  private static parseValidEtdDate(raw: unknown): Date | undefined {
    if (!raw) return undefined;
    const d = new Date(String(raw));
    if (Number.isNaN(d.getTime())) return undefined;
    return d;
  }

  private static extractOrderUserId(rawUserId: unknown): string | undefined {
    if (!rawUserId) return undefined;
    if (typeof rawUserId === "string") {
      const trimmed = rawUserId.trim();
      return trimmed || undefined;
    }
    if (rawUserId instanceof mongoose.Types.ObjectId) {
      return rawUserId.toHexString();
    }
    if (typeof rawUserId === "object") {
      const obj = rawUserId as Record<string, unknown>;
      if (obj._id instanceof mongoose.Types.ObjectId) {
        return obj._id.toHexString();
      }
      if (typeof obj._id === "string" && obj._id.trim()) {
        return obj._id.trim();
      }
      if (typeof obj.toHexString === "function") {
        const hex = String(obj.toHexString()).trim();
        return hex || undefined;
      }
    }
    return undefined;
  }

  private static async applyRecipientEmailOverride(
    order: any,
    orderId: string,
    rawRecipientEmail?: string
  ): Promise<string | undefined> {
    if (typeof rawRecipientEmail !== "string" || !rawRecipientEmail.trim()) {
      return undefined;
    }
    const emailCheck = validateCustomerEmail(rawRecipientEmail);
    if (!emailCheck.isValid) {
      throw new AppError(emailCheck.error || "Please provide a valid customer email address.", 400);
    }
    const cleanEmail = emailCheck.email;
    const emailUpdates: Record<string, string> = {
      "shippingAddress.email": cleanEmail,
    };
    if (!order.shippingAddress) {
      (order as any).shippingAddress = {};
    }
    order.shippingAddress.email = cleanEmail;
    if (!order.customerEmail || !validateCustomerEmail(order.customerEmail).isValid) {
      order.customerEmail = cleanEmail;
      emailUpdates.customerEmail = cleanEmail;
    }
    if (!order.userId && (!order.guestEmail || !validateCustomerEmail(order.guestEmail).isValid)) {
      order.guestEmail = cleanEmail;
      emailUpdates.guestEmail = cleanEmail;
    }
    await OrderModel.findByIdAndUpdate(orderId, emailUpdates);
    return cleanEmail;
  }

  private static async resolveOrderEmailRecipient(order: any): Promise<string | undefined> {
    const direct = extractValidCustomerEmail(order);
    if (direct) {
      return direct;
    }
    const userIdStr = this.extractOrderUserId(order?.userId);
    if (userIdStr) {
      try {
        const user = await UserRepository.findById(userIdStr);
        const userEmailCheck = validateCustomerEmail(user?.email);
        if (userEmailCheck.isValid) {
          return userEmailCheck.email;
        }
      } catch {}
    }
    return undefined;
  }

  /**
   * Sends the Shipment Dispatched email with live tracking details and the official GST Tax Invoice PDF attached.
   * Uses addEmailJob() so BullMQ handles high-volume queuing/retries and falls back to direct AWS SES if Redis/worker is down.
   */
  private static async dispatchShipmentDispatchedEmail(
    order: any,
    shipmentMeta: { courierName?: string; awb?: string; trackingUrl?: string }
  ): Promise<void> {
    const orderNumber = String(order?.orderNumber || order?._id || order?.id || "");
    const orderDbId = String(order?._id || order?.id || "").trim();
    let claimed = false;
    try {
      if (order?.shippedEmailSentAt) return;
      const emailTarget = await this.resolveOrderEmailRecipient(order);
      if (!emailTarget) {
        void recordOrderNotificationIssue(orderDbId, "shipped_email", "skipped", "Customer email address is missing", orderNumber);
        return;
      }

      const canUseDbClaim =
        Boolean(orderDbId) &&
        mongoose.Types.ObjectId.isValid(orderDbId) &&
        (mongoose.connection?.readyState === 1 || Boolean((OrderModel.findOneAndUpdate as any)?.mock));
      if (canUseDbClaim) {
        const claimedDoc = await OrderModel.findOneAndUpdate(
          {
            _id: orderDbId,
            $or: [{ shippedEmailSentAt: { $exists: false } }, { shippedEmailSentAt: null }],
          },
          { $set: { shippedEmailSentAt: new Date() } },
          { new: true }
        )
          .lean()
          .exec();
        if (!claimedDoc) return;
        claimed = true;
      }

      const attachments: QueuedAttachment[] = [];
      let invoiceAttached = false;

      try {
        const { InvoiceGenerator } = await import("../../core/utils/invoiceGenerator");
        const pdfBuffer = await InvoiceGenerator.generateInvoiceBuffer(order);
        if (pdfBuffer && pdfBuffer.length > 0) {
          attachments.push({
            filename: `Store4Riders_Tax_Invoice_${orderNumber}.pdf`,
            content: pdfBuffer.toString("base64"),
            encoding: "base64",
            contentType: "application/pdf",
          });
          invoiceAttached = true;
        }
      } catch (pdfErr: any) {
        logger.warn(
          `[ShipmentService] Could not generate PDF invoice for dispatch email #${orderNumber}:`,
          pdfErr?.message || pdfErr
        );
      }

      const inlineLogoBase64 = getInlineBrandLogoBase64();
      let logoSrcOverride: string | undefined;
      if (inlineLogoBase64) {
        attachments.push({
          filename: "Store4riders-Logo.jpg",
          content: inlineLogoBase64,
          encoding: "base64",
          contentType: "image/jpeg",
          cid: "store4riders-logo",
        });
        logoSrcOverride = "cid:store4riders-logo";
      }

      const addr = order?.shippingAddress || {};
      const customerName = addr.fullName || addr.name || "Rider";
      const itemsCount = Array.isArray(order?.items)
        ? order.items.reduce((sum: number, it: any) => sum + (Number(it?.quantity) || 1), 0)
        : undefined;

      const subject = EmailSubjects.shipmentDispatched(orderNumber, shipmentMeta.awb, invoiceAttached);
      const html = renderShipmentDispatchedEmail({
        orderNumber,
        customerName,
        courierName: shipmentMeta.courierName || "Courier Partner",
        trackingAwb: shipmentMeta.awb || "Pending",
        trackingUrl: shipmentMeta.trackingUrl,
        itemsCount,
        invoiceAttached,
        logoSrcOverride,
      });

      try {
        const dispatchMode = await addEmailJob(emailTarget, subject, html, attachments.length > 0 ? attachments : undefined, {
          throwOnFallbackError: true,
          notificationMeta: {
            orderId: orderDbId,
            orderNumber,
            issueKey: "shipped_email",
            sentAtField: "shippedEmailSentAt",
            label: "Order dispatched email",
          },
        });
        void clearOrderNotificationIssue(orderDbId, "shipped_email");
        if (dispatchMode === "direct" && orderDbId && mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            {
              $push: {
                notes: {
                  text: `[Email Sent] Order dispatched email sent to ${emailTarget}${shipmentMeta.awb ? ` (AWB: ${shipmentMeta.awb})` : ""}`,
                  author: "system",
                  timestamp: new Date(),
                },
              },
            }
          ).catch(() => {});
        }
        try {
          const { adminEventHub } = await import("../../core/events/adminEventHub");
          adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber });
        } catch {}
      } catch (sendErr: any) {
        if (claimed) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            { $unset: { shippedEmailSentAt: 1 } }
          ).exec();
        }
        void recordOrderNotificationIssue(orderDbId, "shipped_email", "failed", sendErr?.message || "Order dispatched email failed", orderNumber);
        throw sendErr;
      }
    } catch (err: any) {
      logger.warn(
        `[ShipmentService] Failed to dispatch shipment email for #${orderNumber}:`,
        err?.message || err
      );
    }
  }

  private static async notifyExchangeMilestone(
    order: any,
    params: {
      subject: string;
      title: string;
      stageLabel: string;
      details: string;
      paragraphs: string[];
      highlightBox?: string;
      ctaLabel?: string;
      ctaUrl?: string;
      tone?: "neutral" | "success" | "danger";
    }
  ): Promise<void> {
    void sendExchangeUpdateWhatsApp(order, {
      stageLabel: params.stageLabel,
      details: params.details,
    }).catch(() => {});

    try {
      const emailTarget = await this.resolveOrderEmailRecipient(order);
      if (!emailTarget) return;
      const html = renderTransactionalNoticeEmail({
        title: params.title,
        customerName: order?.shippingAddress?.fullName || order?.shippingAddress?.name,
        tone: params.tone || "neutral",
        paragraphs: params.paragraphs,
        highlightBox: params.highlightBox,
        ctaLabel: params.ctaLabel,
        ctaUrl: params.ctaUrl,
      });
      await addEmailJob(emailTarget, params.subject, html);
    } catch (err: any) {
      logger.warn(
        `[ShipmentService] Failed to send exchange milestone email for #${order?.orderNumber || order?._id}:`,
        err?.message || err
      );
    }
  }

  private static async dispatchOrderDeliveredEmail(order: any): Promise<void> {
    const orderNumber = String(order?.orderNumber || order?._id || order?.id || "");
    const orderDbId = String(order?._id || order?.id || "").trim();
    try {
      if (!order || order.deliveredEmailSentAt) return;
      if (!isEmailConfigured()) {
        void recordOrderNotificationIssue(orderDbId, "delivered_email", "skipped", "AWS SES email is not configured", orderNumber);
        return;
      }
      const emailTarget = await this.resolveOrderEmailRecipient(order);
      if (!emailTarget) {
        void recordOrderNotificationIssue(orderDbId, "delivered_email", "skipped", "Customer email address is missing", orderNumber);
        return;
      }

      const canUseDbClaim =
        Boolean(orderDbId) &&
        mongoose.Types.ObjectId.isValid(orderDbId) &&
        (mongoose.connection?.readyState === 1 || Boolean((OrderModel.findOneAndUpdate as any)?.mock));
      let claimed = false;
      if (canUseDbClaim) {
        const claimedDoc = await OrderModel.findOneAndUpdate(
          {
            _id: orderDbId,
            $or: [{ deliveredEmailSentAt: { $exists: false } }, { deliveredEmailSentAt: null }],
          },
          { $set: { deliveredEmailSentAt: new Date() } },
          { new: true }
        )
          .lean()
          .exec();
        if (!claimedDoc) return;
        claimed = true;
      }

      const frontendBase = (ENV.FRONTEND_URL || "https://store4riders.com").trim().replace(/\/+$/, "");
      const orderUrl = `${frontendBase}/account/orders/${encodeURIComponent(orderDbId || orderNumber)}`;
      const html = renderOrderDeliveredEmail({
        orderNumber,
        customerName: order?.shippingAddress?.fullName || order?.shippingAddress?.name,
        orderUrl,
      });
      try {
        const dispatchMode = await addEmailJob(emailTarget, EmailSubjects.orderDelivered(orderNumber), html, undefined, {
          throwOnFallbackError: true,
          notificationMeta: {
            orderId: orderDbId,
            orderNumber,
            issueKey: "delivered_email",
            sentAtField: "deliveredEmailSentAt",
            label: "Order delivered email",
          },
        });
        void clearOrderNotificationIssue(orderDbId, "delivered_email");
        if (dispatchMode === "direct" && orderDbId && mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            {
              $push: {
                notes: {
                  text: `[Email Sent] Order delivered email sent to ${emailTarget}`,
                  author: "system",
                  timestamp: new Date(),
                },
              },
            }
          ).catch(() => {});
        }
        try {
          const { adminEventHub } = await import("../../core/events/adminEventHub");
          adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber });
        } catch {}
      } catch (sendErr: any) {
        if (claimed) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            { $unset: { deliveredEmailSentAt: 1 } }
          ).exec();
        }
        void recordOrderNotificationIssue(orderDbId, "delivered_email", "failed", sendErr?.message || "Order delivered email failed", orderNumber);
        throw sendErr;
      }
    } catch (err: any) {
      logger.warn(`[ShipmentService] Failed to send delivered email for #${orderNumber}:`, err?.message || err);
    }
  }

  /**
   * Detects destination hub arrival (explicit hub scan, customer city match post-pickup,
   * or OUT_FOR_DELIVERY) and dispatches order_reached_destination_hub at most once per shipment.
   */
  private static async notifyDestinationHubIfReached(params: {
    shipment: any;
    order: any;
    mappedStatus: "IN_TRANSIT" | "OUT_FOR_DELIVERY";
    existingUpperStatus: string;
    scanLocation?: string;
    scanMessage?: string;
    rawStatusText?: string;
  }): Promise<void> {
    const { shipment, order, mappedStatus, existingUpperStatus, scanLocation, scanMessage, rawStatusText } = params;
    if (!order || !shipment) return;
    if (existingUpperStatus === "DELIVERED") return;
    const ordStatus = String(order.status || "").toLowerCase();
    if (["delivered", "cancelled", "refunded", "return_requested", "return_approved", "return_picked", "returned"].includes(ordStatus)) {
      return;
    }

    const waEnabled =
      !shipment.destinationHubWaSentAt &&
      Boolean((process.env.WHATSAPP_PROVIDER || "").trim()) &&
      Boolean((process.env.WHATSAPP_TEMPLATE_DESTINATION_HUB || "").trim());
    const emailEnabled = !shipment.destinationHubEmailSentAt && isEmailConfigured();
    if (!waEnabled && !emailEnabled) return;

    const customerCity = String(order?.shippingAddress?.city || "").trim();
    const combinedStatusText = `${rawStatusText || ""} ${scanMessage || ""}`.trim();
    const hasExplicitHubText =
      /(reached|arrived)\s+(at\s+)?destination|destination\s+hub|reached\s+.*delivery\s+hub/i.test(
        combinedStatusText
      );

    let matchesCustomerCity = false;
    if (
      mappedStatus === "IN_TRANSIT" &&
      customerCity.length >= 3 &&
      scanLocation &&
      (existingUpperStatus === "PICKED_UP" || existingUpperStatus === "IN_TRANSIT")
    ) {
      const escapedCity = customerCity.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      const cityRegex = new RegExp(`(^|[^a-z0-9])${escapedCity}([^a-z0-9]|$)`, "i");
      matchesCustomerCity = cityRegex.test(scanLocation);
    }

    const reachedHub =
      mappedStatus === "OUT_FOR_DELIVERY" || hasExplicitHubText || matchesCustomerCity;
    if (!reachedHub) return;

    const shipmentIdStr = String(shipment._id || shipment.id || "").trim();
    const canUseDbClaim =
      Boolean(shipmentIdStr) &&
      mongoose.Types.ObjectId.isValid(shipmentIdStr) &&
      (mongoose.connection?.readyState === 1 || Boolean((ShipmentModel.findOneAndUpdate as any)?.mock));
    const resolvedCity = customerCity || String(scanLocation || "").trim() || "your city";

    if (waEnabled) {
      let claimedWa = false;
      if (canUseDbClaim) {
        const claimedDoc = await ShipmentModel.findOneAndUpdate(
          {
            _id: shipmentIdStr,
            $or: [{ destinationHubWaSentAt: { $exists: false } }, { destinationHubWaSentAt: null }],
          },
          { $set: { destinationHubWaSentAt: new Date() } },
          { new: true }
        )
          .lean()
          .exec();
        if (claimedDoc) claimedWa = true;
        else claimedWa = false;
      }
      if (!canUseDbClaim || claimedWa) {
        shipment.destinationHubWaSentAt = new Date();
        const res = await sendOrderReachedDestinationHubWhatsApp(order, resolvedCity);
        if (!res.sent && !res.skipped && claimedWa) {
          shipment.destinationHubWaSentAt = undefined;
          await ShipmentModel.updateOne(
            { _id: shipmentIdStr },
            { $unset: { destinationHubWaSentAt: 1 } }
          ).exec();
          void recordOrderNotificationIssue(
            String(order?._id || order?.id || shipment.orderId || ""),
            "destination_hub_wa",
            "failed",
            res.reason || "Destination hub WhatsApp failed",
            String(order?.orderNumber || "")
          );
        } else if (!res.sent && res.skipped && res.reason) {
          void recordOrderNotificationIssue(
            String(order?._id || order?.id || shipment.orderId || ""),
            "destination_hub_wa",
            "skipped",
            res.reason,
            String(order?.orderNumber || "")
          );
        } else if (res.sent) {
          const ordId = String(order?._id || order?.id || shipment.orderId || "");
          void clearOrderNotificationIssue(ordId, "destination_hub_wa");
          if (ordId && mongoose.Types.ObjectId.isValid(ordId) && mongoose.connection?.readyState === 1) {
            await OrderModel.updateOne(
              { _id: ordId },
              {
                $push: {
                  whatsappMessages: {
                    direction: "outbound",
                    text: `Reached destination hub template sent for #${order?.orderNumber || ordId} (${resolvedCity})`,
                    sender: "system",
                    timestamp: new Date(),
                  },
                },
              }
            ).catch(() => {});
          }
          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("SHIPMENT_UPDATED", {
              orderId: ordId,
              orderNumber: String(order?.orderNumber || ""),
              shipmentId: shipmentIdStr,
              status: shipment.status,
            });
          } catch {}
        }
      }
    }

    if (emailEnabled) {
      try {
        const emailTarget = await this.resolveOrderEmailRecipient(order);
        if (emailTarget) {
          let claimedEmail = false;
          if (canUseDbClaim) {
            const claimedDoc = await ShipmentModel.findOneAndUpdate(
              {
                _id: shipmentIdStr,
                $or: [{ destinationHubEmailSentAt: { $exists: false } }, { destinationHubEmailSentAt: null }],
              },
              { $set: { destinationHubEmailSentAt: new Date() } },
              { new: true }
            )
              .lean()
              .exec();
            if (!claimedDoc) return;
            claimedEmail = true;
          }
          shipment.destinationHubEmailSentAt = new Date();
          const orderNumber = String(order?.orderNumber || order?._id || "");
          const html = renderDestinationHubEmail({
            orderNumber,
            customerName: order?.shippingAddress?.fullName || order?.shippingAddress?.name,
            city: resolvedCity,
            trackingUrl: shipment.trackingUrl,
          });
          try {
            const ordId = String(order?._id || order?.id || shipment.orderId || "");
            const dispatchMode = await addEmailJob(
              emailTarget,
              EmailSubjects.destinationHubReached(orderNumber, resolvedCity),
              html,
              undefined,
              {
                throwOnFallbackError: true,
                notificationMeta: {
                  orderId: ordId,
                  orderNumber,
                  shipmentId: shipmentIdStr,
                  issueKey: "destination_hub_email",
                  sentAtField: "destinationHubEmailSentAt",
                  label: "Destination hub email",
                },
              }
            );
            void clearOrderNotificationIssue(ordId, "destination_hub_email");
            if (dispatchMode === "direct" && ordId && mongoose.Types.ObjectId.isValid(ordId) && mongoose.connection?.readyState === 1) {
              await OrderModel.updateOne(
                { _id: ordId },
                {
                  $push: {
                    notes: {
                      text: `[Email Sent] Destination hub email sent to ${emailTarget} (${resolvedCity})`,
                      author: "system",
                      timestamp: new Date(),
                    },
                  },
                }
              ).catch(() => {});
            }
            try {
              const { adminEventHub } = await import("../../core/events/adminEventHub");
              adminEventHub.publish("SHIPMENT_UPDATED", {
                orderId: ordId,
                orderNumber,
                shipmentId: shipmentIdStr,
                status: shipment.status,
              });
            } catch {}
          } catch (sendErr: any) {
            if (claimedEmail) {
              shipment.destinationHubEmailSentAt = undefined;
              await ShipmentModel.updateOne(
                { _id: shipmentIdStr },
                { $unset: { destinationHubEmailSentAt: 1 } }
              ).exec();
            }
            void recordOrderNotificationIssue(
              String(order?._id || order?.id || shipment.orderId || ""),
              "destination_hub_email",
              "failed",
              sendErr?.message || "Destination hub email failed",
              orderNumber
            );
            throw sendErr;
          }
        }
      } catch (err: any) {
        logger.warn(`[ShipmentService] Failed to send destination hub email:`, err?.message || err);
      }
    }
  }

  private static notifyWhatsAppDispatchAndInvoice(
    order: any,
    shipmentMeta: { courierName?: string; awb?: string; trackingUrl?: string }
  ) {
    void this.dispatchShipmentDispatchedEmail(order, shipmentMeta).catch(() => {});
    void sendOrderShippedWhatsAppOnce(order, shipmentMeta, undefined, sendOrderShippedWhatsApp).catch(() => {});
    if ((process.env.WHATSAPP_TEMPLATE_INVOICE_PDF || "").trim()) {
      void (async () => {
        try {
          const { InvoiceGenerator } = await import("../../core/utils/invoiceGenerator");
          const invoiceUrl = order?.invoiceUrl || (await InvoiceGenerator.generateAndSaveInvoice(order));
          if (invoiceUrl) {
            const invRes = await sendInvoicePdfWhatsApp(order, invoiceUrl);
            const ordId = String(order?._id || order?.id || "");
            if (invRes?.sent) {
              void clearOrderNotificationIssue(ordId, "invoice_wa");
              if (ordId && mongoose.Types.ObjectId.isValid(ordId) && mongoose.connection?.readyState === 1) {
                await OrderModel.updateOne(
                  { _id: ordId },
                  {
                    $push: {
                      whatsappMessages: {
                        direction: "outbound",
                        text: `Invoice PDF sent on WhatsApp (#${order?.orderNumber || ordId})`,
                        sender: "system",
                        timestamp: new Date(),
                      },
                    },
                  }
                ).catch(() => {});
              }
              try {
                const { adminEventHub } = await import("../../core/events/adminEventHub");
                adminEventHub.publish("ORDER_UPDATED", { orderId: ordId, orderNumber: order?.orderNumber });
              } catch {}
            } else if (invRes?.reason) {
              void recordOrderNotificationIssue(
                ordId,
                "invoice_wa",
                invRes.skipped ? "skipped" : "failed",
                invRes.reason,
                order?.orderNumber
              );
            }
          }
        } catch (err: any) {
          logger.warn(
            `[ShipmentService] Failed to send WhatsApp invoice PDF for #${order?.orderNumber || order?._id}:`,
            err?.message || err
          );
        }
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
      let foundAwb: string | undefined;
      let foundCourier: string | undefined;

      if (shipment.provider === "shiprocket" && (shipment.providerOrderId || shipment.providerShipmentId || shipment.shipmentId)) {
        const { ShiprocketProvider } = await import("../../core/shipping/ShiprocketProvider");
        const srProvider = new ShiprocketProvider();
        try {
          const orderIdToQuery = shipment.providerOrderId || shipment.providerShipmentId || shipment.shipmentId;
          const orderDetails = await srProvider.getOrderDetails(orderIdToQuery!);
          const rawShipments = orderDetails?.shipments;
          const firstShipment = Array.isArray(rawShipments) ? rawShipments[0] : rawShipments;
          const rawSrStatus = String(
            orderDetails?.status ||
            firstShipment?.status ||
            orderDetails?.shipment_status ||
            ""
          ).trim();
          const mappedSrStatus = this.normalizeCourierStatus(rawSrStatus);
          if (mappedSrStatus === "CANCELLED" || Number(orderDetails?.status_code) === 5) {
            shipment.status = "CANCELLED";
            shipment.providerStatus = rawSrStatus || "Cancelled in Shiprocket Dashboard";
            await shipment.save();
            const linkedOrder = shipment.orderId
              ? await OrderModel.findById(shipment.orderId).lean().exec().catch(() => null)
              : null;
            await this.handleForwardShipmentCancelled(
              shipment,
              linkedOrder,
              "Shipment cancelled in Shiprocket Dashboard"
            );
            return shipment;
          }

          foundAwb = firstShipment?.awb || firstShipment?.awb_code || orderDetails?.awb_code || orderDetails?.awb;
          foundCourier = firstShipment?.courier || firstShipment?.courier_name || orderDetails?.courier_name;

          if (!foundAwb && (shipment.providerShipmentId || shipment.shipmentId)) {
            const srShipmentId = shipment.providerShipmentId || shipment.shipmentId;
            if (srShipmentId && srShipmentId !== orderIdToQuery) {
              const srShipmentDetails = await srProvider.getShipmentDetails(srShipmentId).catch(() => null);
              const mappedShipStatus = this.normalizeCourierStatus(String(srShipmentDetails?.status || ""));
              if (mappedShipStatus === "CANCELLED") {
                shipment.status = "CANCELLED";
                shipment.providerStatus = String(srShipmentDetails?.status || "Cancelled in Shiprocket Dashboard");
                await shipment.save();
                const linkedOrder = shipment.orderId
                  ? await OrderModel.findById(shipment.orderId).lean().exec().catch(() => null)
                  : null;
                await this.handleForwardShipmentCancelled(
                  shipment,
                  linkedOrder,
                  "Shipment cancelled in Shiprocket Dashboard"
                );
                return shipment;
              }
              foundAwb = srShipmentDetails?.awb || srShipmentDetails?.awb_code;
              foundCourier = srShipmentDetails?.courier_name || srShipmentDetails?.courier || foundCourier;
            }
          }
        } catch (srErr: any) {
          logger.warn(`Failed to check Shiprocket order status: ${srErr.message}`);
          throw new AppError("No AWB assigned yet. Please assign a courier in Shiprocket first.", 400);
        }
      } else if (shipment.provider === "delhivery") {
        const { DelhiveryProvider } = await import("../../core/shipping/DelhiveryProvider");
        const dlvProvider = new DelhiveryProvider();
        let refToQuery = shipment.providerOrderId;
        if (!refToQuery && shipment.orderId) {
          const linkedOrd: any = await OrderModel.findById(shipment.orderId).select("orderNumber").lean().exec().catch(() => null);
          refToQuery = linkedOrd?.orderNumber;
        }
        if (refToQuery) {
          const refResult = await dlvProvider.getShipmentByReference(refToQuery);
          if (refResult?.status && this.normalizeCourierStatus(refResult.status) === "CANCELLED") {
            shipment.status = "CANCELLED";
            shipment.providerStatus = String(refResult.status || "Cancelled in Delhivery Dashboard");
            await shipment.save();
            const linkedOrder = shipment.orderId
              ? await OrderModel.findById(shipment.orderId).lean().exec().catch(() => null)
              : null;
            await this.handleForwardShipmentCancelled(
              shipment,
              linkedOrder,
              "Shipment cancelled in Delhivery Dashboard"
            );
            return shipment;
          }
          foundAwb = refResult?.awb;
          foundCourier = foundAwb ? "Delhivery Surface" : undefined;
        }
      } else if (shipment.provider === "xpressbees" && (shipment.providerShipmentId || shipment.shipmentId)) {
        const { XpressbeesProvider } = await import("../../core/shipping/XpressbeesProvider");
        const xbProvider = new XpressbeesProvider();
        const xbId = shipment.providerShipmentId || shipment.shipmentId;
        if (xbId) {
          const xbDetails = await xbProvider.getShipmentDetails(xbId);
          if (xbDetails?.status && this.normalizeCourierStatus(xbDetails.status) === "CANCELLED") {
            shipment.status = "CANCELLED";
            shipment.providerStatus = String(xbDetails.status || "Cancelled in Xpressbees Dashboard");
            await shipment.save();
            const linkedOrder = shipment.orderId
              ? await OrderModel.findById(shipment.orderId).lean().exec().catch(() => null)
              : null;
            await this.handleForwardShipmentCancelled(
              shipment,
              linkedOrder,
              "Shipment cancelled in Xpressbees Dashboard"
            );
            return shipment;
          }
          foundAwb = xbDetails?.awb;
          foundCourier = xbDetails?.courierName;
        }
      }

      if (foundAwb) {
        const providerDisplay =
          shipment.provider === "shiprocket"
            ? "Shiprocket"
            : shipment.provider === "delhivery"
            ? "Delhivery Surface"
            : shipment.provider === "xpressbees"
            ? "Xpressbees Express"
            : shipment.provider;
        shipment.awb = foundAwb;
        shipment.courierName = foundCourier || shipment.courierName || providerDisplay;
        shipment.status = "AWB_ASSIGNED";
        shipment.providerStatus = `AWB Assigned in ${providerDisplay} Dashboard`;
        shipment.trackingUrl = this.resolveProviderTrackingUrl(shipment.provider, foundAwb);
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
          } else if (["pending", "confirmed", "processing"].includes(String(order.status || "").toLowerCase())) {
            order.status = "packed";
          }
          if (!order.notes) order.notes = [];
          order.notes.push({
            text: `AWB ${foundAwb} synced from ${providerDisplay} (${shipment.courierName})`,
            author: "admin",
            timestamp: new Date(),
          });
          await order.save();
          if (isExchangeFwd) {
            void this.notifyExchangeMilestone(order, {
              subject: EmailSubjects.exchangeDispatched(order.orderNumber, foundAwb),
              title: "Replacement Gear Dispatched",
              stageLabel: "Replacement Dispatched",
              details: `${shipment.courierName || providerDisplay} (AWB: ${foundAwb})`,
              paragraphs: [
                `Your replacement gear for Order #${order.orderNumber} has been dispatched via ${shipment.courierName || providerDisplay}.`,
              ],
              highlightBox: `Courier: ${shipment.courierName || providerDisplay} | Tracking AWB: ${foundAwb}`,
              ctaLabel: shipment.trackingUrl ? "Track Replacement Live" : undefined,
              ctaUrl: shipment.trackingUrl || undefined,
              tone: "success",
            }).catch(() => {});
          }
          this.notifySnapmintTrackingIfEligible(shipment, order);
          this.publishShipmentUpdatedEvent(shipment, order.orderNumber);
        }
      } else if (shipment.provider === "shiprocket" && (shipment.providerOrderId || shipment.providerShipmentId || shipment.shipmentId)) {
        return {
          ...shipment.toObject(),
          message: "Order is in Shiprocket Dashboard, but AWB has not been assigned yet. Please assign courier inside Shiprocket.",
        };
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
        shipment.trackingUrl = `https://store4riders.shiprocket.co/tracking/${shipment.awb}`;
      } else if (activeProvider === "delhivery") {
        shipment.trackingUrl = `https://www.delhivery.com/track/package/${shipment.awb}`;
      } else if (activeProvider === "xpressbees") {
        shipment.trackingUrl = `https://www.xpressbees.com/track?awb=${shipment.awb}`;
      }
    }

    const providerInstance = ShippingProviderFactory.create(activeProvider);
    const trackingInfo = await providerInstance.getTrackingInfo(shipment.awb);

    if (
      !trackingInfo.success &&
      activeProvider === "shiprocket" &&
      (shipment.providerOrderId || shipment.providerShipmentId || shipment.shipmentId)
    ) {
      try {
        const { ShiprocketProvider } = await import("../../core/shipping/ShiprocketProvider");
        const srProvider = new ShiprocketProvider();
        const orderIdToQuery = shipment.providerOrderId || shipment.providerShipmentId || shipment.shipmentId;
        const orderDetails = await srProvider.getOrderDetails(orderIdToQuery!);
        const rawShipments = orderDetails?.shipments;
        const firstShipment = Array.isArray(rawShipments) ? rawShipments[0] : rawShipments;
        const rawSrStatus = String(orderDetails?.status || firstShipment?.status || "").trim();
        if (this.normalizeCourierStatus(rawSrStatus) === "CANCELLED" || Number(orderDetails?.status_code) === 5) {
          shipment.status = "CANCELLED";
          shipment.providerStatus = rawSrStatus || "Cancelled in Shiprocket Dashboard";
          await shipment.save();
          const linkedOrder = shipment.orderId
            ? await OrderModel.findById(shipment.orderId).lean().exec().catch(() => null)
            : null;
          await this.handleForwardShipmentCancelled(
            shipment,
            linkedOrder,
            "Shipment cancelled in Shiprocket Dashboard"
          );
          return shipment;
        }
      } catch {
        // Non-fatal fallback
      }
    }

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

      const latestSyncEvent =
        Array.isArray(trackingInfo.events) && trackingInfo.events.length > 0
          ? trackingInfo.events[0]
          : undefined;

      await this.applyNormalizedShipmentTransition({
        shipment,
        mappedStatus,
        isReverse,
        isExchangeFwd,
        order: linkedOrder,
        providerKey: activeProvider,
        scanLocation: latestSyncEvent?.location,
        scanMessage: (latestSyncEvent as any)?.message || latestSyncEvent?.status,
        rawStatusText: trackingInfo.currentStatus,
        eventTimestamp: (latestSyncEvent as any)?.timestamp || (latestSyncEvent as any)?.date,
        trackingEvents: Array.isArray(trackingInfo.events) ? (trackingInfo.events as any[]) : undefined,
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

      const eventsToPersist =
        trackingInfo.events && trackingInfo.events.length > 0
          ? trackingInfo.events
          : trackingInfo.currentStatus && trackingInfo.currentStatus !== "UNKNOWN"
          ? [
              {
                status: trackingInfo.currentStatus,
                providerStatus: trackingInfo.currentStatus,
                location: "",
                timestamp: new Date(),
                activity: trackingInfo.currentStatus,
                description: trackingInfo.currentStatus,
              },
            ]
          : [];

      if (eventsToPersist.length > 0) {
        try {
          const { ShippingTrackingEventModel } = await import("./models/shipping-tracking-event.model");
          for (const ev of eventsToPersist) {
            const evTimestamp = this.parseCourierTimestamp(ev.timestamp) || new Date();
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
    let srOrderId: string | undefined;
    let shipmentIdRef: string | undefined;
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
      srOrderId = safePayload.sr_order_id
        ? String(safePayload.sr_order_id)
        : safePayload.order_id
        ? String(safePayload.order_id)
        : undefined;
      shipmentIdRef = safePayload.shipment_id
        ? String(safePayload.shipment_id)
        : safePayload.sr_shipment_id
        ? String(safePayload.sr_shipment_id)
        : undefined;
      const rawAwb = safePayload.awb ?? safePayload.awb_code;
      awb = rawAwb !== undefined && rawAwb !== null ? String(rawAwb).trim() || undefined : undefined;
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
        const d = this.parseCourierTimestamp(safePayload.current_timestamp || safePayload.scans?.[0]?.date);
        if (d) scanTimestamp = d;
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
        const d = this.parseCourierTimestamp(dlvStatus.StatusDateTime);
        if (d) scanTimestamp = d;
      }
    } else if (providerKey === "xpressbees") {
      const xb = safePayload.data && typeof safePayload.data === "object" ? { ...safePayload, ...safePayload.data } : safePayload;
      orderRef = xb.order_number || xb.order_id;
      shipmentIdRef = xb.shipment_id ? String(xb.shipment_id) : undefined;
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
        const d = this.parseCourierTimestamp(xb.status_time || xb.status_date);
        if (d) scanTimestamp = d;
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
      // Resolve Order in DB (handles leading '#' and Shiprocket clone/re-ship suffixes like -R1, -1, _1, (1), -DUP)
      const isReverseOrderRef = /-REV(-\d+)?$/i.test(String(orderRef || ""));
      const isExchangeOrderRef = /-EX(-\d+)?$/i.test(String(orderRef || ""));
      let order: any = await this.resolveOrderFromWebhookRefs(
        providerKey === "shiprocket"
          ? [safePayload.channel_order_id, safePayload.order_id, safePayload.reference_number]
          : [orderRef]
      );

      // 1. Strict identity lookup FIRST (AWB, shipment_id, providerOrderId) so a delayed webhook
      //    for an older warehouse shipment never hits a newer shipment (and vice versa).
      let shipment: any = null;
      const strictIdentityClauses: any[] = [];
      if (awb) strictIdentityClauses.push({ awb });
      if (shipmentIdRef) {
        strictIdentityClauses.push({ providerShipmentId: shipmentIdRef });
        strictIdentityClauses.push({ shipmentId: shipmentIdRef });
      }
      if (srOrderId) {
        strictIdentityClauses.push({ providerOrderId: srOrderId });
      }

      if (strictIdentityClauses.length > 0) {
        const strictCandidate = await ShipmentModel.findOne(
          { $or: strictIdentityClauses },
          undefined,
          { sort: { createdAt: -1 } }
        );
        if (strictCandidate) {
          const candPid = String(strictCandidate.providerShipmentId || strictCandidate.shipmentId || "").trim();
          const candAwb = String(strictCandidate.awb || "").trim();
          const matchedByDirectId = Boolean(
            (awb && candAwb && candAwb === awb) ||
              (shipmentIdRef && candPid && candPid === shipmentIdRef)
          );
          if (
            this.isCompatibleWebhookShipment(strictCandidate, {
              providerKey,
              awb,
              shipmentIdRef,
              srOrderId,
              isReverseOrderRef,
              isExchangeOrderRef,
              matchedByDirectId,
            })
          ) {
            shipment = strictCandidate;
          }
        }
      }

      // 2. Fallback lookup by Order ID ONLY for active, non-conflicting pre-AWB shipments
      if (!shipment && (order || orderRef)) {
        const fallbackClauses: any[] = [];
        if (order) fallbackClauses.push({ orderId: String(order._id) });
        if (orderRef) fallbackClauses.push({ providerOrderId: orderRef });
        if (orderRef && !order) fallbackClauses.push({ orderId: orderRef });

        const fallbackCandidate = await ShipmentModel.findOne(
          {
            $or: fallbackClauses,
            status: { $nin: ["CANCELLED", "FAILED"] },
          },
          undefined,
          { sort: { createdAt: -1 } }
        );
        if (
          fallbackCandidate &&
          this.isCompatibleWebhookShipment(fallbackCandidate, {
            providerKey,
            awb,
            shipmentIdRef,
            srOrderId,
            isReverseOrderRef,
            isExchangeOrderRef,
            matchedByDirectId: false,
          })
        ) {
          shipment = fallbackCandidate;
        }
      }

      if (!order && shipment?.orderId) {
        order = await OrderModel.findById(shipment.orderId);
      }

      // Match or Register Warehouse selected in Courier Dashboard
      const matchedWarehouse = await this.resolveOrAutoRegisterWarehouse({
        providerKey,
        providerRaw: provider,
        pickupLocationName,
        pickupLocationId,
        pickupPincode,
        pickupState,
        pickupCity,
      });

      const mappedStatus = this.normalizeCourierStatus(currentStatusRaw);
      let isNewlyCreatedFromWebhook = false;

      // 3. Auto-create & link a NEW ShipmentModel when a shipment is created directly in
      //    Shiprocket (or courier dashboard) after an earlier warehouse shipment was cancelled/superseded.
      const hasLinkablePayload = Boolean(
        awb ||
        shipmentIdRef ||
        srOrderId ||
        (mappedStatus && mappedStatus !== "CANCELLED")
      );
      const shouldSkipPhantomCancel = mappedStatus === "CANCELLED" && !awb && !shipmentIdRef;

      if (!shipment && order && hasLinkablePayload && !shouldSkipPhantomCancel) {
        const resolvedDims = await this.resolveOrderPackageDimensions(order).catch(() => ({
          weight: 0.5,
          length: 15,
          breadth: 15,
          height: 10,
        }));
        const createdDoc = new ShipmentModel({
          orderId: String(order._id),
          warehouseId: matchedWarehouse
            ? String(matchedWarehouse._id)
            : order.warehouseId
            ? String(order.warehouseId)
            : undefined,
          provider: providerKey,
          shipmentType: isReverseOrderRef ? "reverse" : "forward",
          status: "SHIPMENT_CREATED",
          providerOrderId: srOrderId || (orderRef ? String(orderRef) : undefined),
          providerShipmentId: shipmentIdRef || undefined,
          shipmentId: shipmentIdRef || undefined,
          courierName: courierName || undefined,
          providerStatus: rawProviderStatusText || "Linked from Courier Dashboard",
          totalWeight: resolvedDims.weight,
          customerShippingCharge: order.pricing?.shipping || 0,
          codFee: order.paymentMethod === "cod" ? (order.pricing?.codAmountToCollect || 0) : 0,
          idempotencyKey: `${isExchangeOrderRef ? "exchange_fwd_" : ""}wh_${providerKey}_${order._id}_${shipmentIdRef || awb || srOrderId || Date.now()}`,
        });
        await ensureShipmentPartialIndexes?.();
        try {
          await createdDoc.save();
          shipment = createdDoc;
          isNewlyCreatedFromWebhook = true;
        } catch (saveErr: any) {
          if (saveErr?.code === 11000) {
            const raceOr: any[] = [];
            if (awb) raceOr.push({ provider: providerKey, awb });
            if (shipmentIdRef) raceOr.push({ provider: providerKey, providerShipmentId: shipmentIdRef });
            if (raceOr.length > 0) {
              shipment = await ShipmentModel.findOne({ $or: raceOr });
            }
          } else {
            throw saveErr;
          }
        }
      }

      if (shipment) {
        const wasAwbMissing = !shipment.awb;
        if (awb && !shipment.awb) shipment.awb = awb;
        if (shipmentIdRef && !shipment.providerShipmentId) {
          shipment.providerShipmentId = shipmentIdRef;
        }
        if (shipmentIdRef && !shipment.shipmentId) {
          shipment.shipmentId = shipmentIdRef;
        }
        if (srOrderId && !shipment.providerOrderId) {
          shipment.providerOrderId = srOrderId;
        }
        if (courierName) shipment.courierName = courierName;
        if (shipment.awb && !shipment.trackingUrl) {
          shipment.trackingUrl = this.resolveProviderTrackingUrl(providerKey, shipment.awb);
        }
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

        if (mappedStatus) {
          const webhookEventTimestamp =
            payload.current_timestamp ||
            payload.event_time ||
            payload.timestamp ||
            payload.StatusDateTime ||
            (Array.isArray(payload.scans) && payload.scans[0]?.date) ||
            undefined;
          const webhookTrackingEvents = Array.isArray(payload.scans)
            ? payload.scans.map((s: any) => ({
                status: s?.status || s?.activity,
                message: s?.activity || s?.instructions,
                timestamp: s?.date || s?.timestamp,
              }))
            : undefined;
          await this.applyNormalizedShipmentTransition({
            shipment,
            mappedStatus,
            isReverse: isReverseShipment,
            isExchangeFwd: isExchangeForwardShipment,
            order,
            providerKey,
            scanLocation,
            scanMessage,
            rawStatusText: rawProviderStatusText,
            eventTimestamp: webhookEventTimestamp,
            trackingEvents: webhookTrackingEvents,
          });
        } else if (
          wasAwbMissing &&
          shipment.awb &&
          ["PENDING", "SHIPMENT_CREATED"].includes(String(shipment.status || "").toUpperCase())
        ) {
          shipment.status = "AWB_ASSIGNED";
        }

        await shipment.save();
        logger.info(`[ShipmentService] Updated shipment status from ${provider} webhook to ${shipment.status}`);

        if (
          isNewlyCreatedFromWebhook &&
          order &&
          !isReverseShipment &&
          !isExchangeForwardShipment &&
          !["CANCELLED", "FAILED"].includes(String(shipment.status || "").toUpperCase())
        ) {
          // Ensure order advances to packed if still confirmed/processing and log the newly linked shipment
          const ordStatusLower = String(order.status || "").toLowerCase();
          const linkNoteText = shipment.awb
            ? `New ${providerKey.toUpperCase()} shipment linked (AWB: ${shipment.awb}${shipment.courierName ? ` • ${shipment.courierName}` : ""})`
            : `New ${providerKey.toUpperCase()} shipment linked (Shipment ID: ${shipment.providerShipmentId || shipment.providerOrderId || shipment._id})`;
          const hasLinkNote = Array.isArray(order.notes) && order.notes.some((n: any) => n?.text === linkNoteText);
          const linkUpdateOps: any = {};
          if (["pending", "confirmed", "processing"].includes(ordStatusLower)) {
            linkUpdateOps.$set = { status: "packed" };
          }
          if (!hasLinkNote && !(wasAwbMissing && shipment.awb && ["pending", "confirmed", "processing"].includes(ordStatusLower))) {
            linkUpdateOps.$push = {
              notes: {
                text: linkNoteText,
                author: "system",
                timestamp: new Date(),
              },
            };
          }
          if (Object.keys(linkUpdateOps).length > 0 && order._id) {
            await OrderModel.findByIdAndUpdate(order._id, linkUpdateOps);
          }

          // Reconcile any older pre-pickup forward shipment that was cancelled on another dashboard without a webhook
          await this.reconcileOlderPrePickupShipments(String(order._id), String(shipment._id));

          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("SHIPMENT_CREATED", {
              shipmentId: String(shipment._id),
              orderId: String(order._id),
              orderNumber: order.orderNumber,
              provider: providerKey,
              awb: shipment.awb,
            });
          } catch {}
        }

        if (wasAwbMissing && shipment.awb && order) {
          const assignedAwb = shipment.awb;
          const assignedCourier = shipment.courierName || providerKey.toUpperCase();
          if (isReverseShipment) {
            await OrderModel.findByIdAndUpdate(order._id, {
              $set: {
                "exchangeDetails.reverseAwb": assignedAwb,
                "exchangeDetails.reverseCourier": assignedCourier,
                ...(shipment.trackingUrl ? { "exchangeDetails.reverseTrackingUrl": shipment.trackingUrl } : {}),
              },
            });
          } else if (isExchangeForwardShipment) {
            await OrderModel.findByIdAndUpdate(order._id, {
              $set: {
                "exchangeDetails.replacementAwb": assignedAwb,
                "exchangeDetails.replacementCourier": assignedCourier,
                ...(shipment.trackingUrl ? { "exchangeDetails.replacementTrackingUrl": shipment.trackingUrl } : {}),
              },
            });
            void this.notifyExchangeMilestone(order, {
              subject: EmailSubjects.exchangeDispatched(order.orderNumber, assignedAwb),
              title: "Replacement Gear Dispatched",
              stageLabel: "Replacement Dispatched",
              details: `${assignedCourier} (AWB: ${assignedAwb})`,
              paragraphs: [
                `Your replacement gear for Order #${order.orderNumber} has been dispatched via ${assignedCourier}.`,
              ],
              highlightBox: `Courier: ${assignedCourier} | Tracking AWB: ${assignedAwb}`,
              ctaLabel: shipment.trackingUrl ? "Track Replacement Live" : undefined,
              ctaUrl: shipment.trackingUrl || undefined,
              tone: "success",
            }).catch(() => {});
          } else {
            if (["pending", "confirmed", "processing"].includes(String(order.status || "").toLowerCase())) {
              await OrderModel.findByIdAndUpdate(order._id, {
                $set: { status: "packed" },
                $push: {
                  notes: {
                    text: `AWB ${assignedAwb} assigned via ${providerKey.toUpperCase()} (${assignedCourier})`,
                    author: "system",
                    timestamp: new Date(),
                  },
                },
              });
            }
          }
        }

        const nextWebhookEtdMs = shipment.estimatedDeliveryDate ? new Date(shipment.estimatedDeliveryDate).getTime() : 0;
        if (
          shipment.status !== prevWebhookStatus ||
          nextWebhookEtdMs !== prevWebhookEtdMs ||
          (shipment.awb || "") !== prevWebhookAwb ||
          (shipment.courierName || "") !== prevWebhookCourier
        ) {
          this.notifySnapmintTrackingIfEligible(shipment, order);
        }

        if (mongoose.connection?.readyState === 1 && (mappedStatus || (wasAwbMissing && shipment.awb))) {
          try {
            const { ShippingTrackingEventModel } = await import("./models/shipping-tracking-event.model");
            const webhookScans: Array<{
              internalState: string;
              providerState: string;
              location: string;
              message: string;
              eventTimestamp: Date;
            }> = [];

            if (providerKey === "shiprocket" && Array.isArray(safePayload.scans) && safePayload.scans.length > 0) {
              for (const scan of safePayload.scans.slice(0, 25)) {
                const scanActivity = String(scan?.activity || "").trim();
                const scanDate = this.parseCourierTimestamp(scan?.date);
                if (!scanActivity || !scanDate || Number.isNaN(scanDate.getTime())) continue;
                const scanInternal = this.normalizeCourierStatus(scanActivity) || shipment.status;
                webhookScans.push({
                  internalState: scanInternal,
                  providerState: scanActivity,
                  location: String(scan?.location || "").trim(),
                  message: scanActivity,
                  eventTimestamp: scanDate,
                });
              }
            }

            if (webhookScans.length === 0) {
              webhookScans.push({
                internalState: shipment.status,
                providerState: shipment.providerStatus || currentStatusRaw || shipment.status,
                location: scanLocation || "",
                message: scanMessage || shipment.providerStatus || shipment.status,
                eventTimestamp: scanTimestamp || new Date(),
              });
            }

            for (const ev of webhookScans) {
              await ShippingTrackingEventModel.updateOne(
                {
                  shipmentId: String(shipment._id),
                  internalState: ev.internalState,
                  eventTimestamp: ev.eventTimestamp,
                },
                {
                  $setOnInsert: {
                    shipmentId: String(shipment._id),
                    awb: shipment.awb,
                    provider: providerKey,
                    internalState: ev.internalState,
                    providerState: ev.providerState,
                    location: ev.location,
                    message: ev.message,
                    eventTimestamp: ev.eventTimestamp,
                  },
                },
                { upsert: true }
              );
            }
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
