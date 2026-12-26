/**
 * @file edgistify.service.ts
 * @description Orchestrates Edgistify B2C order push, cancel, return, replacement creation,
 * brand-based shipment scoping, and settlement report generation.
 *
 * All outbound Edgistify calls are:
 * - Idempotent (atomic DB claim prevents duplicate pushes on racing payment callbacks).
 * - Non-blocking at checkout (failures are recorded on the order with attempts & retry queue).
 * - Snapshot-based (`submittedItems[]` ensures future CSV SKU changes never break cancel/return).
 */
import crypto from "crypto";
import ExcelJS from "exceljs";
import mongoose from "mongoose";
import type {
  IEdgistifyEventLog,
  IEdgistifyFulfillmentMode,
  IEdgistifySubmittedItem,
  IOrderEdgistifySync,
} from "@store4riders/shared-types";
import {
  formatDateIST,
  formatDateTimeIST,
  getIstDayBounds,
  parseTimestampAssumingIST,
} from "@store4riders/shared-utils";
import { ENV } from "../config/env";
import { AppError, NotFoundError, UnauthorizedError, ValidationError } from "../errors/AppError";
import { logger } from "../utils/logger";
import { OrderModel } from "../../modules/order/order.model";
import { ProductModel } from "../../modules/product/product.model";
import { BrandModel } from "../../modules/brand/brand.model";
import { SettingRepository } from "../../modules/settings/setting.repository";
import {
  EdgistifyClient,
  getEdgistifyConfig,
  isEdgistifyAutoSyncEnabled,
  isEdgistifyEnabled,
  type EdgResult,
} from "./edgistify.client";
import {
  buildCancelOrderPayload,
  buildCreateOrderPayload,
  buildReturnOrderPayload,
  computePostActionSyncStatus,
  getConfiguredEdgistifyBrandTerms,
  isEdgistifyBrand,
  isOrderAlreadyExistsMessage,
  round2,
  splitOrderItemsByBrand,
  type RequestedLineAction,
} from "./edgistify.mapper";

const MAX_EVENT_LOG_ENTRIES = 50;
const STALE_SYNCING_LOCK_MS = 2 * 60 * 1000;

export interface EdgistifyPushOutcome {
  skipped?: boolean;
  skipReason?: string;
  ok: boolean;
  alreadySynced?: boolean;
  retryable?: boolean;
  status?: number;
  message: string;
  mode?: IEdgistifyFulfillmentMode;
  externalOrderId?: string;
}

export interface ShipmentScopeResult {
  mode: IEdgistifyFulfillmentMode;
  items: any[];
  totalAmount: number;
  blockedReason?: string;
}

async function resolveOrderDoc(orderIdOrNumber: string): Promise<any> {
  const clean = String(orderIdOrNumber || "").trim();
  if (!clean) return null;
  if (mongoose.Types.ObjectId.isValid(clean)) {
    const byId = await OrderModel.findById(clean).lean().exec();
    if (byId) return byId;
  }
  return await OrderModel.findOne({ orderNumber: clean }).lean().exec();
}

async function loadProductsAndBrands(items: any[]): Promise<{
  productsById: Map<string, any>;
  brandsById: Map<string, { name?: string; slug?: string }>;
}> {
  const productIds = Array.from(
    new Set(
      (items || [])
        .map((i) => String(i?.productId || "").trim())
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    )
  );

  const productsById = new Map<string, any>();
  const brandsById = new Map<string, { name?: string; slug?: string }>();

  if (productIds.length > 0 && typeof ProductModel?.find === "function") {
    const products = await ProductModel.find({ _id: { $in: productIds } })
      .select("_id sku edgistifySku name brand brandId basePrice msrpPrice taxClassName variants")
      .lean()
      .exec();
    const brandIds = new Set<string>();
    for (const p of products as any[]) {
      productsById.set(String(p._id), p);
      if (p?.brandId && mongoose.Types.ObjectId.isValid(String(p.brandId))) {
        brandIds.add(String(p.brandId));
      }
    }

    if (brandIds.size > 0 && typeof BrandModel?.find === "function") {
      const brands = await BrandModel.find({ _id: { $in: Array.from(brandIds) } })
        .select("_id name slug")
        .lean()
        .exec();
      for (const b of brands as any[]) {
        brandsById.set(String(b._id), { name: b.name, slug: b.slug });
      }
    }
  }

  return { productsById, brandsById };
}

function appendEvent(
  existing: IEdgistifyEventLog[] | undefined,
  event: IEdgistifyEventLog
): IEdgistifyEventLog[] {
  const next = Array.isArray(existing) ? [...existing, event] : [event];
  return next.length > MAX_EVENT_LOG_ENTRIES ? next.slice(-MAX_EVENT_LOG_ENTRIES) : next;
}

async function resolveStoreGstPricingMode(): Promise<"inclusive" | "exclusive"> {
  try {
    const settings = await SettingRepository.getSettings();
    return settings?.gstPricingMode === "exclusive" ? "exclusive" : "inclusive";
  } catch {
    return "inclusive";
  }
}

async function invalidateLogisticsPipelineCache(): Promise<void> {
  try {
    const redisCache = await import("../cache/redis");
    if (typeof redisCache.clearLogisticsPipelineCaches === "function") {
      await redisCache.clearLogisticsPipelineCaches();
    } else if (typeof redisCache.deleteCache === "function") {
      await redisCache.deleteCache("admin_logistics_pipeline_totals_v3");
    }
  } catch {
    // Non-blocking cache invalidation
  }
}

export class EdgistifyService {
  /**
   * Resolves which items and COD amount Store4Riders' own courier (Shiprocket/Delhivery/Xpressbees)
   * should ship. Returns all items unchanged when Edgistify integration is disabled.
   */
  static async resolveShipmentScope(order: any): Promise<ShipmentScopeResult> {
    const allItems = Array.isArray(order?.items) ? order.items : [];
    const defaultTotal = Number(order?.pricing?.codAmountToCollect ?? order?.pricing?.total ?? 0);

    if (!order || allItems.length === 0) {
      return { mode: "internal", items: allItems, totalAmount: defaultTotal };
    }

    if (!isEdgistifyEnabled() && !order?.edgistify?.fulfillmentMode) {
      return { mode: "internal", items: allItems, totalAmount: defaultTotal };
    }

    const { productsById, brandsById } = await loadProductsAndBrands(allItems);
    const split = splitOrderItemsByBrand(allItems, productsById, brandsById);

    if (split.mode === "internal") {
      return { mode: "internal", items: allItems, totalAmount: defaultTotal };
    }

    if (split.mode === "edgistify") {
      return {
        mode: "edgistify",
        items: [],
        totalAmount: 0,
        blockedReason: `Order #${order.orderNumber} contains only Rynox/Cramster items fulfilled by Edgistify and must not be booked on Store4Riders couriers.`,
      };
    }

    // Mixed order — ship ONLY ownItems with Store4Riders COD share
    let ownTotalAmount = Number(order?.edgistify?.settlement?.internalCodAmount);
    const isCod = String(order?.paymentMethod || "").trim().toLowerCase() === "cod";

    if (!isCod) {
      ownTotalAmount = round2(
        split.ownItems.reduce(
          (s: number, i: any) => s + Number(i?.unitPrice || 0) * Number(i?.quantity || 0),
          0
        )
      );
    } else if (!Number.isFinite(ownTotalAmount) || ownTotalAmount <= 0) {
      try {
        const config = getEdgistifyConfig();
        const storeGstPricingMode = await resolveStoreGstPricingMode();
        const built = buildCreateOrderPayload({
          order,
          productsById,
          brandsById,
          config,
          storeGstPricingMode,
        });
        ownTotalAmount = built ? built.settlement.internalCodAmount : defaultTotal;
      } catch {
        const ownGross = round2(
          split.ownItems.reduce(
            (s: number, i: any) => s + Number(i?.unitPrice || 0) * Number(i?.quantity || 0),
            0
          )
        );
        const shipping = Number(order?.pricing?.shipping || 0);
        const codFee = Number(order?.pricing?.codHandlingFee || 0);
        const advance = Number(order?.pricing?.codPartialPaymentAmount || 0);
        ownTotalAmount = round2(Math.max(0, ownGross + shipping + codFee - advance));
      }
    }

    return {
      mode: "mixed",
      items: split.ownItems,
      totalAmount: ownTotalAmount,
    };
  }

  /**
   * Checks whether an order contains any Edgistify-managed brand items (Rynox/Cramster).
   */
  static async hasEdgistifyItems(order: any): Promise<IEdgistifyFulfillmentMode> {
    if (!order) return "internal";
    if (order?.edgistify?.fulfillmentMode) {
      return order.edgistify.fulfillmentMode;
    }
    const items = Array.isArray(order?.items) ? order.items : [];
    if (items.length === 0) return "internal";
    const { productsById, brandsById } = await loadProductsAndBrands(items);
    return splitOrderItemsByBrand(items, productsById, brandsById).mode;
  }

  /**
   * Non-blocking fire-and-forget trigger called strictly AFTER order confirmation
   * (verified payment or confirmed COD) and strictly outside MongoDB write transactions.
   */
  static triggerAutoPushAfterConfirmation(orderId: string): void {
    if (!orderId || !isEdgistifyAutoSyncEnabled()) return;

    void this.pushOrder(orderId, { trigger: "auto" })
      .then(async (outcome) => {
        if (!outcome.ok && !outcome.skipped && outcome.retryable) {
          const { enqueueEdgistifyRetry } = await import("../queue/edgistify-webhook.queue");
          await enqueueEdgistifyRetry({ orderId, action: "create" });
        }
      })
      .catch((err: any) => {
        logger.warn("[EdgistifyService] Auto-push failed safely", {
          orderId,
          error: err?.message || String(err),
        });
      });
  }

  /**
   * Pushes eligible Rynox/Cramster items of a confirmed order to Edgistify.
   * Idempotent: atomic DB lock prevents duplicate calls during racing payment callbacks.
   */
  static async pushOrder(
    orderIdOrNumber: string,
    options?: { trigger?: "auto" | "manual" | "retry"; forceRetry?: boolean }
  ): Promise<EdgistifyPushOutcome> {
    const isManual = options?.trigger === "manual";
    if (!isEdgistifyEnabled()) {
      const msg = "Edgistify integration is disabled (EDGISTIFY_ENABLED != true)";
      if (isManual) throw new AppError(msg, 400);
      return { ok: false, skipped: true, skipReason: "DISABLED", message: msg };
    }

    const order = await resolveOrderDoc(orderIdOrNumber);
    if (!order) {
      if (isManual) throw new NotFoundError("Order");
      return { ok: false, skipped: true, skipReason: "ORDER_NOT_FOUND", message: "Order not found" };
    }

    const dbId = String(order._id);
    const allowedStatuses = ["confirmed", "processing", "packed", "shipped", "delivered"];
    if (!allowedStatuses.includes(String(order.status || "").toLowerCase())) {
      const msg = `Order #${order.orderNumber} is in "${order.status}" status and cannot be pushed to Edgistify before confirmation.`;
      if (isManual) throw new ValidationError(msg);
      return { ok: false, skipped: true, skipReason: "ORDER_NOT_CONFIRMED", message: msg };
    }

    const existingSync: IOrderEdgistifySync | undefined = order.edgistify;
    if (
      existingSync &&
      ["synced", "partially_cancelled", "cancelled", "partially_returned", "returned"].includes(
        existingSync.syncStatus
      )
    ) {
      return {
        ok: true,
        alreadySynced: true,
        mode: existingSync.fulfillmentMode,
        externalOrderId: existingSync.externalOrderId,
        message: "Order is already synced with Edgistify",
      };
    }

    const { productsById, brandsById } = await loadProductsAndBrands(order.items || []);
    const split = splitOrderItemsByBrand(order.items || [], productsById, brandsById);

    if (split.mode === "internal") {
      await OrderModel.updateOne(
        { _id: dbId },
        {
          $set: {
            "edgistify.fulfillmentMode": "internal",
            "edgistify.syncStatus": "not_applicable",
          },
        }
      ).exec();
      return {
        ok: true,
        skipped: true,
        skipReason: "NO_EDGISTIFY_ITEMS",
        mode: "internal",
        message: "Order has no Rynox/Cramster items; skipped Edgistify",
      };
    }

    // Atomic claim to prevent duplicate concurrent pushes (e.g. verifyPayment + webhook race)
    const staleBefore = new Date(Date.now() - STALE_SYNCING_LOCK_MS);
    const claimed = await OrderModel.findOneAndUpdate(
      {
        _id: dbId,
        $or: [
          { edgistify: { $exists: false } },
          { "edgistify.syncStatus": { $in: ["pending", "failed", "not_applicable"] } },
          {
            "edgistify.syncStatus": "syncing",
            "edgistify.lastAttemptAt": { $lt: staleBefore },
          },
        ],
      },
      {
        $set: {
          "edgistify.fulfillmentMode": split.mode,
          "edgistify.syncStatus": "syncing",
          "edgistify.lastAttemptAt": new Date(),
        },
        $inc: { "edgistify.attempts": 1 },
      },
      { new: true }
    )
      .lean()
      .exec();

    if (!claimed) {
      return {
        ok: true,
        skipped: true,
        alreadySynced: true,
        skipReason: "LOCKED_OR_SYNCED",
        mode: split.mode,
        message: "Edgistify sync is already in progress or completed for this order",
      };
    }

    let config;
    let built;
    try {
      config = getEdgistifyConfig();
      const storeGstPricingMode = await resolveStoreGstPricingMode();
      built = buildCreateOrderPayload({
        order,
        productsById,
        brandsById,
        config,
        storeGstPricingMode,
      });
    } catch (err: any) {
      const errorMsg = String(err?.message || "Failed to build Edgistify payload").slice(0, 500);
      await OrderModel.updateOne(
        { _id: dbId },
        {
          $set: {
            "edgistify.syncStatus": "failed",
            "edgistify.lastError": errorMsg,
            "edgistify.lastHttpStatus": err?.statusCode || 400,
            "edgistify.lastRetryable": false,
            "edgistify.lastActionAt": new Date(),
            "edgistify.events": appendEvent((claimed as any)?.edgistify?.events, {
              action: "create",
              externalOrderId: String(order.orderNumber || dbId),
              ok: false,
              status: err?.statusCode || 400,
              message: errorMsg,
              retryable: false,
              payloadSkus: split.edgItems.map((i: any) => String(i?.sku || "")).filter(Boolean),
              timestamp: new Date(),
            }),
          },
        }
      ).exec();
      if (isManual) throw err instanceof AppError ? err : new ValidationError(errorMsg);
      return { ok: false, retryable: false, status: err?.statusCode || 400, message: errorMsg, mode: split.mode };
    }

    if (!built) {
      await OrderModel.updateOne(
        { _id: dbId },
        {
          $set: {
            "edgistify.fulfillmentMode": "internal",
            "edgistify.syncStatus": "not_applicable",
            "edgistify.lastActionAt": new Date(),
          },
        }
      ).exec();
      await invalidateLogisticsPipelineCache();
      return {
        ok: true,
        skipped: true,
        skipReason: "NO_EDGISTIFY_ITEMS",
        mode: "internal",
        message: "No Edgistify items found after mapping",
      };
    }

    const res: EdgResult = await EdgistifyClient.createOrder(built.payload, { config });
    const treatedAsSuccess = res.ok || isOrderAlreadyExistsMessage(res.message);
    const now = new Date();
    const payloadSkus = built.submittedItems.map((i) => i.productSku);

    const updatedEvents = appendEvent((claimed as any)?.edgistify?.events, {
      action: "create",
      externalOrderId: built.payload.orderId,
      ok: treatedAsSuccess,
      status: res.status,
      message: res.message,
      retryable: treatedAsSuccess ? false : res.retryable,
      payloadSkus,
      timestamp: now,
    });

    if (treatedAsSuccess) {
      await OrderModel.updateOne(
        { _id: dbId },
        {
          $set: {
            "edgistify.fulfillmentMode": built.mode,
            "edgistify.syncStatus": "synced",
            "edgistify.externalOrderId": built.payload.orderId,
            "edgistify.submittedItems": built.submittedItems,
            "edgistify.settlement": built.settlement,
            "edgistify.lastError": "",
            "edgistify.lastHttpStatus": res.status,
            "edgistify.lastRetryable": false,
            "edgistify.syncedAt": now,
            "edgistify.lastActionAt": now,
            "edgistify.events": updatedEvents,
          },
          $push: {
            notes: {
              text: isOrderAlreadyExistsMessage(res.message)
                ? `Edgistify sync verified: order ${built.payload.orderId} already exists on Edgistify (${built.mode}).`
                : `Edgistify order ${built.payload.orderId} created (${built.mode}, SKUs: ${payloadSkus.join(", ")}, COD: INR ${built.settlement.codSentToEdgistify}).`,
              author: "edgistify-sync",
              timestamp: now,
            },
          },
        }
      ).exec();
      await invalidateLogisticsPipelineCache();

      return {
        ok: true,
        alreadySynced: !res.ok && isOrderAlreadyExistsMessage(res.message),
        status: res.status,
        mode: built.mode,
        externalOrderId: built.payload.orderId,
        message: res.message,
      };
    }

    await OrderModel.updateOne(
      { _id: dbId },
      {
        $set: {
          "edgistify.fulfillmentMode": built.mode,
          "edgistify.syncStatus": "failed",
          "edgistify.externalOrderId": built.payload.orderId,
          "edgistify.settlement": built.settlement,
          "edgistify.lastError": res.message,
          "edgistify.lastHttpStatus": res.status,
          "edgistify.lastRetryable": res.retryable,
          "edgistify.lastActionAt": now,
          "edgistify.events": updatedEvents,
        },
        $push: {
          notes: {
            text: `Edgistify sync failed (${res.status}${res.retryable ? ", retryable" : ""}): ${res.message}`,
            author: "edgistify-sync",
            timestamp: now,
          },
        },
      }
    ).exec();
    await invalidateLogisticsPipelineCache();

    if (isManual) {
      throw new AppError(`Edgistify order creation failed: ${res.message}`, res.status >= 400 ? res.status : 502);
    }

    return {
      ok: false,
      retryable: res.retryable,
      status: res.status,
      mode: built.mode,
      externalOrderId: built.payload.orderId,
      message: res.message,
    };
  }

  /**
   * Cancels Edgistify-managed items using the immutable `submittedItems` snapshot.
   * Only mutates DB counts if Edgistify returns `success: true`.
   */
  static async cancelOrder(
    orderIdOrNumber: string,
    lines: RequestedLineAction[] | undefined,
    reason: string,
    options?: { throwOnReject?: boolean }
  ): Promise<{ ok: boolean; skipped?: boolean; message: string; status?: number; syncStatus?: string }> {
    const order = await resolveOrderDoc(orderIdOrNumber);
    if (!order) {
      if (options?.throwOnReject) throw new NotFoundError("Order");
      return { ok: false, skipped: true, message: "Order not found" };
    }

    const sync: IOrderEdgistifySync | undefined = order.edgistify;
    if (!sync || !sync.submittedItems || sync.submittedItems.length === 0) {
      return { ok: true, skipped: true, message: "Order is not synced with Edgistify" };
    }

    if (sync.syncStatus === "cancelled") {
      return { ok: true, skipped: true, message: "Edgistify order is already cancelled", syncStatus: "cancelled" };
    }

    const externalOrderId = sync.externalOrderId || order.orderNumber;
    const { payload, deltas } = buildCancelOrderPayload(
      externalOrderId,
      sync.submittedItems,
      lines,
      reason
    );

    const res = await EdgistifyClient.cancelOrder(payload);
    const now = new Date();
    const dbId = String(order._id);
    const payloadSkus = deltas.map((d) => d.productSku);

    if (!res.ok) {
      await OrderModel.updateOne(
        { _id: dbId },
        {
          $set: {
            "edgistify.lastError": res.message,
            "edgistify.lastHttpStatus": res.status,
            "edgistify.lastRetryable": res.retryable,
            "edgistify.lastActionAt": now,
            "edgistify.events": appendEvent(sync.events, {
              action: "cancel",
              externalOrderId,
              ok: false,
              status: res.status,
              message: res.message,
              retryable: res.retryable,
              payloadSkus,
              timestamp: now,
            }),
          },
          $push: {
            notes: {
              text: `Edgistify cancellation REJECTED (${res.status}): ${res.message}. Order NOT cancelled/refunded automatically.`,
              author: "edgistify-sync",
              timestamp: now,
            },
          },
        }
      ).exec();

      if (options?.throwOnReject) {
        throw new AppError(`Edgistify rejected cancellation: ${res.message}`, 400);
      }
      return { ok: false, status: res.status, message: res.message };
    }

    const deltaMap = new Map(deltas.map((d) => [d.productSku, d.quantity]));
    const nextSubmitted: IEdgistifySubmittedItem[] = sync.submittedItems.map((item) => ({
      ...item,
      cancelledQty: item.cancelledQty + (deltaMap.get(item.productSku) || 0),
    }));
    const nextStatus = computePostActionSyncStatus(nextSubmitted);

    await OrderModel.updateOne(
      { _id: dbId },
      {
        $set: {
          "edgistify.submittedItems": nextSubmitted,
          "edgistify.syncStatus": nextStatus,
          "edgistify.lastError": "",
          "edgistify.lastHttpStatus": res.status,
          "edgistify.lastRetryable": false,
          "edgistify.lastActionAt": now,
          "edgistify.events": appendEvent(sync.events, {
            action: "cancel",
            externalOrderId,
            ok: true,
            status: res.status,
            message: res.message,
            payloadSkus,
            timestamp: now,
          }),
        },
        $push: {
          notes: {
            text: `Edgistify cancelled SKUs: ${deltas.map((d) => `${d.productSku} x${d.quantity}`).join(", ")} (Reason: ${reason}).`,
            author: "edgistify-sync",
            timestamp: now,
          },
        },
      }
    ).exec();
    await invalidateLogisticsPipelineCache();

    return { ok: true, status: res.status, message: res.message, syncStatus: nextStatus };
  }

  /**
   * Initiates a return on Edgistify for delivered/dispatched Rynox/Cramster items.
   * Only updates DB `returnedQty` if Edgistify returns `success: true`.
   */
  static async returnOrder(
    orderIdOrNumber: string,
    lines: RequestedLineAction[] | undefined,
    reason: string,
    options?: { throwOnReject?: boolean }
  ): Promise<{ ok: boolean; skipped?: boolean; message: string; status?: number; syncStatus?: string }> {
    const order = await resolveOrderDoc(orderIdOrNumber);
    if (!order) {
      if (options?.throwOnReject) throw new NotFoundError("Order");
      return { ok: false, skipped: true, message: "Order not found" };
    }

    const sync: IOrderEdgistifySync | undefined = order.edgistify;
    if (!sync || !sync.submittedItems || sync.submittedItems.length === 0) {
      return { ok: true, skipped: true, message: "Order is not synced with Edgistify" };
    }

    const externalOrderId = sync.externalOrderId || order.orderNumber;
    const { payload, deltas } = buildReturnOrderPayload(
      externalOrderId,
      sync.submittedItems,
      lines,
      reason
    );

    const res = await EdgistifyClient.returnOrder(payload);
    const now = new Date();
    const dbId = String(order._id);
    const payloadSkus = deltas.map((d) => d.productSku);

    if (!res.ok) {
      await OrderModel.updateOne(
        { _id: dbId },
        {
          $set: {
            "edgistify.lastError": res.message,
            "edgistify.lastHttpStatus": res.status,
            "edgistify.lastRetryable": res.retryable,
            "edgistify.lastActionAt": now,
            "edgistify.events": appendEvent(sync.events, {
              action: "return",
              externalOrderId,
              ok: false,
              status: res.status,
              message: res.message,
              retryable: res.retryable,
              payloadSkus,
              timestamp: now,
            }),
          },
          $push: {
            notes: {
              text: `Edgistify return REJECTED (${res.status}): ${res.message}.`,
              author: "edgistify-sync",
              timestamp: now,
            },
          },
        }
      ).exec();

      if (options?.throwOnReject) {
        throw new AppError(`Edgistify rejected return: ${res.message}`, 400);
      }
      return { ok: false, status: res.status, message: res.message };
    }

    const deltaMap = new Map(deltas.map((d) => [d.productSku, d.quantity]));
    const nextSubmitted: IEdgistifySubmittedItem[] = sync.submittedItems.map((item) => ({
      ...item,
      returnedQty: item.returnedQty + (deltaMap.get(item.productSku) || 0),
    }));
    const nextStatus = computePostActionSyncStatus(nextSubmitted);

    await OrderModel.updateOne(
      { _id: dbId },
      {
        $set: {
          "edgistify.submittedItems": nextSubmitted,
          "edgistify.syncStatus": nextStatus,
          "edgistify.lastError": "",
          "edgistify.lastHttpStatus": res.status,
          "edgistify.lastRetryable": false,
          "edgistify.lastActionAt": now,
          "edgistify.events": appendEvent(sync.events, {
            action: "return",
            externalOrderId,
            ok: true,
            status: res.status,
            message: res.message,
            payloadSkus,
            timestamp: now,
          }),
        },
        $push: {
          notes: {
            text: `Edgistify return created for SKUs: ${deltas.map((d) => `${d.productSku} x${d.quantity}`).join(", ")} (Reason: ${reason}). Note: Edgistify restores stock only after QC & putback.`,
            author: "edgistify-sync",
            timestamp: now,
          },
        },
      }
    ).exec();
    await invalidateLogisticsPipelineCache();

    return { ok: true, status: res.status, message: res.message, syncStatus: nextStatus };
  }

  /**
   * Creates a unique replacement order on Edgistify (e.g. `${orderId}-EX1`) for an approved exchange.
   */
  static async createReplacementOrder(
    orderIdOrNumber: string,
    replacementItems: Array<{ productId: string; variantId?: string; sku?: string; quantity: number; unitPrice?: number; name?: string }>,
    options?: { throwOnReject?: boolean }
  ): Promise<{ ok: boolean; externalOrderId?: string; message: string; status?: number }> {
    const order = await resolveOrderDoc(orderIdOrNumber);
    if (!order) {
      throw new NotFoundError("Order");
    }

    const dbId = String(order._id);
    const sync: IOrderEdgistifySync | undefined = order.edgistify;
    const baseExternalId = sync?.externalOrderId || order.orderNumber;
    const nextIdx = (sync?.replacementOrders?.length || 0) + 1;
    const replacementOrderId = `${baseExternalId}-EX${nextIdx}`;

    const config = getEdgistifyConfig();
    const storeGstPricingMode = await resolveStoreGstPricingMode();
    const { productsById, brandsById } = await loadProductsAndBrands(replacementItems);

    const built = buildCreateOrderPayload({
      order,
      productsById,
      brandsById,
      config,
      storeGstPricingMode,
      externalOrderIdOverride: replacementOrderId,
      onlyItems: replacementItems,
      isReplacementOrder: true,
    });

    if (!built) {
      return { ok: true, message: "No Edgistify items in replacement request" };
    }

    const res = await EdgistifyClient.createOrder(built.payload, { config });
    const treatedAsSuccess = res.ok || isOrderAlreadyExistsMessage(res.message);
    const now = new Date();
    const primaryItem = built.submittedItems[0];

    await OrderModel.updateOne(
      { _id: dbId },
      {
        $set: {
          "edgistify.lastActionAt": now,
          "edgistify.events": appendEvent(sync?.events, {
            action: "replacement",
            externalOrderId: replacementOrderId,
            ok: treatedAsSuccess,
            status: res.status,
            message: res.message,
            retryable: treatedAsSuccess ? false : res.retryable,
            payloadSkus: built.submittedItems.map((i) => i.productSku),
            timestamp: now,
          }),
        },
        $push: {
          "edgistify.replacementOrders": {
            orderId: replacementOrderId,
            sku: primaryItem?.productSku || "",
            quantity: built.submittedItems.reduce((s, i) => s + i.quantity, 0),
            createdAt: now,
            ok: treatedAsSuccess,
            message: res.message,
          },
          notes: {
            text: treatedAsSuccess
              ? `Edgistify replacement order ${replacementOrderId} created.`
              : `Edgistify replacement order ${replacementOrderId} FAILED: ${res.message}`,
            author: "edgistify-sync",
            timestamp: now,
          },
        },
      }
    ).exec();
    await invalidateLogisticsPipelineCache();

    if (!treatedAsSuccess && options?.throwOnReject) {
      throw new AppError(`Edgistify replacement creation failed: ${res.message}`, 400);
    }

    return {
      ok: treatedAsSuccess,
      externalOrderId: replacementOrderId,
      message: res.message,
      status: res.status,
    };
  }

  /**
   * Generates a reconciliation-ready Excel (.xlsx) settlement report for Edgistify orders.
   */
  static async exportSettlementXlsx(query: {
    fromDate?: string;
    toDate?: string;
  }): Promise<{ buffer: Buffer; filename: string }> {
    const filter: Record<string, any> = {
      "edgistify.fulfillmentMode": { $in: ["edgistify", "mixed"] },
    };

    if (query.fromDate || query.toDate) {
      const createdAt: Record<string, Date> = {};
      if (query.fromDate) {
        const bounds = getIstDayBounds(query.fromDate);
        if (bounds) createdAt.$gte = bounds.start;
      }
      if (query.toDate) {
        const bounds = getIstDayBounds(query.toDate);
        if (bounds) createdAt.$lte = bounds.end;
      }
      if (Object.keys(createdAt).length > 0) filter.createdAt = createdAt;
    }

    const orders = await OrderModel.find(filter)
      .sort({ createdAt: 1 })
      .select("orderNumber createdAt status paymentMethod pricing edgistify")
      .lean()
      .exec();

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Edgistify Settlement");

    sheet.columns = [
      { header: "Order ID", key: "orderId", width: 20 },
      { header: "Order Date (IST)", key: "orderDate", width: 16 },
      { header: "Mode", key: "mode", width: 12 },
      { header: "Edgistify Status", key: "syncStatus", width: 20 },
      { header: "Courier Status", key: "externalStatus", width: 20 },
      { header: "AWB", key: "awb", width: 20 },
      { header: "Courier", key: "courierName", width: 16 },
      { header: "Last Status Time (IST)", key: "externalStatusAt", width: 24 },
      { header: "Payment Method", key: "paymentMethod", width: 15 },
      { header: "SKUs (Ordered / Cancelled / Returned)", key: "skus", width: 42 },
      { header: "Edgistify Gross (INR)", key: "edgGross", width: 18 },
      { header: "Coupon Share (INR)", key: "couponShare", width: 18 },
      { header: "Shipping + Fee (INR)", key: "charges", width: 18 },
      { header: "Edgistify Net Value (INR)", key: "edgNet", width: 20 },
      { header: "Online w/ Store4Riders (INR)", key: "onlineHeld", width: 24 },
      { header: "COD Collected by Edgistify (INR)", key: "edgCod", width: 26 },
      { header: "Store4Riders Own COD (INR)", key: "ownCod", width: 22 },
      { header: "Attempts", key: "attempts", width: 10 },
      { header: "Last Error", key: "lastError", width: 32 },
    ];

    for (const order of orders as any[]) {
      const edg: IOrderEdgistifySync = order.edgistify || {};
      const s = edg.settlement;
      const items = Array.isArray(edg.submittedItems) ? edg.submittedItems : [];
      const skuSummary = items
        .map((i) => `${i.productSku} (${i.quantity}/${i.cancelledQty}/${i.returnedQty})`)
        .join("; ");

      sheet.addRow({
        orderId: edg.externalOrderId || order.orderNumber,
        orderDate: order.createdAt ? formatDateIST(order.createdAt) : "",
        mode: edg.fulfillmentMode || "",
        syncStatus: edg.syncStatus || "",
        externalStatus: edg.externalStatus || "",
        awb: edg.awb || "",
        courierName: edg.courierName || "",
        externalStatusAt: edg.externalStatusAt ? formatDateTimeIST(edg.externalStatusAt) : "",
        paymentMethod: String(order.paymentMethod || "").toUpperCase(),
        skus: skuSummary,
        edgGross: s?.edgGrossSubtotal ?? 0,
        couponShare: s?.edgCouponShare ?? 0,
        charges: round2((s?.edgShippingAmount ?? 0) + (s?.edgOtherCharges ?? 0)),
        edgNet: s?.edgPayableTotal ?? 0,
        onlineHeld: s?.onlineAllocatedToEdgistify ?? 0,
        edgCod: s?.codSentToEdgistify ?? 0,
        ownCod: s?.internalCodAmount ?? 0,
        attempts: edg.attempts ?? 0,
        lastError: edg.lastError || "",
      });
    }

    sheet.getRow(1).font = { bold: true };
    const arrayBuffer = await workbook.xlsx.writeBuffer();
    const today = formatDateIST(new Date());
    return {
      buffer: Buffer.from(arrayBuffer),
      filename: `edgistify-settlement-${today}.xlsx`,
    };
  }

  /**
   * Verifies the shared secret header for inbound Edgistify -> Store4Riders webhooks.
   * Fails closed if EDGISTIFY_WEBHOOK_SECRET is not configured.
   */
  static verifyInboundWebhookAuth(headers: {
    apiKey?: string | null;
    authorization?: string | null;
  }): void {
    const expected = String(
      process.env.EDGISTIFY_WEBHOOK_SECRET ?? ENV.EDGISTIFY_WEBHOOK_SECRET ?? ""
    ).trim();
    if (!expected) {
      throw new AppError("Edgistify inbound webhook secret is not configured", 503);
    }

    const headerKey = String(headers.apiKey || "").trim();
    const authHeader = String(headers.authorization || "").trim();
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const provided = headerKey || (bearerMatch ? bearerMatch[1].trim() : "");

    if (!provided) {
      throw new UnauthorizedError("Missing webhook API key");
    }

    const expectedDigest = crypto.createHash("sha256").update(expected, "utf8").digest();
    const providedDigest = crypto.createHash("sha256").update(provided, "utf8").digest();
    if (!crypto.timingSafeEqual(expectedDigest, providedDigest)) {
      throw new UnauthorizedError("Invalid webhook API key");
    }
  }

  /**
   * Processes inbound Order Status & AWB updates pushed by Edgistify.
   * Updates `edgistify.*` tracking metadata on both pure and mixed orders.
   * Main `order.status` is only auto-transitioned for pure `edgistify` orders so mixed
   * orders never close before Store4Riders' own parcel is delivered/cancelled.
   */
  static async handleInboundOrderStatusUpdate(input: {
    orderId: string;
    status: string;
    timestamp: string | number;
    awb?: string;
    courierName?: string;
    trackingUrl?: string;
    remarks?: string;
  }): Promise<{
    ok: boolean;
    duplicate?: boolean;
    staleIgnored?: boolean;
    isReplacement?: boolean;
    orderNumber: string;
    fulfillmentMode: string;
    externalStatus: string;
    externalStatusAtIst: string;
    orderStatus: string;
    syncStatus: string;
    awb?: string;
  }> {
    const cleanOrderId = String(input.orderId || "").trim();
    const rawStatus = String(input.status || "").trim();
    const normalizedStatus = rawStatus.toUpperCase().replace(/[\s-]+/g, "_");
    const parsedTime = parseTimestampAssumingIST(input.timestamp);
    if (!parsedTime) {
      throw new ValidationError("Invalid timestamp format");
    }
    const eventTimeIst = formatDateTimeIST(parsedTime);

    const cleanAwb = input.awb ? String(input.awb).trim() : undefined;
    const cleanCourier = input.courierName ? String(input.courierName).trim() : undefined;
    const cleanTrackingUrl = input.trackingUrl ? String(input.trackingUrl).trim() : undefined;
    const cleanRemarks = input.remarks ? String(input.remarks).trim() : undefined;

    const order = await OrderModel.findOne({
      $or: [
        { "edgistify.externalOrderId": cleanOrderId },
        { orderNumber: cleanOrderId },
        { "edgistify.replacementOrders.orderId": cleanOrderId },
      ],
    })
      .select("orderNumber status deliveredAt cancelledAt cancelledBy edgistify notes")
      .lean()
      .exec();

    if (!order) {
      throw new NotFoundError(`Order ${cleanOrderId}`);
    }

    const edg: IOrderEdgistifySync | undefined = (order as any).edgistify;
    if (!edg || (edg.fulfillmentMode !== "edgistify" && edg.fulfillmentMode !== "mixed")) {
      throw new ValidationError("Order is not fulfilled by Edgistify");
    }

    const now = new Date();

    // Replacement order (-EX1, -EX2...) update: keep main parent order status untouched
    const replacementOrders = Array.isArray(edg.replacementOrders) ? edg.replacementOrders : [];
    const replacementIndex =
      edg.externalOrderId !== cleanOrderId && (order as any).orderNumber !== cleanOrderId
        ? replacementOrders.findIndex((r) => String(r?.orderId || "").trim() === cleanOrderId)
        : -1;

    if (replacementIndex >= 0) {
      const targetRep = replacementOrders[replacementIndex];
      const repPrevTs = targetRep.externalStatusAt
        ? new Date(targetRep.externalStatusAt).getTime()
        : NaN;
      const isRepDup =
        String(targetRep.externalStatus || "").toUpperCase() === normalizedStatus &&
        String(targetRep.awb || "") === String(cleanAwb ?? targetRep.awb ?? "") &&
        !Number.isNaN(repPrevTs) &&
        repPrevTs === parsedTime.getTime();
      if (isRepDup) {
        return {
          ok: true,
          duplicate: true,
          isReplacement: true,
          orderNumber: (order as any).orderNumber,
          fulfillmentMode: edg.fulfillmentMode,
          externalStatus: normalizedStatus,
          externalStatusAtIst: eventTimeIst,
          orderStatus: (order as any).status,
          syncStatus: edg.syncStatus,
          ...(targetRep.awb ? { awb: targetRep.awb } : {}),
        };
      }

      const isRepStale = !Number.isNaN(repPrevTs) && parsedTime.getTime() < repPrevTs;
      const repSet: Record<string, any> = {
        "edgistify.lastActionAt": now,
      };
      if (!isRepStale) {
        repSet[`edgistify.replacementOrders.${replacementIndex}.externalStatus`] = normalizedStatus;
        repSet[`edgistify.replacementOrders.${replacementIndex}.externalStatusAt`] = parsedTime;
      }
      if (cleanAwb && (!isRepStale || !targetRep.awb)) {
        repSet[`edgistify.replacementOrders.${replacementIndex}.awb`] = cleanAwb;
      }
      if (cleanCourier && (!isRepStale || !targetRep.courierName)) {
        repSet[`edgistify.replacementOrders.${replacementIndex}.courierName`] = cleanCourier;
      }
      if (cleanTrackingUrl && (!isRepStale || !targetRep.trackingUrl)) {
        repSet[`edgistify.replacementOrders.${replacementIndex}.trackingUrl`] = cleanTrackingUrl;
      }

      const repParts = [`Edgistify replacement (${cleanOrderId}) status: ${normalizedStatus}`];
      if (cleanAwb) repParts.push(`AWB: ${cleanAwb}`);
      if (cleanCourier) repParts.push(`Courier: ${cleanCourier}`);
      repParts.push(`Time: ${eventTimeIst}`);
      if (cleanRemarks) repParts.push(cleanRemarks);
      const repNote = repParts.join(" | ").slice(0, 500);

      await OrderModel.updateOne(
        { _id: (order as any)._id },
        {
          $set: repSet,
          $push: {
            "edgistify.events": {
              $each: [
                {
                  action: "status_update",
                  externalOrderId: cleanOrderId,
                  ok: true,
                  status: 200,
                  message: repNote,
                  payloadSkus: targetRep.sku ? [targetRep.sku] : [],
                  timestamp: parsedTime,
                },
              ],
              $slice: -MAX_EVENT_LOG_ENTRIES,
            },
            notes: {
              text: repNote,
              author: "edgistify-webhook",
              timestamp: now,
            },
          },
        }
      ).exec();
      await invalidateLogisticsPipelineCache();

      return {
        ok: true,
        ...(isRepStale ? { staleIgnored: true } : {}),
        isReplacement: true,
        orderNumber: (order as any).orderNumber,
        fulfillmentMode: edg.fulfillmentMode,
        externalStatus: isRepStale
          ? String(targetRep.externalStatus || normalizedStatus)
          : normalizedStatus,
        externalStatusAtIst: eventTimeIst,
        orderStatus: (order as any).status,
        syncStatus: edg.syncStatus,
        ...(cleanAwb || targetRep.awb ? { awb: cleanAwb || targetRep.awb } : {}),
      };
    }

    const prevTs = edg.externalStatusAt ? new Date(edg.externalStatusAt).getTime() : NaN;
    const isDuplicate =
      String(edg.externalStatus || "").toUpperCase() === normalizedStatus &&
      String(edg.awb || "") === String(cleanAwb ?? edg.awb ?? "") &&
      !Number.isNaN(prevTs) &&
      prevTs === parsedTime.getTime();

    if (isDuplicate) {
      return {
        ok: true,
        duplicate: true,
        orderNumber: (order as any).orderNumber,
        fulfillmentMode: edg.fulfillmentMode,
        externalStatus: normalizedStatus,
        externalStatusAtIst: eventTimeIst,
        orderStatus: (order as any).status,
        syncStatus: edg.syncStatus,
        ...(edg.awb ? { awb: edg.awb } : {}),
      };
    }

    const isStaleEvent = !Number.isNaN(prevTs) && parsedTime.getTime() < prevTs;
    const currentOrderStatus = String((order as any).status || "");
    const terminalStatuses = new Set(["cancelled", "returned", "refunded"]);
    const isPureEdgistify = edg.fulfillmentMode === "edgistify";

    let nextSyncStatus = edg.syncStatus;
    let nextOrderStatus = currentOrderStatus;
    const setFields: Record<string, any> = {
      "edgistify.lastActionAt": now,
    };

    if (!isStaleEvent) {
      setFields["edgistify.externalStatus"] = normalizedStatus;
      setFields["edgistify.externalStatusAt"] = parsedTime;
    }
    if (cleanAwb && (!isStaleEvent || !edg.awb)) {
      setFields["edgistify.awb"] = cleanAwb;
    }
    if (cleanCourier && (!isStaleEvent || !edg.courierName)) {
      setFields["edgistify.courierName"] = cleanCourier;
    }
    if (cleanTrackingUrl && (!isStaleEvent || !edg.trackingUrl)) {
      setFields["edgistify.trackingUrl"] = cleanTrackingUrl;
    }

    if (!isStaleEvent) {
      const packedStages = new Set([
        "PACKED",
        "PICKLIST_PRINTED",
        "INVOICE_PRINTED",
        "LABEL_PRINTED",
        "LABEL_INVOICE_PRINTED",
        "READY_TO_DISPATCH",
      ]);
      const shippedStages = new Set([
        "SHIPPED",
        "DISPATCHED",
        "PARCEL_PICKED_UP",
        "HANDOVER_GENERATED",
        "IN_TRANSIT",
        "OUT_FOR_DELIVERY",
      ]);

      if (normalizedStatus === "CANCELLED" || normalizedStatus === "CANCELED") {
        nextSyncStatus = "cancelled";
        if (isPureEdgistify && currentOrderStatus !== "refunded") {
          nextOrderStatus = "cancelled";
          if (!(order as any).cancelledAt) setFields.cancelledAt = parsedTime;
          if (!(order as any).cancelledBy) setFields.cancelledBy = "edgistify-webhook";
        }
      } else if (normalizedStatus === "RETURNED") {
        nextSyncStatus = "returned";
        if (isPureEdgistify && currentOrderStatus !== "refunded") {
          nextOrderStatus = "returned";
        }
      } else if (normalizedStatus === "PARTIALLY_RETURNED") {
        nextSyncStatus = "partially_returned";
      } else if (normalizedStatus === "PARTIALLY_CANCELLED") {
        nextSyncStatus = "partially_cancelled";
      } else if (normalizedStatus === "DELIVERED") {
        if (isPureEdgistify && !terminalStatuses.has(currentOrderStatus)) {
          nextOrderStatus = "delivered";
          if (!(order as any).deliveredAt) {
            setFields.deliveredAt = parsedTime;
          }
        }
      } else if (shippedStages.has(normalizedStatus)) {
        if (
          isPureEdgistify &&
          !terminalStatuses.has(currentOrderStatus) &&
          currentOrderStatus !== "delivered"
        ) {
          nextOrderStatus = "shipped";
        }
      } else if (packedStages.has(normalizedStatus)) {
        if (
          isPureEdgistify &&
          (currentOrderStatus === "confirmed" || currentOrderStatus === "processing")
        ) {
          nextOrderStatus = "packed";
        }
      }

      setFields["edgistify.syncStatus"] = nextSyncStatus;
      if (nextOrderStatus !== currentOrderStatus) {
        setFields.status = nextOrderStatus;
      }
    }

    const detailParts = [
      `Edgistify status: ${normalizedStatus}${isStaleEvent ? " (out-of-order audit log)" : ""}`,
    ];
    if (cleanAwb) detailParts.push(`AWB: ${cleanAwb}`);
    if (cleanCourier) detailParts.push(`Courier: ${cleanCourier}`);
    detailParts.push(`Time: ${eventTimeIst}`);
    if (cleanRemarks) detailParts.push(cleanRemarks);
    const noteText = detailParts.join(" | ").slice(0, 500);

    await OrderModel.updateOne(
      { _id: (order as any)._id },
      {
        $set: setFields,
        $push: {
          "edgistify.events": {
            $each: [
              {
                action: "status_update",
                externalOrderId: edg.externalOrderId || (order as any).orderNumber,
                ok: true,
                status: 200,
                message: noteText,
                payloadSkus: Array.isArray(edg.submittedItems)
                  ? edg.submittedItems.map((i) => i.productSku)
                  : [],
                timestamp: parsedTime,
              },
            ],
            $slice: -MAX_EVENT_LOG_ENTRIES,
          },
          notes: {
            text: noteText,
            author: "edgistify-webhook",
            timestamp: now,
          },
        },
      }
    ).exec();

    await invalidateLogisticsPipelineCache();

    logger.info("[EdgistifyService] Inbound order status updated", {
      orderNumber: (order as any).orderNumber,
      externalStatus: normalizedStatus,
      externalStatusAtIst: eventTimeIst,
      staleIgnored: isStaleEvent,
      nextOrderStatus,
      hasAwb: Boolean(cleanAwb),
    });

    return {
      ok: true,
      ...(isStaleEvent ? { staleIgnored: true } : {}),
      orderNumber: (order as any).orderNumber,
      fulfillmentMode: edg.fulfillmentMode,
      externalStatus: isStaleEvent
        ? String(edg.externalStatus || normalizedStatus)
        : normalizedStatus,
      externalStatusAtIst: eventTimeIst,
      orderStatus: nextOrderStatus,
      syncStatus: nextSyncStatus,
      ...(cleanAwb || edg.awb ? { awb: cleanAwb || edg.awb } : {}),
    };
  }

  /**
   * Processes inbound SKU/Qty/Rate inventory updates pushed by Edgistify.
   * Strictly scoped to Rynox/Cramster products only; updates `basePrice`/variant `price`
   * only when `EDGISTIFY_SYNC_PRICE=true` and `rate > 0` so wholesale cost rates never
   * accidentally overwrite live storefront selling prices.
   */
  static async handleInboundInventoryUpdate(
    items: Array<{ sku: string; qty: number; rate?: number }>
  ): Promise<{
    processed: number;
    updated: number;
    notFound: number;
    rejected: number;
    priceSyncEnabled: boolean;
    results: Array<{
      sku: string;
      status: "updated" | "not_found" | "rejected";
      target?: "variant" | "product";
      qty?: number;
      rateApplied?: number;
      message?: string;
    }>;
  }> {
    const syncPriceEnabled =
      String(process.env.EDGISTIFY_SYNC_PRICE ?? ENV.EDGISTIFY_SYNC_PRICE ?? "")
        .trim()
        .toLowerCase() === "true";
    const configuredTerms = getConfiguredEdgistifyBrandTerms();

    const results: Array<{
      sku: string;
      status: "updated" | "not_found" | "rejected";
      target?: "variant" | "product";
      qty?: number;
      rateApplied?: number;
      message?: string;
    }> = [];

    const affectedProductIds = new Set<string>();
    const brandCache = new Map<string, { name?: string; slug?: string } | null>();
    let updated = 0;
    let notFound = 0;
    let rejected = 0;

    for (const item of items) {
      const sku = String(item.sku || "").trim();
      const qty = Math.max(0, Math.floor(Number(item.qty)));
      const rate =
        typeof item.rate === "number" && Number.isFinite(item.rate) && item.rate > 0
          ? round2(item.rate)
          : undefined;

      // Exact match first across variant edgistifySku / variant sku / parent edgistifySku / parent sku
      const product = (await ProductModel.findOne({
        $or: [
          { "variants.edgistifySku": sku },
          { "variants.sku": sku },
          { edgistifySku: sku },
          { sku },
        ],
      })
        .select("_id sku edgistifySku brand brandId basePrice qty stockStatus allowBackorders variants")
        .lean()
        .exec()) as any;

      if (!product) {
        notFound++;
        results.push({ sku, status: "not_found", message: "SKU not found in catalog" });
        continue;
      }

      let brandDocSlug: string | undefined;
      let brandDocName: string | undefined;
      if (product.brandId && mongoose.Types.ObjectId.isValid(String(product.brandId))) {
        const bKey = String(product.brandId);
        let bDoc = brandCache.get(bKey);
        if (bDoc === undefined) {
          const fetched = ((await BrandModel.findById(bKey)
            .select("name slug")
            .lean()
            .exec()) as any) || null;
          bDoc = fetched;
          brandCache.set(bKey, fetched);
        }
        brandDocSlug = bDoc?.slug;
        brandDocName = bDoc?.name;
      }

      if (!isEdgistifyBrand([product.brand, brandDocName, brandDocSlug], configuredTerms)) {
        rejected++;
        results.push({
          sku,
          status: "rejected",
          message: "SKU does not belong to an Edgistify-managed brand",
        });
        continue;
      }

      const variants = Array.isArray(product.variants) ? product.variants : [];
      const variantIndex = variants.findIndex(
        (v: any) =>
          String(v?.edgistifySku || "").trim() === sku || String(v?.sku || "").trim() === sku
      );

      if (variantIndex >= 0) {
        const targetVariant = variants[variantIndex];
        const setPayload: Record<string, any> = {
          [`variants.${variantIndex}.stock`]: qty,
        };
        let rateApplied: number | undefined;
        if (syncPriceEnabled && rate !== undefined) {
          setPayload[`variants.${variantIndex}.price`] = rate;
          rateApplied = rate;
        }

        const nextVariants = variants.map((v: any, idx: number) =>
          idx === variantIndex
            ? {
                ...v,
                stock: qty,
                ...(rateApplied !== undefined ? { price: rateApplied } : {}),
              }
            : v
        );
        const totalStock = nextVariants.reduce((sum: number, v: any) => sum + (Number(v?.stock) || 0), 0);
        const hasInStock = nextVariants.some((v: any) => (Number(v?.stock) || 0) > 0);
        setPayload.qty = totalStock;
        setPayload.stockStatus = hasInStock || product.allowBackorders ? 1 : 0;

        if (rateApplied !== undefined) {
          const validPrices = nextVariants
            .map((v: any) => Number(v?.price) || 0)
            .filter((p: number) => p > 0);
          if (validPrices.length > 0) {
            setPayload.basePrice = Math.min(...validPrices);
          }
        }

        await ProductModel.updateOne({ _id: product._id }, { $set: setPayload }).exec();
        affectedProductIds.add(String(product._id));
        updated++;
        results.push({
          sku: targetVariant.sku || sku,
          status: "updated",
          target: "variant",
          qty,
          ...(rateApplied !== undefined ? { rateApplied } : {}),
        });
      } else {
        const setPayload: Record<string, any> = {
          qty,
          stockStatus: qty > 0 || product.allowBackorders ? 1 : 0,
        };
        let rateApplied: number | undefined;
        if (syncPriceEnabled && rate !== undefined) {
          setPayload.basePrice = rate;
          rateApplied = rate;
        }

        await ProductModel.updateOne({ _id: product._id }, { $set: setPayload }).exec();
        affectedProductIds.add(String(product._id));
        updated++;
        results.push({
          sku: product.sku || sku,
          status: "updated",
          target: "product",
          qty,
          ...(rateApplied !== undefined ? { rateApplied } : {}),
        });
      }
    }

    if (affectedProductIds.size > 0) {
      try {
        const redisCache = await import("../cache/redis");
        await redisCache.clearProductCaches();
      } catch {
        // Non-blocking cache invalidation
      }
      try {
        const { indexProduct } = await import("../search/meilisearch");
        const updatedDocs = await ProductModel.find({
          _id: { $in: Array.from(affectedProductIds) },
        })
          .select(
            "name slug sku description categoryId basePrice specialPrice specialPriceFromDate specialPriceToDate categorySlugs categoryIds hiddenCategorySlugs brand status visibility stockStatus qty salesCount createdAt variants tags metaKeywords images attributes"
          )
          .lean()
          .exec();
        await Promise.all(updatedDocs.map((doc: any) => indexProduct(doc)));
      } catch {
        // Non-blocking search reindex
      }
    }

    logger.info("[EdgistifyService] Inbound inventory batch processed", {
      processed: items.length,
      updated,
      notFound,
      rejected,
      priceSyncEnabled: syncPriceEnabled,
    });

    return {
      processed: items.length,
      updated,
      notFound,
      rejected,
      priceSyncEnabled: syncPriceEnabled,
      results,
    };
  }
}
