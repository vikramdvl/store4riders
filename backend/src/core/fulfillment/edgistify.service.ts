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
import ExcelJS from "exceljs";
import mongoose from "mongoose";
import type {
  IEdgistifyEventLog,
  IEdgistifyFulfillmentMode,
  IEdgistifySubmittedItem,
  IOrderEdgistifySync,
} from "@store4riders/shared-types";
import { AppError, NotFoundError, ValidationError } from "../errors/AppError";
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
        const d = new Date(query.fromDate);
        if (!Number.isNaN(d.getTime())) createdAt.$gte = d;
      }
      if (query.toDate) {
        const d = new Date(query.toDate);
        if (!Number.isNaN(d.getTime())) {
          d.setHours(23, 59, 59, 999);
          createdAt.$lte = d;
        }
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
      { header: "Order Date", key: "orderDate", width: 14 },
      { header: "Mode", key: "mode", width: 12 },
      { header: "Edgistify Status", key: "syncStatus", width: 20 },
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
        orderDate: order.createdAt ? new Date(order.createdAt).toISOString().slice(0, 10) : "",
        mode: edg.fulfillmentMode || "",
        syncStatus: edg.syncStatus || "",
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
    const today = new Date().toISOString().slice(0, 10);
    return {
      buffer: Buffer.from(arrayBuffer),
      filename: `edgistify-settlement-${today}.xlsx`,
    };
  }
}
