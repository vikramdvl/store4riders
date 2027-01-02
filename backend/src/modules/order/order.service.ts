import crypto from "crypto";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { OrderRepository } from "./order.repository";
import { ProductRepository } from "../product/product.repository";
import { CartService } from "../cart/cart.service";
import { UserRepository } from "../user/user.repository";
import { CouponService } from "../coupon/coupon.service";
import { SettingRepository } from "../settings/setting.repository";
import { PaymentRepository } from "../payment/payment.repository";
import { PaymentGatewayFactory } from "../../core/payments/PaymentGatewayFactory";
import { IOrder, IPayment, IPaymentSummary, IExchangeDetails, IExchangeItem, IProductVariant } from "@store4riders/shared-types";
import { AppError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from "../../core/errors/AppError";
import { signGuestOrderToken, verifyGuestOrderToken, verifyOrderRetryToken } from "../../core/utils/guestOrderToken";
import { addEmailJob } from "../../core/queue/email.queue";
import { isEmailConfigured } from "../../core/email/ses";
import {
  getInlineBrandLogoBase64,
  GOOGLE_REVIEW_URL,
  renderOrderCancelledEmail,
  renderOrderConfirmedEmail,
  renderOrderDeliveredEmail,
  renderPaymentFailedEmail,
  renderProductReviewRequestEmail,
  renderServiceReviewRequestEmail,
  renderShipmentDispatchedEmail,
  renderTransactionalNoticeEmail,
  EmailSubjects,
} from "../../core/email/emailTemplates";
import {
  buildOrderItemsSummary,
  buildOrderRetryUrl,
  clearOrderNotificationIssue,
  recordOrderNotificationIssue,
  sendExchangeUpdateWhatsApp,
  sendInvoicePdfWhatsApp,
  sendOrderCancelledWhatsApp,
  sendOrderCancelledWhatsAppOnce,
  sendOrderConfirmedWhatsApp,
  sendOrderDeliveredWhatsApp,
  sendOrderDeliveredWhatsAppOnce,
  sendOrderShippedWhatsApp,
  sendOrderShippedWhatsAppOnce,
  sendPaymentFailedWhatsApp,
} from "../../core/notifications/whatsapp";
import { logger } from "../../core/utils/logger";
import { ENV } from "../../core/config/env";
import { calculateTax, calculateInclusiveTax, getTaxRateFromClass, parseExchangeNote, findExchangeRequestNote, inferExchangeProgressFromNotes, getExchangeWindowStatus, getOrderItemExchangeEligibility, resolveOrderQuantityBounds, findMatchingEmbeddedVariant, formatVariantDisplayLabel, resolveOrderItemVariantDisplay, resolveActiveSpecialPrice, formatIndianStateName, extractValidCustomerEmail } from "@store4riders/shared-utils";
import { normalizeIndianState } from "../../core/utils/invoiceGenerator";
import { getCache, setCache, setCacheIfAbsent, deleteCache } from "../../core/cache/redis";
import { withTransactionSafe } from "../../core/database/transaction";

export class OrderService {
  private static readonly activeRefundPaymentLocks = new Set<string>();

  private static async withPaymentRefundLock<T>(
    lockKey: string,
    paymentId: string | undefined,
    fn: () => Promise<T>
  ): Promise<T> {
    const resolvedKey = lockKey || paymentId || "";
    if (resolvedKey) {
      if (this.activeRefundPaymentLocks.has(resolvedKey)) {
        throw new ConflictError(
          "A refund is already in progress for this payment. Please wait a few seconds and refresh."
        );
      }
      this.activeRefundPaymentLocks.add(resolvedKey);
    }

    let dbLockToken: string | null = null;
    const acquireFn: any = (PaymentRepository as any).acquireRefundLock;
    const releaseFn: any = (PaymentRepository as any).releaseRefundLock;
    try {
      if (
        paymentId &&
        typeof acquireFn === "function" &&
        (mongoose.connection?.readyState === 1 || acquireFn?.mock)
      ) {
        const candidateToken =
          typeof crypto?.randomUUID === "function"
            ? crypto.randomUUID()
            : `reflock_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        const acquired = await acquireFn(paymentId, candidateToken, 60000);
        if (acquired === false) {
          throw new ConflictError(
            "A refund is already in progress for this payment. Please wait a few seconds and refresh."
          );
        }
        if (acquired === true) {
          dbLockToken = candidateToken;
        }
      }
      return await fn();
    } finally {
      if (dbLockToken && paymentId && typeof releaseFn === "function") {
        await releaseFn(paymentId, dbLockToken).catch(() => {});
      }
      if (resolvedKey) {
        this.activeRefundPaymentLocks.delete(resolvedKey);
      }
    }
  }

  /**
   * Builds a unified branded Order Confirmation email with order number, itemized summary,
   * full pricing breakdown, payment method, and delivery address.
   */
  private static buildOrderConfirmationEmail(
    order: any,
    user?: any,
    options?: { invoiceAttached?: boolean; logoSrcOverride?: string }
  ): { subject: string; html: string } {
    const orderNumber = String(order?.orderNumber || order?._id || order?.id || "");
    const isCod = String(order?.paymentMethod || "").toLowerCase() === "cod";
    const hasInvoice = Boolean(options?.invoiceAttached);
    const subject = isCod
      ? hasInvoice
        ? EmailSubjects.orderConfirmedCod(orderNumber)
        : EmailSubjects.orderConfirmedCodSummary(orderNumber)
      : hasInvoice
      ? EmailSubjects.orderConfirmed(orderNumber)
      : EmailSubjects.orderConfirmedOnline(orderNumber);

    const userDisplayName = user
      ? [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.name
      : undefined;
    const addr = order?.shippingAddress || {};
    const html = renderOrderConfirmedEmail({
      orderNumber,
      customerName: userDisplayName || addr.fullName || addr.name,
      items: Array.isArray(order?.items)
        ? order.items.map((item: any) => ({
            name: item?.name || "Riding Gear",
            variantName: item?.variantName || item?.attributes?.size || item?.attributes?.color,
            sku: item?.sku,
            quantity: Number(item?.quantity || 1),
            price: Number(item?.unitPrice ?? item?.price ?? 0),
          }))
        : [],
      pricing: order?.pricing
        ? {
            subtotal: order.pricing.subtotal,
            shipping: order.pricing.shipping ?? order.pricing.shippingCost,
            tax: order.pricing.tax,
            discount: order.pricing.discount,
            couponCode: order.pricing.couponCode,
            codHandlingFee: order.pricing.codHandlingFee,
            total: Number(order.pricing.total || 0),
            codPartialPaymentAmount: order.pricing.codPartialPaymentAmount,
            codAmountToCollect: order.pricing.codAmountToCollect,
          }
        : { total: 0 },
      shippingAddress: addr
        ? {
            fullName: addr.fullName || addr.name,
            addressLine1: addr.addressLine1 || addr.street,
            addressLine2: addr.addressLine2,
            city: addr.city,
            state: addr.state,
            postalCode: addr.pincode || addr.postalCode || addr.pinCode,
            phone: addr.phone,
          }
        : undefined,
      paymentMethod: order?.paymentMethod,
      invoiceAttached: hasInvoice,
      logoSrcOverride: options?.logoSrcOverride,
    });

    return { subject, html };
  }

  /**
   * Generates the official GST Tax Invoice PDF (best-effort) + embeds inline logo CID (zero white flash)
   * and dispatches the Order Confirmation email.
   */
  private static triggerEdgistifyAutoPush(orderId?: string): void {
    if (!orderId) return;
    void import("../../core/fulfillment/edgistify.service")
      .then(({ EdgistifyService }) => {
        EdgistifyService.triggerAutoPushAfterConfirmation(String(orderId));
      })
      .catch(() => {});
  }

  private static resolveColorFallbackImage(product: any, rawColor?: string): string {
    const vCol = String(rawColor || "").trim().toLowerCase();
    if (!vCol) return "";
    if (product?.colorImages && typeof product.colorImages === "object") {
      const cMap =
        product.colorImages instanceof Map
          ? Object.fromEntries(product.colorImages)
          : product.colorImages;
      const matchKey = Object.keys(cMap).find((k) => k.trim().toLowerCase() === vCol);
      if (matchKey && typeof cMap[matchKey] === "string" && cMap[matchKey].trim()) {
        return cMap[matchKey];
      }
    }
    const images = Array.isArray(product?.images) ? product.images : [];
    if (images.length === 0) return "";
    const exact = images.find((img: any) => {
      const detected = String(img?.detectedColor || "").trim().toLowerCase();
      if (detected && detected === vCol) return true;
      const alt = String(img?.altText || "").trim().toLowerCase();
      const altColorPart = alt.includes(" - ") ? alt.split(" - ").pop()?.trim() || "" : "";
      return Boolean(altColorPart && altColorPart === vCol);
    });
    if (exact?.url) return exact.url;
    const token = images.find((img: any) => {
      const alt = String(img?.altText || "").toLowerCase();
      const url = String(img?.url || "").toLowerCase();
      if (!vCol.includes("/") && (alt.includes(`${vCol}/`) || alt.includes(`/${vCol}`))) {
        return false;
      }
      return alt.split(/[-_/\s]+/).includes(vCol) || url.includes(vCol);
    });
    if (token?.url) return token.url;
    const loose = images.find((img: any) => {
      const alt = String(img?.altText || "").toLowerCase();
      const url = String(img?.url || "").toLowerCase();
      return alt.includes(vCol) || url.includes(vCol);
    });
    return loose?.url || "";
  }

  private static matchesEdgistifySubmittedItem(orderItem: any, submitted: any): boolean {
    const oiProdId = String(orderItem?.productId || "").trim().toLowerCase();
    const subProdId = String(submitted?.productId || "").trim().toLowerCase();
    const oiVarId = String(orderItem?.variantId || "").trim().toLowerCase();
    const subVarId = String(submitted?.variantId || "").trim().toLowerCase();
    const oiSku = String(orderItem?.sku || "").trim().toLowerCase();
    const subStoreSku = String(submitted?.storeSku || "").trim().toLowerCase();
    const subProdSku = String(submitted?.productSku || "").trim().toLowerCase();

    if (oiSku && (oiSku === subStoreSku || oiSku === subProdSku)) return true;
    if (oiProdId && subProdId && oiProdId === subProdId) {
      if (!subVarId || !oiVarId || oiVarId === subVarId) return true;
    }
    return false;
  }

  private static async dispatchMetaPurchaseEvent(order: any, user?: any): Promise<void> {
    try {
      const { MetaConversionService } = await import("../../core/services/MetaConversionService");
      const resolvedEmail = this.resolveOrderEmailRecipient(order, user);
      const userWithEmail = resolvedEmail && !user?.email ? { ...(user || {}), email: resolvedEmail } : user;
      await MetaConversionService.trackPurchase(order, undefined, undefined, userWithEmail);
    } catch {
      // Non-blocking telemetry
    }
  }

  private static async dispatchOrderConfirmationEmail(
    order: any,
    user?: any,
    emailTargetOverride?: string
  ): Promise<void> {
    void this.dispatchMetaPurchaseEvent(order, user).catch(() => {});
    if (!order || order.confirmedEmailSentAt) return;
    const orderDbId = String(order?._id || order?.id || "").trim();
    const orderNumber = String(order?.orderNumber || orderDbId);
    const emailTarget = emailTargetOverride || this.resolveOrderEmailRecipient(order, user);
    if (!emailTarget) {
      void recordOrderNotificationIssue(orderDbId, "confirmed_email", "skipped", "Customer email address is missing", orderNumber);
      return;
    }
    let claimed = false;
    let OrderModelRef: any = null;
    try {
      const mongoose = (await import("mongoose")).default;
      const { OrderModel } = await import("./order.model");
      OrderModelRef = OrderModel;
      const canUseDbClaim =
        Boolean(orderDbId) &&
        mongoose.Types.ObjectId.isValid(orderDbId) &&
        (mongoose.connection?.readyState === 1 || Boolean((OrderModel.findOneAndUpdate as any)?.mock));
      if (canUseDbClaim) {
        const claimedDoc = await OrderModel.findOneAndUpdate(
          {
            _id: orderDbId,
            $or: [{ confirmedEmailSentAt: { $exists: false } }, { confirmedEmailSentAt: null }],
          },
          { $set: { confirmedEmailSentAt: new Date() } },
          { new: true }
        )
          .lean()
          .exec();
        if (!claimedDoc) return;
        claimed = true;
      }
    } catch {
      // Non-blocking claim guard
    }

    const attachments: Array<{
      filename: string;
      content: string;
      contentType?: string;
      encoding?: string;
      cid?: string;
    }> = [];

    const inlineLogoBase64 = getInlineBrandLogoBase64();
    let logoSrcOverride: string | undefined = undefined;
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

    const { subject, html } = this.buildOrderConfirmationEmail(order, user, {
      invoiceAttached: false,
      logoSrcOverride,
    });

    try {
      const dispatchMode = await addEmailJob(
        emailTarget,
        subject,
        html,
        attachments.length > 0 ? attachments : undefined,
        {
          throwOnFallbackError: true,
          notificationMeta: {
            orderId: orderDbId,
            orderNumber,
            issueKey: "confirmed_email",
            sentAtField: "confirmedEmailSentAt",
            label: "Order confirmation email",
          },
        }
      );
      if (dispatchMode === "direct" && orderDbId && mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1 && OrderModelRef) {
        await OrderModelRef.updateOne(
          { _id: orderDbId },
          {
            $push: {
              notes: {
                text: `[Email Sent] Order confirmation email sent to ${emailTarget}`,
                author: "system",
                timestamp: new Date(),
              },
            },
          }
        ).catch(() => {});
      }
      if (claimed && orderDbId) {
        void clearOrderNotificationIssue(orderDbId, "confirmed_email");
        try {
          const { adminEventHub } = await import("../../core/events/adminEventHub");
          adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber });
        } catch {}
      }
    } catch (err: any) {
      if (claimed && OrderModelRef && orderDbId) {
        await OrderModelRef.updateOne(
          { _id: orderDbId },
          { $unset: { confirmedEmailSentAt: 1 } }
        ).catch(() => {});
      }
      void recordOrderNotificationIssue(
        orderDbId,
        "confirmed_email",
        "failed",
        err?.message || "Order confirmation email failed",
        orderNumber
      );
      logger.warn(`[OrderService] order_confirmed email dispatch failed: ${err?.message || "Unknown error"}`);
    }
  }

  private static getFrontendBaseUrl(): string {
    return (ENV.FRONTEND_URL || "https://store4riders.com")
      .split(",")[0]
      .trim()
      .replace(/\/+$/, "");
  }

  /**
   * Builds normalized customer identity filters (userId, phone variants, email)
   * to prevent duplicate payment-failed alerts across retry orders for the same customer.
   */
  private static buildCustomerIdentityClauses(order: any, user?: any): Record<string, any>[] {
    const clauses: Record<string, any>[] = [];
    const uid = String(order?.userId || user?._id || user?.id || "").trim();
    if (uid) {
      clauses.push({ userId: uid });
    }

    const rawPhone = String(order?.shippingAddress?.phone || user?.phone || "").trim();
    const digits = rawPhone.replace(/\D/g, "");
    const last10 = digits.length >= 10 ? digits.slice(-10) : "";
    if (last10 && last10 !== "0000000000") {
      const variants = Array.from(new Set([rawPhone, last10, `91${last10}`, `+91${last10}`].filter(Boolean)));
      clauses.push({ "shippingAddress.phone": { $in: variants } });
    }

    const email = this.resolveOrderEmailRecipient(order, user)?.toLowerCase();
    if (email) {
      clauses.push({ customerEmail: email });
      clauses.push({ guestEmail: email });
      clauses.push({ "shippingAddress.email": email });
    }
    return clauses;
  }

  private static getCustomerDedupKey(order: any, user?: any): string {
    const uid = String(order?.userId || user?._id || user?.id || "").trim();
    if (uid) return `user:${uid}`;
    const rawPhone = String(order?.shippingAddress?.phone || user?.phone || "").trim();
    const digits = rawPhone.replace(/\D/g, "");
    const last10 = digits.length >= 10 ? digits.slice(-10) : "";
    if (last10 && last10 !== "0000000000") return `phone:${last10}`;
    const email = this.resolveOrderEmailRecipient(order, user)?.toLowerCase();
    if (email) return `email:${email}`;
    return `order:${String(order?.orderNumber || order?._id || order?.id || "")}`;
  }

  private static async hasRecentPaymentFailedAlert(
    OrderModel: any,
    order: any,
    user: any,
    field: "paymentFailedWaSentAt" | "paymentFailedEmailSentAt",
    windowMs = 60 * 60 * 1000
  ): Promise<boolean> {
    if (mongoose.connection?.readyState !== 1 || typeof OrderModel?.exists !== "function") {
      return false;
    }
    const identityClauses = this.buildCustomerIdentityClauses(order, user);
    if (identityClauses.length === 0) return false;

    const orderDbId = String((order as any)?._id || (order as any)?.id || "").trim();
    const cutoff = new Date(Date.now() - windowMs);
    const query: Record<string, any> = {
      $and: [
        { $or: identityClauses },
        { [field]: { $gte: cutoff } },
      ],
    };
    if (orderDbId && mongoose.Types.ObjectId.isValid(orderDbId)) {
      query.$and.push({ _id: { $ne: orderDbId } });
    }
    const existing = await OrderModel.exists(query).catch(() => null);
    return Boolean(existing);
  }

  /**
   * Sends the payment_failed WhatsApp notification at most once per order using an atomic DB timestamp guard
   * plus a 60-minute per-customer cooldown so duplicate retry orders never trigger multiple messages.
   */
  private static async dispatchPaymentFailedWhatsAppOnce(
    order: any,
    failureReason: string,
    user?: any
  ): Promise<void> {
    try {
      if (!order || order.paymentFailedWaSentAt) return;
      if (
        !(process.env.WHATSAPP_PROVIDER || "").trim() ||
        !(process.env.WHATSAPP_TEMPLATE_PAYMENT_FAILED || "").trim()
      ) {
        return;
      }

      const resolvedUser =
        user !== undefined
          ? user
          : order.userId
            ? await UserRepository.findById(order.userId).catch(() => null)
            : null;
      const phoneCandidate = order?.shippingAddress?.phone || resolvedUser?.phone;
      if (!phoneCandidate) return;

      const orderDbId = String((order as any)?._id || (order as any)?.id || "").trim();
      const { OrderModel } = await import("./order.model");

      // Prevent duplicate WhatsApp blasts across multiple failed/stale orders from the same customer within 60 mins
      // Combine DB history check + atomic Redis/memory NX lock to eliminate concurrent multi-webhook races.
      const waDedupKey = this.getCustomerDedupKey(order, resolvedUser);
      const waLockKey = `s4r:wa_fail_lock:${waDedupKey}`;
      if (await this.hasRecentPaymentFailedAlert(OrderModel, order, resolvedUser, "paymentFailedWaSentAt")) {
        logger.info(
          `[OrderService] Skipped duplicate payment_failed WA for ${order?.orderNumber || orderDbId} (recent alert already sent within 60m)`
        );
        return;
      }
      const waLockAcquired =
        typeof setCacheIfAbsent === "function"
          ? await setCacheIfAbsent(waLockKey, orderDbId || "1", 3600).catch(() => true)
          : true;
      if (!waLockAcquired) {
        logger.info(
          `[OrderService] Skipped concurrent duplicate payment_failed WA for ${order?.orderNumber || orderDbId}`
        );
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
            $or: [{ paymentFailedWaSentAt: { $exists: false } }, { paymentFailedWaSentAt: null }],
          },
          { $set: { paymentFailedWaSentAt: new Date() } },
          { new: true }
        )
          .lean()
          .exec();
        if (!claimedDoc) {
          return;
        }
        claimed = true;
      }

      const res = await sendPaymentFailedWhatsApp(order, failureReason, resolvedUser);
      if (!res.sent) {
        await deleteCache(waLockKey).catch(() => {});
      }
      if (!res.sent && !res.skipped && claimed) {
        await OrderModel.updateOne(
          { _id: orderDbId },
          {
            $unset: { paymentFailedWaSentAt: 1 },
            ...(res.reason
              ? {
                  $push: {
                    notes: {
                      text: `[WhatsApp Failed] Payment failed template failed: ${String(res.reason).slice(0, 200)}`,
                      author: "system",
                      timestamp: new Date(),
                    },
                  },
                }
              : {}),
          }
        ).exec();
        void recordOrderNotificationIssue(orderDbId, "payment_failed_wa", "failed", res.reason || "Payment failed WhatsApp could not be sent", order?.orderNumber);
      } else if (!res.sent && res.skipped && res.reason) {
        void recordOrderNotificationIssue(orderDbId, "payment_failed_wa", "skipped", res.reason, order?.orderNumber);
      } else if (res.sent) {
        void clearOrderNotificationIssue(orderDbId, "payment_failed_wa");
        if (orderDbId && mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            {
              $push: {
                whatsappMessages: {
                  direction: "outbound",
                  text: `Payment failed notification sent for #${order?.orderNumber || orderDbId}`,
                  sender: "system",
                  timestamp: new Date(),
                },
                notes: {
                  text: `[WhatsApp Sent] Payment failed notification sent`,
                  author: "system",
                  timestamp: new Date(),
                },
              },
            }
          ).catch(() => {});
        }
        try {
          const { adminEventHub } = await import("../../core/events/adminEventHub");
          adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber: order?.orderNumber });
        } catch {}
      }
    } catch {
      // Non-blocking notification
    }
  }

  /**
   * Sends the payment_failed Email at most once per order using an atomic DB timestamp guard.
   */
  private static async dispatchPaymentFailedEmailOnce(
    order: any,
    failureReason: string,
    user?: any
  ): Promise<void> {
    try {
      if (!order || order.paymentFailedEmailSentAt) return;
      if (!isEmailConfigured()) return;

      const resolvedUser =
        user !== undefined
          ? user
          : order.userId
            ? await UserRepository.findById(order.userId).catch(() => null)
            : null;
      const emailTarget = this.resolveOrderEmailRecipient(order, resolvedUser);
      if (!emailTarget) return;

      const orderDbId = String((order as any)?._id || (order as any)?.id || "").trim();
      const { OrderModel } = await import("./order.model");

      // Prevent duplicate email blasts across multiple failed/stale orders from the same customer within 60 mins
      const emailDedupKey = this.getCustomerDedupKey(order, resolvedUser);
      const emailLockKey = `s4r:email_fail_lock:${emailDedupKey}`;
      if (await this.hasRecentPaymentFailedAlert(OrderModel, order, resolvedUser, "paymentFailedEmailSentAt")) {
        logger.info(
          `[OrderService] Skipped duplicate payment_failed email for ${order?.orderNumber || orderDbId} (recent alert already sent within 60m)`
        );
        return;
      }
      const emailLockAcquired =
        typeof setCacheIfAbsent === "function"
          ? await setCacheIfAbsent(emailLockKey, orderDbId || "1", 3600).catch(() => true)
          : true;
      if (!emailLockAcquired) {
        logger.info(
          `[OrderService] Skipped concurrent duplicate payment_failed email for ${order?.orderNumber || orderDbId}`
        );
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
            $or: [{ paymentFailedEmailSentAt: { $exists: false } }, { paymentFailedEmailSentAt: null }],
          },
          { $set: { paymentFailedEmailSentAt: new Date() } },
          { new: true }
        )
          .lean()
          .exec();
        if (!claimedDoc) return;
        claimed = true;
      }

      const failOrderRef = String(order.orderNumber || orderDbId);
      const rawTotal = Number(order?.pricing?.total || 0);
      const totalAmount = rawTotal > 0 ? (Number.isInteger(rawTotal) ? String(rawTotal) : rawTotal.toFixed(2)) : undefined;
      const retryUrl = buildOrderRetryUrl(order, failOrderRef);
      const failHtml = renderPaymentFailedEmail({
        orderNumber: failOrderRef,
        customerName: order.shippingAddress?.fullName || (resolvedUser as any)?.firstName,
        totalAmount,
        reason: failureReason,
        retryUrl,
      });

      try {
        const dispatchMode = await addEmailJob(emailTarget, EmailSubjects.paymentFailed(failOrderRef), failHtml, undefined, {
          throwOnFallbackError: true,
          notificationMeta: {
            orderId: orderDbId,
            orderNumber: failOrderRef,
            issueKey: "payment_failed_email",
            sentAtField: "paymentFailedEmailSentAt",
            label: "Payment failed email",
          },
        });
        if (dispatchMode === "direct" && orderDbId && mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            {
              $push: {
                notes: {
                  text: `[Email Sent] Payment failed email sent to ${emailTarget}`,
                  author: "system",
                  timestamp: new Date(),
                },
              },
            }
          ).catch(() => {});
        }
        void clearOrderNotificationIssue(orderDbId, "payment_failed_email");
        if (claimed && orderDbId) {
          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber: failOrderRef });
          } catch {}
        }
      } catch (sendErr: any) {
        await deleteCache(emailLockKey).catch(() => {});
        if (claimed) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            { $unset: { paymentFailedEmailSentAt: 1 } }
          ).exec();
        }
        void recordOrderNotificationIssue(orderDbId, "payment_failed_email", "failed", sendErr?.message || "Payment failed email could not be sent", failOrderRef);
        throw sendErr;
      }
    } catch (err: any) {
      logger.warn(`[OrderService] payment_failed email dispatch failed: ${err?.message || "Unknown error"}`);
    }
  }

  /**
   * Sends the Order Shipped/Dispatched Email (with PDF Tax Invoice attached when available) at most once per order
   * using an atomic DB timestamp guard shared across courier webhooks, manual AWB dispatch, and admin status updates.
   */
  static async dispatchOrderShippedEmailOnce(
    order: any,
    shipmentMeta: { courierName?: string; awb?: string; trackingUrl?: string } = {},
    user?: any
  ): Promise<void> {
    try {
      if (!order || order.shippedEmailSentAt) return;
      if (!isEmailConfigured()) return;

      const resolvedUser =
        user !== undefined
          ? user
          : order.userId
            ? await UserRepository.findById(order.userId).catch(() => null)
            : null;
      const emailTarget = this.resolveOrderEmailRecipient(order, resolvedUser);
      if (!emailTarget) return;

      const orderDbId = String((order as any)?._id || (order as any)?.id || "").trim();
      const { OrderModel } = await import("./order.model");
      const canUseDbClaim =
        Boolean(orderDbId) &&
        mongoose.Types.ObjectId.isValid(orderDbId) &&
        (mongoose.connection?.readyState === 1 || Boolean((OrderModel.findOneAndUpdate as any)?.mock));

      let claimed = false;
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

      const orderNumber = String(order?.orderNumber || orderDbId);
      const attachments: Array<{
        filename: string;
        content: string;
        contentType?: string;
        encoding?: string;
        cid?: string;
      }> = [];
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
          `[OrderService] Could not generate PDF invoice for shipped email #${orderNumber}:`,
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

      const frontendBase = (ENV.FRONTEND_URL || "https://store4riders.com").trim().replace(/\/+$/, "");
      const trackingUrl =
        shipmentMeta.trackingUrl ||
        `${frontendBase}/track-order${orderNumber ? `?order=${encodeURIComponent(orderNumber)}` : ""}`;
      const itemsCount = Array.isArray(order?.items)
        ? order.items.reduce((sum: number, it: any) => sum + (Number(it?.quantity) || 1), 0)
        : undefined;
      const html = renderShipmentDispatchedEmail({
        orderNumber,
        customerName: order?.shippingAddress?.fullName || order?.shippingAddress?.name || (resolvedUser as any)?.firstName,
        courierName: shipmentMeta.courierName || "Courier Partner",
        trackingAwb: shipmentMeta.awb || "Pending",
        trackingUrl,
        itemsCount,
        invoiceAttached,
        logoSrcOverride,
      });

      try {
        const dispatchMode = await addEmailJob(
          emailTarget,
          EmailSubjects.shipmentDispatched(orderNumber, shipmentMeta.awb, invoiceAttached),
          html,
          attachments.length > 0 ? attachments : undefined,
          {
            throwOnFallbackError: true,
            notificationMeta: {
              orderId: orderDbId,
              orderNumber,
              issueKey: "shipped_email",
              sentAtField: "shippedEmailSentAt",
              label: "Order dispatched email",
            },
          }
        );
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
        void clearOrderNotificationIssue(orderDbId, "shipped_email");
        if (claimed && orderDbId) {
          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber });
          } catch {}
        }
      } catch (sendErr: any) {
        if (claimed) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            { $unset: { shippedEmailSentAt: 1 } }
          ).exec();
        }
        void recordOrderNotificationIssue(orderDbId, "shipped_email", "failed", sendErr?.message || "Shipped email failed", orderNumber);
        throw sendErr;
      }
    } catch (err: any) {
      logger.warn(`[OrderService] order_shipped email dispatch failed: ${err?.message || "Unknown error"}`);
    }
  }

  /**
   * Sends the Order Delivered Email (with all 3 unboxing guidelines) at most once per order
   * using an atomic DB timestamp guard shared across webhook and admin manual status updates.
   */
  static async dispatchOrderDeliveredEmailOnce(order: any, user?: any): Promise<void> {
    try {
      if (!order || order.deliveredEmailSentAt) return;
      if (!isEmailConfigured()) return;

      const resolvedUser =
        user !== undefined
          ? user
          : order.userId
            ? await UserRepository.findById(order.userId).catch(() => null)
            : null;
      const emailTarget = this.resolveOrderEmailRecipient(order, resolvedUser);
      if (!emailTarget) return;

      const orderDbId = String((order as any)?._id || (order as any)?.id || "").trim();
      const { OrderModel } = await import("./order.model");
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

      const orderNumber = String(order?.orderNumber || orderDbId);
      const frontendBase = this.getFrontendBaseUrl();
      // Guest orders cannot access /account/orders/:id without login; route them to public /track-order
      const orderUrl = order?.userId
        ? `${frontendBase}/account/orders/${encodeURIComponent(orderDbId || orderNumber)}`
        : `${frontendBase}/track-order?order=${encodeURIComponent(orderNumber)}`;
      const html = renderOrderDeliveredEmail({
        orderNumber,
        customerName: order?.shippingAddress?.fullName || order?.shippingAddress?.name || (resolvedUser as any)?.firstName,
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
        void clearOrderNotificationIssue(orderDbId, "delivered_email");
        if (claimed && orderDbId) {
          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber });
          } catch {}
        }
      } catch (sendErr: any) {
        if (claimed) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            { $unset: { deliveredEmailSentAt: 1 } }
          ).exec();
        }
        void recordOrderNotificationIssue(orderDbId, "delivered_email", "failed", sendErr?.message || "Delivered email failed", orderNumber);
        throw sendErr;
      }
    } catch (err: any) {
      logger.warn(`[OrderService] order_delivered email dispatch failed: ${err?.message || "Unknown error"}`);
    }
  }

  /**
   * Sends the Order Cancelled Email at most once per order using an atomic DB timestamp guard
   * shared across customer self-cancel, admin manual cancel, and full-refund cancel.
   */
  static async dispatchOrderCancelledEmailOnce(
    order: any,
    reason?: string,
    user?: any,
    refundNote?: string
  ): Promise<void> {
    try {
      if (!order || order.cancelledEmailSentAt) return;
      if (!isEmailConfigured()) return;

      const resolvedUser =
        user !== undefined
          ? user
          : order.userId
            ? await UserRepository.findById(order.userId).catch(() => null)
            : null;
      const emailTarget = this.resolveOrderEmailRecipient(order, resolvedUser);
      if (!emailTarget) return;

      const orderDbId = String((order as any)?._id || (order as any)?.id || "").trim();
      const { OrderModel } = await import("./order.model");
      const canUseDbClaim =
        Boolean(orderDbId) &&
        mongoose.Types.ObjectId.isValid(orderDbId) &&
        (mongoose.connection?.readyState === 1 || Boolean((OrderModel.findOneAndUpdate as any)?.mock));

      let claimed = false;
      if (canUseDbClaim) {
        const claimedDoc = await OrderModel.findOneAndUpdate(
          {
            _id: orderDbId,
            $or: [{ cancelledEmailSentAt: { $exists: false } }, { cancelledEmailSentAt: null }],
          },
          { $set: { cancelledEmailSentAt: new Date() } },
          { new: true }
        )
          .lean()
          .exec();
        if (!claimedDoc) return;
        claimed = true;
      }

      const orderNumber = String(order?.orderNumber || orderDbId);
      const itemsSummary = await buildOrderItemsSummary(order);
      const frontendBase = this.getFrontendBaseUrl();
      const html = renderOrderCancelledEmail({
        orderNumber,
        customerName: order?.shippingAddress?.fullName || order?.shippingAddress?.name || (resolvedUser as any)?.firstName,
        itemsSummary,
        reason: reason || order?.cancelReason || "Cancelled upon request",
        refundNote,
        shopUrl: frontendBase,
      });

      try {
        const dispatchMode = await addEmailJob(emailTarget, EmailSubjects.orderCancelled(orderNumber), html, undefined, {
          throwOnFallbackError: true,
          notificationMeta: {
            orderId: orderDbId,
            orderNumber,
            issueKey: "cancelled_email",
            sentAtField: "cancelledEmailSentAt",
            label: "Order cancelled email",
          },
        });
        if (dispatchMode === "direct" && orderDbId && mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            {
              $push: {
                notes: {
                  text: `[Email Sent] Order cancelled email sent to ${emailTarget}`,
                  author: "system",
                  timestamp: new Date(),
                },
              },
            }
          ).catch(() => {});
        }
        void clearOrderNotificationIssue(orderDbId, "cancelled_email");
        if (claimed && orderDbId) {
          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber });
          } catch {}
        }
      } catch (sendErr: any) {
        if (claimed) {
          await OrderModel.updateOne(
            { _id: orderDbId },
            { $unset: { cancelledEmailSentAt: 1 } }
          ).exec();
        }
        void recordOrderNotificationIssue(orderDbId, "cancelled_email", "failed", sendErr?.message || "Cancelled email failed", orderNumber);
        throw sendErr;
      }
    } catch (err: any) {
      logger.warn(`[OrderService] order_cancelled email dispatch failed: ${err?.message || "Unknown error"}`);
    }
  }

  private static resolveOrderEmailRecipient(order: any, user?: any): string | undefined {
    const candidate =
      user?.email ||
      order?.guestEmail ||
      order?.customerEmail ||
      order?.shippingAddress?.email;
    const cleaned = candidate ? String(candidate).trim() : "";
    return cleaned || undefined;
  }

  static async generateOrderNumber(): Promise<string> {
    const now = new Date();
    const yy = String(now.getFullYear()).slice(-2);
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const seq = await OrderRepository.getNextOrderSequence();
    return `OD-S4R-${yy}${mm}${seq}`;
  }

  static async createOrder(userId: string | undefined, input: any) { 
    const { shippingAddressId, shippingAddress, guestEmail, paymentMethod, couponCode, idempotencyKey, customerGstin, businessName } = input;
    const sanitizedGstin = customerGstin ? String(customerGstin).trim().toUpperCase() : undefined;
    const sanitizedBusinessName = businessName ? String(businessName).trim() : undefined;

    if (sanitizedGstin) {
      const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstinRegex.test(sanitizedGstin)) {
        throw new ValidationError("Invalid 15-digit GSTIN format (e.g. 27AAPCS1234F1Z5)");
      }
      if (!sanitizedBusinessName) {
        throw new ValidationError("Company / Business Name is required when providing a GSTIN");
      }
    }
    
    if (idempotencyKey) {
      const existingOrder = await OrderRepository.findByIdempotencyKey(idempotencyKey);
      if (existingOrder) {
        return {
          orderId: String((existingOrder as any)._id || existingOrder.id),
          gatewayOrderId: existingOrder.gatewayOrderId || "",
          amount: existingOrder.pricing.total,
          orderNumber: existingOrder.orderNumber,
          paymentMethod: existingOrder.paymentMethod,
          orderStatus: existingOrder.status,
          ...(!userId && !existingOrder.userId
            ? {
                guestOrderToken: signGuestOrderToken(
                  existingOrder.gatewayOrderId || existingOrder.orderNumber,
                  (existingOrder as any).guestEmail || existingOrder.shippingAddress?.email
                ),
              }
            : {}),
        };
      }
    }

    let user: any = null;
    if (userId) {
      try {
        user = await UserRepository.findById(userId);
      } catch {}
    }

    const cleanGuestEmail = (guestEmail || input.email || (shippingAddress as any)?.email || "")?.toLowerCase()?.trim() || undefined;
    const cleanUserEmail = user?.email ? String(user.email).toLowerCase().trim() : undefined;
    const resolvedCustomerEmail = cleanGuestEmail || cleanUserEmail || undefined;

    let shippingAddressSnapshot: any;

    if (shippingAddress) {
      shippingAddressSnapshot = {
        fullName: shippingAddress.fullName || input.fullName || (user ? `${user.firstName || ""} ${user.lastName || ""}`.trim() : "Customer"),
        phone: shippingAddress.phone || input.phone || user?.phone || "0000000000",
        addressLine1: shippingAddress.addressLine1 || shippingAddress.street,
        street: shippingAddress.street || shippingAddress.addressLine1,
        addressLine2: shippingAddress.addressLine2 || "",
        city: shippingAddress.city,
        state: shippingAddress.state,
        pincode: shippingAddress.pincode,
        country: shippingAddress.country,
        ...(resolvedCustomerEmail ? { email: resolvedCustomerEmail } : {}),
      };
    } else if (userId) {
      if (!user) user = await UserRepository.findById(userId);
      if (!user) throw new AppError("User not found", 404);

      const userAddress = user.addresses?.find((a: any) => a.id === shippingAddressId || String(a._id) === shippingAddressId);
      if (!userAddress) throw new AppError("Shipping address not found", 400);

      shippingAddressSnapshot = {
        fullName: input.fullName || `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.name || "Customer",
        phone: input.phone || user.phone || "0000000000",
        addressLine1: userAddress.addressLine1 || userAddress.street,
        street: userAddress.street || userAddress.addressLine1,
        addressLine2: userAddress.addressLine2 || "",
        city: userAddress.city,
        state: userAddress.state,
        pincode: userAddress.pincode,
        country: userAddress.country,
        ...(resolvedCustomerEmail ? { email: resolvedCustomerEmail } : {}),
      };
    } else {
      throw new AppError("Shipping address is required", 400);
    }

    // Sync or enrich user profile when customer places an order with full name / phone / address
    if (userId && user) {
      try {
        const effectiveFullName = (shippingAddressSnapshot?.fullName || input.fullName || "").trim();
        const effectivePhone = (shippingAddressSnapshot?.phone || input.phone || "").trim();
        const userUpdates: any = {};

        if (effectiveFullName) {
          const parts = effectiveFullName.split(/\s+/);
          const first = parts[0] || "";
          const last = parts.length > 1 ? parts.slice(1).join(" ") : "";
          if (first && (user.lastName === "User" || user.firstName === "Guest" || !user.lastName)) {
            if (first && user.firstName !== first) userUpdates.firstName = first;
            if (last && user.lastName !== last) userUpdates.lastName = last;
            else if (user.lastName === "User" && !last) userUpdates.lastName = "";
          }
        }

        if (effectivePhone && (!user.phone || !user.phone.trim() || user.phone === "0000000000")) {
          userUpdates.phone = effectivePhone;
        }

        // Auto-save delivery address if user has no saved addresses
        if ((!user.addresses || user.addresses.length === 0) && (shippingAddressSnapshot?.addressLine1 || shippingAddressSnapshot?.street)) {
          userUpdates.addresses = [{
            id: crypto.randomUUID(),
            street: shippingAddressSnapshot.addressLine1 || shippingAddressSnapshot.street || "",
            city: shippingAddressSnapshot.city || "",
            state: shippingAddressSnapshot.state || "",
            pincode: shippingAddressSnapshot.pincode || "",
            country: shippingAddressSnapshot.country || "India",
            isDefault: true,
          }];
        }

        if (Object.keys(userUpdates).length > 0) {
          await UserRepository.update(userId, userUpdates);
          if (userUpdates.firstName) user.firstName = userUpdates.firstName;
          if (userUpdates.lastName !== undefined) user.lastName = userUpdates.lastName;
          if (userUpdates.phone) user.phone = userUpdates.phone;
          if (userUpdates.addresses) user.addresses = userUpdates.addresses;
        }
      } catch (err) {
        logger.warn(`Failed to auto-sync user profile during order creation: ${err}`);
      }
    }

    let cartItems = input.items || [];
    
    // Fallback to database cart if not provided in payload (only for logged-in users)
    if (cartItems.length === 0 && userId) {
      const cart = await CartService.getCart(userId);
      if (cart && cart.items) {
        cartItems = cart.items;
      }
    }

    // SERVER-SIDE SERVICEABILITY GATE + PRE-FETCH (Parallelized to minimize checkout latency)
    const pincode = shippingAddressSnapshot.pincode;
    const uniqueProductIds: string[] = Array.from(
      new Set(
        (cartItems || [])
          .map((item: any) => String(item?.productId || ""))
          .filter(Boolean)
      )
    );

    const runServiceabilityCheck = async () => {
      if (!pincode || !/^\d{6}$/.test(pincode)) return;
      try {
        const { ShipmentService } = await import("../shipping/shipment.service");
        const serviceability = await ShipmentService.checkServiceability(pincode, 0.5, paymentMethod === "cod");
        if (!serviceability.serviceable) {
          throw new AppError(
            `Delivery is not available for pincode ${pincode}. Please use a different shipping address.`,
            400
          );
        }
        if (paymentMethod === "cod" && !serviceability.codAvailable) {
          throw new AppError(
            `Cash on Delivery is not available for pincode ${pincode}. Please use online payment.`,
            400
          );
        }
      } catch (error: any) {
        if (error instanceof AppError) throw error;
        logger.warn(`[OrderService] Serviceability check failed for pincode ${pincode}, allowing order: ${error.message}`);
      }
    };

    const [serviceabilityError, settings, fetchedProducts] = await Promise.all([
      runServiceabilityCheck().catch((err) => err),
      SettingRepository.getSettings(),
      Promise.all(uniqueProductIds.map((pid) => ProductRepository.findById(pid))),
    ]);

    if (serviceabilityError instanceof Error) {
      throw serviceabilityError;
    }

    const productByIdMap = new Map<string, any>();
    uniqueProductIds.forEach((pid, idx) => {
      productByIdMap.set(pid, fetchedProducts[idx]);
    });

    const defaultTaxRate = typeof settings.taxRate === "number" ? settings.taxRate : 18;
    const freeShippingThreshold = settings.freeShippingThreshold || 0;
    const shippingCost = settings.shippingCost || 0;

    let subtotal = 0;
    let totalTax = 0;
    let discount = 0;
    const orderItems: any[] = [];
    const cumulativeQtyByStockKey = new Map<string, number>();

    for (const item of cartItems) {
      const pidKey = String(item.productId);
      const product = productByIdMap.has(pidKey)
        ? productByIdMap.get(pidKey)
        : await ProductRepository.findById(item.productId);
      if (!product) throw new AppError(`Product ${item.productId} not found`, 404);

      const rawVariantId = item.variantId ? String(item.variantId).trim() : "";
      const hasEmbeddedVariants = Array.isArray(product.variants) && product.variants.length > 0;
      const embeddedMatch =
        hasEmbeddedVariants && rawVariantId
          ? findMatchingEmbeddedVariant<IProductVariant>(product.variants, rawVariantId)
          : undefined;

      if (hasEmbeddedVariants && rawVariantId && !embeddedMatch) {
        throw new ValidationError(
          `Selected option for ${product.name} is invalid or unavailable. Please re-select your option and try again.`
        );
      }

      if (hasEmbeddedVariants && !rawVariantId && product.productType === "configurable") {
        throw new ValidationError(`Please select a size/variant for ${product.name}`);
      }

      const linkedChild =
        !hasEmbeddedVariants &&
        rawVariantId &&
        typeof ProductRepository.findLinkedChildProduct === "function"
          ? await ProductRepository.findLinkedChildProduct(product, rawVariantId)
          : null;

      const matchedVariant = embeddedMatch?.variant;

      const availableStock = matchedVariant
        ? Number(matchedVariant.stock)
        : linkedChild
          ? typeof linkedChild.qty === "number"
            ? Number(linkedChild.qty)
            : linkedChild.stockStatus === 0
              ? 0
              : null
          : typeof (product as any).qty === "number"
            ? Number((product as any).qty)
            : product.stockStatus === 0
              ? 0
              : null;

      const effectiveAllowBackorders = linkedChild
        ? Boolean(linkedChild.allowBackorders || product.allowBackorders)
        : product.allowBackorders;

      const orderBounds = resolveOrderQuantityBounds({
        stock: availableStock,
        minCartQty: (product as any).minCartQty,
        maxCartQty: (product as any).maxCartQty,
        allowBackorders: effectiveAllowBackorders,
      });

      const stockKey = embeddedMatch
        ? `${String(product._id)}::variant::${embeddedMatch.matchKey}:${embeddedMatch.matchValue}`
        : linkedChild
          ? `child::${String(linkedChild._id)}`
          : `parent::${String(product._id)}`;
      const cumulativeQty = (cumulativeQtyByStockKey.get(stockKey) || 0) + item.quantity;
      cumulativeQtyByStockKey.set(stockKey, cumulativeQty);

      if (orderBounds.maxQty !== null && cumulativeQty > orderBounds.maxQty) {
        const isOrderLimitCap =
          orderBounds.configuredMaxQty !== null &&
          (availableStock === null || orderBounds.configuredMaxQty <= availableStock);
        throw new ValidationError(
          isOrderLimitCap
            ? `Maximum ${orderBounds.maxQty} unit${orderBounds.maxQty === 1 ? "" : "s"} allowed per order for ${product.name}`
            : orderBounds.maxQty === 0
              ? `${product.name} is currently out of stock. Please remove it from your cart to continue.`
              : `Only ${orderBounds.maxQty} unit${orderBounds.maxQty === 1 ? "" : "s"} available in stock for ${product.name}`
        );
      }
      if (item.quantity < orderBounds.minQty) {
        throw new ValidationError(
          `Minimum order quantity for ${product.name} is ${orderBounds.minQty} units`
        );
      }

      const now = new Date();
      const parentDates = {
        specialPriceFromDate: product.specialPriceFromDate,
        specialPriceToDate: product.specialPriceToDate,
      };
      let unitPrice = resolveActiveSpecialPrice(product, now) ?? product.basePrice;
      if (matchedVariant) {
        const activeVariantSpecial = resolveActiveSpecialPrice(
          {
            basePrice: matchedVariant.price,
            specialPrice: matchedVariant.specialPrice,
            specialPriceFromDate: matchedVariant.specialPriceFromDate,
            specialPriceToDate: matchedVariant.specialPriceToDate,
          },
          now,
          parentDates
        );
        unitPrice = activeVariantSpecial ?? matchedVariant.price;
      } else if (linkedChild) {
        const activeChildSpecial = resolveActiveSpecialPrice(linkedChild, now, parentDates);
        const childPrice = activeChildSpecial ?? Number(linkedChild.basePrice || 0);
        if (childPrice > 0) {
          unitPrice = childPrice;
        }
      }

      const itemTotal = unitPrice * item.quantity;
      subtotal += itemTotal;
      
      const isInclusive = settings.gstPricingMode !== "exclusive";
      const itemTaxRate = getTaxRateFromClass(product.taxClassName, defaultTaxRate);
      const itemTax = isInclusive
        ? calculateInclusiveTax(itemTotal, itemTaxRate).taxAmount
        : calculateTax(itemTotal, itemTaxRate);
      totalTax += itemTax;

      const itemHsnCode = matchedVariant?.hsnCode || linkedChild?.hsnCode || product.hsnCode || "";

      const variantObj = matchedVariant || linkedChild || null;
      let itemImage = (variantObj as any)?.imageUrl
        || (variantObj as any)?.image
        || (variantObj as any)?.images?.[0]?.url
        || "";

      if (!itemImage && variantObj?.attributes?.color) {
        itemImage = this.resolveColorFallbackImage(product, variantObj.attributes.color);
      }

      if (!itemImage) {
        const colorImgVal =
          product.colorImages && typeof product.colorImages === "object"
            ? Object.values(
                product.colorImages instanceof Map
                  ? Object.fromEntries(product.colorImages)
                  : product.colorImages
              ).find((v): v is string => typeof v === "string" && Boolean(v.trim()))
            : "";
        itemImage = product.images?.[0]?.url
          || (product as any).thumbnail
          || (product as any).image
          || colorImgVal
          || product.variants?.[0]?.imageUrl
          || "";
      }

      const rawShipCost = product.attributes instanceof Map
        ? product.attributes.get("ship_cost")
        : (product.attributes as any)?.ship_cost;
      const itemShipCost = Number(rawShipCost) || (product as any).shippingFee || 0;
      const isItemFreeShipping = itemShipCost > 0 ? false : Boolean(product.isFreeShipping);

      const itemWeight =
        variantObj?.weight && Number(variantObj.weight) > 0
          ? Number(variantObj.weight)
          : product.weight && Number(product.weight) > 0
          ? Number(product.weight)
          : undefined;
      const itemWeightUnit =
        variantObj?.weight && Number(variantObj.weight) > 0
          ? (variantObj as any).weightUnit || product.weightUnit || "kg"
          : product.weightUnit || "kg";
      const itemLength =
        variantObj?.length && Number(variantObj.length) > 0
          ? Number(variantObj.length)
          : product.length && Number(product.length) > 0
          ? Number(product.length)
          : undefined;
      const itemBreadth =
        variantObj?.breadth && Number(variantObj.breadth) > 0
          ? Number(variantObj.breadth)
          : product.breadth && Number(product.breadth) > 0
          ? Number(product.breadth)
          : undefined;
      const itemHeight =
        variantObj?.height && Number(variantObj.height) > 0
          ? Number(variantObj.height)
          : product.height && Number(product.height) > 0
          ? Number(product.height)
          : undefined;
      const itemDimensionUnit = (variantObj as any)?.dimensionUnit || product.dimensionUnit || "cm";

      const isLegacyParentId =
        !hasEmbeddedVariants &&
        !linkedChild &&
        Boolean(rawVariantId) &&
        rawVariantId.toLowerCase() === String(product._id).trim().toLowerCase();
      const canonicalVariantId = embeddedMatch
        ? embeddedMatch.canonicalId
        : linkedChild
          ? String(linkedChild.sku || rawVariantId).trim()
          : isLegacyParentId
            ? undefined
            : rawVariantId || undefined;

      const variantLabel = formatVariantDisplayLabel(
        (matchedVariant || linkedChild)?.attributes as Record<string, unknown> | undefined,
        (product as any).configurableVariationLabels || (product as any).variationLabels
      );

      orderItems.push({
        productId: String(product._id),
        variantId: canonicalVariantId,
        ...(variantLabel ? { variantLabel } : {}),
        name: product.name,
        sku: matchedVariant?.sku
          ? String(matchedVariant.sku).trim()
          : linkedChild?.sku
            ? String(linkedChild.sku).trim()
            : product.sku,
        quantity: item.quantity,
        unitPrice,
        taxRate: itemTaxRate,
        taxAmount: itemTax,
        hsnCode: itemHsnCode,
        allowBackorders: product.allowBackorders,
        isFreeShipping: isItemFreeShipping,
        shippingFee: itemShipCost > 0 ? itemShipCost : 0,
        image: itemImage,
        slug: product.slug || "",
        ...(itemWeight !== undefined ? { weight: itemWeight, weightUnit: itemWeightUnit } : {}),
        ...(itemLength !== undefined ? { length: itemLength } : {}),
        ...(itemBreadth !== undefined ? { breadth: itemBreadth } : {}),
        ...(itemHeight !== undefined ? { height: itemHeight } : {}),
        ...(itemLength !== undefined || itemBreadth !== undefined || itemHeight !== undefined
          ? { dimensionUnit: itemDimensionUnit }
          : {}),
      });
    }

    let couponDiscount = 0;
    if (couponCode) {
      if (!userId) {
        throw new AppError("Please sign in or create an account to use promo coupons", 401);
      }
      const couponResult = await CouponService.validateCoupon({
        code: couponCode,
        items: cartItems,
        cartTotal: subtotal,
        userId,
      });
      couponDiscount = couponResult.discountAmount;
      // Pro-rate tax reduction if coupon applies and round to 2 decimals
      if (subtotal > 0) {
        totalTax = totalTax * (1 - (couponDiscount / subtotal));
        totalTax = Math.round(totalTax * 100) / 100;
      }
    }

    const discountedSubtotal = Math.max(0, subtotal - couponDiscount);

    const isInclusive = settings.gstPricingMode !== "exclusive";
    const allFreeShipping = orderItems.length > 0 && orderItems.every((item: any) => item.isFreeShipping);
    const qualifiesForFreeShipping = allFreeShipping || (freeShippingThreshold > 0 && discountedSubtotal >= freeShippingThreshold);

    // Sum item-specific delivery surcharges across all order items (per-unit * quantity)
    const totalItemShippingSurcharge = orderItems.reduce(
      (sum: number, item: any) => sum + (item.shippingFee || 0) * Math.max(1, Number(item.quantity) || 1),
      0
    );
    const applicableStandardShipping = Math.max(shippingCost, totalItemShippingSurcharge);

    const shipping = qualifiesForFreeShipping
      ? (totalItemShippingSurcharge > 0 ? totalItemShippingSurcharge : 0)
      : (discountedSubtotal > 0 ? applicableStandardShipping : 0);

    // COD Cash Handling Charges (Tiered couriers fee configurable via Admin Settings)
    let codHandlingFee = 0;
    if (paymentMethod === "cod" && settings.codHandlingFeeEnabled !== false) {
      const threshold = typeof settings.codHandlingFeeThreshold === "number" ? settings.codHandlingFeeThreshold : 5000;
      const tier1 = typeof settings.codHandlingFeeTier1Amount === "number" ? settings.codHandlingFeeTier1Amount : 100;
      const tier2 = typeof settings.codHandlingFeeTier2Amount === "number" ? settings.codHandlingFeeTier2Amount : 200;
      codHandlingFee = discountedSubtotal <= threshold ? tier1 : tier2;
    }

    const totalAmount = Math.round((isInclusive
      ? discountedSubtotal + shipping + codHandlingFee
      : discountedSubtotal + totalTax + shipping + codHandlingFee) * 100) / 100;

    const pricing: any = {
      subtotal,
      discount,
      couponCode,
      couponDiscount,
      tax: totalTax,
      taxRate: defaultTaxRate, // Keep for backward compatibility or display
      shipping,
      codHandlingFee,
      total: totalAmount
    };

    let gatewayAmount = totalAmount;
    let collectGatewayForCod = false;
    let actualGatewayType = paymentMethod;

    if (paymentMethod === "cod") {
      pricing.codAmountToCollect = totalAmount;
      if (settings.codPartialPaymentEnabled && settings.codPartialPaymentType && settings.codPartialPaymentValue && ENV.PAYU_MERCHANT_KEY && ENV.PAYU_SALT) {
        let partialAmount = 0;
        if (settings.codPartialPaymentType === "percentage") {
          // Match frontend whole-rupee advance display cleanly
          partialAmount = Math.round((totalAmount * settings.codPartialPaymentValue) / 100);
        } else if (settings.codPartialPaymentType === "fixed") {
          partialAmount = Math.round(Number(settings.codPartialPaymentValue) * 100) / 100;
        }
        
        if (partialAmount > 0 && partialAmount < totalAmount) {
          pricing.codPartialPaymentAmount = partialAmount;
          pricing.codAmountToCollect = Math.round((totalAmount - partialAmount) * 100) / 100;
          gatewayAmount = partialAmount;
          collectGatewayForCod = true;
          // When COD requires partial payment, default to PayU for the partial amount collection
          actualGatewayType = "payu";
        }
      }
    }

    if (paymentMethod === "snapmint") {
      // Lock Snapmint payment record amount to rounded integer rupee matching SnapmintGateway's orderValue payload
      gatewayAmount = Math.round(totalAmount);
      const snapmintMin = typeof settings.snapmintMinOrderValue === "number" ? settings.snapmintMinOrderValue : 0;

      if (snapmintMin > 0 && totalAmount < snapmintMin) {
        throw new AppError(
          `Snapmint Cardless EMI is applicable on orders above ₹${snapmintMin.toLocaleString("en-IN")} (Current order: ₹${Math.round(totalAmount)}). Please choose another payment method or add more items to your cart.`,
          400
        );
      }
    }

    const orderNumber = await this.generateOrderNumber();

    let resultData: any;
    let postCommitEmails: Array<[string, string, string]> = [];
    let postCommitConfirmations: Array<{ order: any; user?: any; emailTarget?: string }> = [];
    // Cache gateway session across MongoDB TransientTransactionError retries so S2S gateways (Snapmint) are called at most once
    let cachedGatewayResult: { gatewayOrderId: string; gatewayResponse: any } | null = null;
    try {
      resultData = await withTransactionSafe(async (session) => {
      postCommitEmails = [];
      postCommitConfirmations = [];
      // If guestEmail was explicitly provided and does not match the active session user,
      // save it as a guest order so it can be claimed/linked by the guest upon register/login
      const isMismatchedUser = Boolean(userId && user && cleanGuestEmail && user.email?.toLowerCase().trim() !== cleanGuestEmail);
      const effectiveUserId = isMismatchedUser ? undefined : userId;
      const effectiveGuestEmail = cleanGuestEmail || (!effectiveUserId ? cleanUserEmail : undefined);

      const orderData: Partial<IOrder> = {
        orderNumber,
        ...(effectiveUserId ? { userId: effectiveUserId } : {}),
        ...(effectiveGuestEmail ? { guestEmail: effectiveGuestEmail } : {}),
        ...(resolvedCustomerEmail ? { customerEmail: resolvedCustomerEmail } : {}),
        status: "pending_payment", // Even for pure COD without partial, we might keep it pending until manual confirm, or auto confirm. We will leave it pending_payment
        pricing,
        items: orderItems,
        shippingAddress: shippingAddressSnapshot,
        paymentMethod,
        ...(sanitizedGstin ? { customerGstin: sanitizedGstin } : {}),
        ...(sanitizedBusinessName ? { businessName: sanitizedBusinessName } : {}),
        idempotencyKey,
      };

      const order = await OrderRepository.create(orderData, session);
      const orderIdStr = String((order as any)._id || (order as any).id || "");
      
      let gatewayOrderId = "";
      let gatewayResponse: any = null;
      
      if (paymentMethod !== "cod" || collectGatewayForCod) {
        const gwStartedAt = Date.now();
        if (!cachedGatewayResult) {
          const gateway = PaymentGatewayFactory.create(actualGatewayType);
          try {
            cachedGatewayResult = await gateway.createOrder(
              {
                ...orderData,
                id: orderIdStr,
                userEmail: user?.email,
                snapmintMinOrderValue: settings.snapmintMinOrderValue,
                ...(input.clientIp ? { clientIp: input.clientIp } : {}),
              } as any,
              gatewayAmount
            );
          } catch (gwErr: any) {
            const durationMs = Date.now() - gwStartedAt;
            logger.error(
              {
                event: "payment.session_init.failed",
                orderId: orderIdStr,
                orderNumber: orderData.orderNumber,
                gateway: actualGatewayType,
                paymentMethod,
                isPartialCod: collectGatewayForCod,
                amount: gatewayAmount,
                durationMs,
                error: gwErr?.message || "Gateway createOrder failed",
              },
              `Payment session init failed for ${orderData.orderNumber || orderIdStr} (${actualGatewayType}): ${gwErr?.message}`
            );
            void import("../audit-log/audit-log.service")
              .then(({ AuditLogService }) =>
                AuditLogService.record({
                  category: "PAYMENT",
                  action: "PAYMENT_SESSION_INIT_FAILED",
                  severity: "critical",
                  status: "failure",
                  actorUserId: userId,
                  resource: {
                    type: "Payment",
                    id: orderIdStr,
                    label: orderData.orderNumber || orderIdStr,
                  },
                  message: `Failed to initialize ${actualGatewayType.toUpperCase()} session for ${orderData.orderNumber || orderIdStr}: ${gwErr?.message || "Unknown error"}`,
                  metadata: {
                    gateway: actualGatewayType,
                    paymentMethod,
                    isPartialCod: collectGatewayForCod,
                    amount: gatewayAmount,
                    durationMs,
                  },
                })
              )
              .catch(() => {});
            throw gwErr;
          }
        }
        gatewayOrderId = cachedGatewayResult.gatewayOrderId;
        gatewayResponse = cachedGatewayResult.gatewayResponse;

        logger.info(
          {
            event: "payment.session_init.succeeded",
            orderId: orderIdStr,
            orderNumber: orderData.orderNumber,
            gateway: actualGatewayType,
            gatewayOrderId,
            paymentMethod,
            isPartialCod: collectGatewayForCod,
            amount: gatewayAmount,
            durationMs: Date.now() - gwStartedAt,
          },
          `Payment session initialized for ${orderData.orderNumber || orderIdStr} via ${actualGatewayType}`
        );
        
        await PaymentRepository.create({
          orderId: orderIdStr,
          status: "created",
          amount: gatewayAmount,
          gatewayOrderId,
          method: paymentMethod as any,
          gateway: actualGatewayType as any,
          webhookEvents: [],
          idempotencyKey,
        }, session);
      } else {
        // Pure COD without partial payment online
        
        let allStockDecremented = true;
        const decrementedItems = [];
        if (orderItems && orderItems.length > 0) {
          for (const itm of orderItems) {
            const success = await ProductRepository.decrementStock(itm.productId, itm.variantId, itm.quantity, session);
            if (success) {
              decrementedItems.push(itm);
            } else {
              allStockDecremented = false;
              break;
            }
          }
        }

        if (!allStockDecremented) {
          for (const itm of decrementedItems) {
            await ProductRepository.incrementStock(itm.productId, itm.variantId, itm.quantity, session);
          }
          throw new AppError("Insufficient stock for one or more items", 400); // Throws out of transaction since it's COD, it won't have payment to refund
        }

        // Auto-confirm the order since there's no gateway involved
        await OrderRepository.updateStatus(orderIdStr, "confirmed", {}, session);
        
        for (const itm of orderItems) {
          await ProductRepository.incrementSalesCount(itm.productId, itm.quantity, session);
        }
        if (couponCode) {
          await CouponService.incrementUsage(couponCode, userId, session);
        }
        if (userId) {
          await CartService.clearCart(userId, session);
        }
        const confirmedOrderPayload = {
          _id: orderIdStr,
          orderNumber,
          items: orderItems,
          pricing,
          shippingAddress: shippingAddressSnapshot,
          paymentMethod,
          createdAt: (order as any)?.createdAt || new Date(),
        };
        const confirmedUser = effectiveUserId ? user : undefined;
        const emailTarget =
          resolvedCustomerEmail ||
          this.resolveOrderEmailRecipient(order, confirmedUser);
        postCommitConfirmations.push({ order: confirmedOrderPayload, user: confirmedUser, emailTarget });
      }

      if (gatewayOrderId) {
        await OrderRepository.updateStatus(orderIdStr, "pending_payment", {
          gatewayOrderId,
        }, session);
      }

      return { 
        orderId: orderIdStr, 
        gatewayOrderId: gatewayOrderId, 
        amount: gatewayAmount, 
        orderNumber,
        gatewayResponse,
        paymentMethod: actualGatewayType,
        ...(!userId
          ? { guestOrderToken: signGuestOrderToken(gatewayOrderId || orderNumber, guestEmail) }
          : {}),
      };
      });
    } catch (err: any) {
      if (idempotencyKey && err?.code === 11000) {
        const existingOrder = await OrderRepository.findByIdempotencyKey(idempotencyKey);
        if (existingOrder) {
          return {
            orderId: String((existingOrder as any)._id || existingOrder.id),
            gatewayOrderId: existingOrder.gatewayOrderId || "",
            amount: existingOrder.pricing.total,
            orderNumber: existingOrder.orderNumber,
            paymentMethod: existingOrder.paymentMethod,
            orderStatus: existingOrder.status,
            ...(!userId && !existingOrder.userId
              ? {
                  guestOrderToken: signGuestOrderToken(
                    existingOrder.gatewayOrderId || existingOrder.orderNumber,
                    (existingOrder as any).guestEmail || existingOrder.shippingAddress?.email
                  ),
                }
              : {}),
          };
        }
      }
      throw err;
    }

    for (const [to, subject, body] of postCommitEmails) {
      addEmailJob(to, subject, body);
    }
    for (const entry of postCommitConfirmations) {
      void this.dispatchOrderConfirmationEmail(entry.order, entry.user, entry.emailTarget).catch(() => {});
      void sendOrderConfirmedWhatsApp(entry.order, entry.user).catch(() => {});
      this.triggerEdgistifyAutoPush(String((entry.order as any)?._id || (entry.order as any)?.id || ""));
    }

    if (resultData) {
      try {
        const { adminEventHub } = await import("../../core/events/adminEventHub");
        adminEventHub.publish("ORDER_CREATED", {
          orderId: (resultData as any).orderId,
          orderNumber: (resultData as any).orderNumber,
          paymentMethod: (resultData as any).paymentMethod,
          amount: (resultData as any).amount,
        });
      } catch {}
    }

    return resultData;
  }

  private static async executeStockFailureAutoRefund(
    order: any,
    payment: any,
    gatewayPaymentId?: string,
    contextLabel = "OrderService"
  ): Promise<{ refunded: boolean; refundId?: string; errorMessage?: string }> {
    const orderIdStr = String(order?._id || order?.id || "");
    const paymentIdStr = String(payment?._id || payment?.id || "");
    const effectiveGatewayPaymentId = gatewayPaymentId || payment?.gatewayPaymentId;

    try {
      return await this.withPaymentRefundLock(paymentIdStr || orderIdStr, paymentIdStr || undefined, async () => {
        const freshPayment =
          (paymentIdStr && typeof PaymentRepository.findById === "function"
            ? await PaymentRepository.findById(paymentIdStr)
            : null) || payment;
        const freshPayStatus = String(freshPayment?.status || "").toLowerCase();
        if (["refunded", "partially_refunded"].includes(freshPayStatus)) {
          return {
            refunded: freshPayStatus === "refunded",
            errorMessage: `Payment already in ${freshPayment?.status || "refunded"} state`,
          };
        }

        const gateway = PaymentGatewayFactory.create(freshPayment.gateway);
        const refundResult = await gateway.initiateRefund({
          ...(freshPayment as unknown as IPayment),
          gatewayPaymentId: effectiveGatewayPaymentId,
        });

        if (refundResult?.success) {
          const refundId = refundResult.refundId || `auto_ref_${Date.now()}`;
          try {
            if (typeof PaymentRepository.addRefund === "function") {
              await PaymentRepository.addRefund(paymentIdStr, {
                refundId,
                amount: Number(freshPayment.amount) || 0,
                status: "processed",
                createdAt: new Date(),
              });
            }
            await PaymentRepository.atomicStatusTransition(
              paymentIdStr,
              "captured",
              "refunded",
              effectiveGatewayPaymentId ? { gatewayPaymentId: effectiveGatewayPaymentId } : {}
            );
            if (orderIdStr) {
              await OrderRepository.updateStatus(orderIdStr, "failed", {
                failureReason: `Insufficient stock after capture; automatic refund initiated (Ref: ${refundId})`,
              });
              if (typeof OrderRepository.addNote === "function") {
                await OrderRepository.addNote(orderIdStr, {
                  text: `Stock exhausted after payment capture. Automatic refund succeeded (Refund Ref: ${refundId}, Payment Ref: ${effectiveGatewayPaymentId || "N/A"}).`,
                  author: "system",
                  timestamp: new Date(),
                });
              }
            }
          } catch (persistErr: any) {
            logger.error(`[${contextLabel}] Refund succeeded (${refundId}) but failed persisting refund metadata: ${persistErr.message}`);
          }

          const emailTarget = this.resolveOrderEmailRecipient(order);
          if (emailTarget) {
            addEmailJob(
              emailTarget,
              `Automatic Refund Initiated — Order #${order?.orderNumber || orderIdStr}`,
              renderTransactionalNoticeEmail({
                title: "Automatic Refund Initiated",
                customerName: order?.shippingAddress?.fullName,
                tone: "warning",
                paragraphs: [
                  `Your payment of INR ${freshPayment.amount} for Order #${order?.orderNumber || orderIdStr} was received, however one or more items became unavailable.`,
                  `An automatic refund (Reference: ${refundId}) has been initiated and will be credited back to your original payment method within 1–5 business days.`,
                ],
                highlightBox: `Order: #${order?.orderNumber || orderIdStr} | Refund Reference: ${refundId}`,
              })
            );
          }

          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("ORDER_UPDATED", { orderId: orderIdStr });
          } catch {}

          logger.info(`[${contextLabel}] Initiated automatic refund (${refundId}) for payment ${paymentIdStr} due to insufficient stock.`);
          return { refunded: true, refundId };
        }

        const reason = refundResult?.message || "Gateway declined automatic refund request";
        throw new Error(reason);
      });
    } catch (err: any) {
      if (err instanceof ConflictError) {
        return { refunded: false, errorMessage: err.message };
      }
      const rawErrMsg = err?.message || "Unknown refund failure";
      const isHtmlOrJsonParseError =
        rawErrMsg.includes("Unexpected token") || rawErrMsg.includes("<!DOCTYPE");
      const supportErrMsg = isHtmlOrJsonParseError
        ? "Payment gateway returned an invalid response. Please process the refund manually from the gateway dashboard."
        : rawErrMsg;
      logger.error(
        `CRITICAL REFUND ALERT [${contextLabel}]: Stock exhausted after capture for order ${order?.orderNumber || orderIdStr} (Payment ${paymentIdStr}), automatic refund FAILED: ${rawErrMsg}`
      );
      try {
        if (orderIdStr) {
          await OrderRepository.updateStatus(orderIdStr, "failed", {
            failureReason: `URGENT MANUAL REFUND REQUIRED: Stock exhausted after payment capture; automatic refund failed (${supportErrMsg})`,
          });
          if (typeof OrderRepository.addNote === "function") {
            await OrderRepository.addNote(orderIdStr, {
              text: `Manual Refund Required: Payment of INR ${payment?.amount || 0} was captured (Ref: ${effectiveGatewayPaymentId || "N/A"}), but the item went out of stock. Automatic refund could not be completed (${supportErrMsg}).`,
              author: "system",
              timestamp: new Date(),
            });
          }
        }
        const emailTarget = this.resolveOrderEmailRecipient(order);
        if (emailTarget) {
          addEmailJob(
            emailTarget,
            `Order Stock Update & Refund Pending — Order #${order?.orderNumber || orderIdStr}`,
            renderTransactionalNoticeEmail({
              title: "Order Stock Update & Refund Pending",
              customerName: order?.shippingAddress?.fullName,
              tone: "warning",
              paragraphs: [
                `We received your payment of INR ${payment?.amount || 0} for Order #${order?.orderNumber || orderIdStr}, however one or more items went out of stock.`,
                `Our finance team has been alerted to process your refund manually within 1–5 business days.`,
              ],
              highlightBox: `Order Reference: #${order?.orderNumber || orderIdStr}`,
            })
          );
        }
        try {
          const { adminEventHub } = await import("../../core/events/adminEventHub");
          adminEventHub.publish("ORDER_UPDATED", { orderId: orderIdStr });
        } catch {}
      } catch (noteErr: any) {
        logger.error(`[${contextLabel}] Failed recording manual refund fallback note for ${orderIdStr}: ${noteErr?.message || noteErr}`);
      }

      return { refunded: false, errorMessage: supportErrMsg };
    }
  }

  static async verifyPayment(
    userId: string | undefined,
    gatewayOrderId: string,
    paymentId: string,
    signature: string,
    extraData?: { paymentData?: any; tezResponse?: any; utr?: string; guestToken?: string; requireCallerProof?: boolean }
  ) {
    let stockFailed = false;
    let paymentRecord: any = null;
    let verifiedOrderIdForEdgistify: string | undefined = undefined;
    let postCommitEmails: Array<[string, string, string]> = [];
    let verifyPostCommitConfirmation: { order: any; user: any } | null = null;
    await withTransactionSafe(async (session) => {
      stockFailed = false;
      verifiedOrderIdForEdgistify = undefined;
      postCommitEmails = [];
      verifyPostCommitConfirmation = null;
      const paymentByGateway =
        (await PaymentRepository.findByGatewayOrderId(gatewayOrderId, session)) ||
        (typeof PaymentRepository.findByGatewayPaymentId === "function"
          ? await PaymentRepository.findByGatewayPaymentId(gatewayOrderId, session)
          : null);
      const order =
        (await OrderRepository.findByGatewayOrderId(gatewayOrderId, session)) ||
        (paymentByGateway?.orderId ? await OrderRepository.findById(paymentByGateway.orderId, session) : null);
      if (!order) throw new AppError("Order not found", 404);

      // Strict ownership check (no bypassing registered-order ownership by omitting auth)
      if (order.userId) {
        if (userId) {
          if (String(order.userId) !== String(userId)) {
            throw new AppError("Order belongs to different user", 403);
          }
        } else if (extraData?.requireCallerProof) {
          throw new UnauthorizedError("Authentication required to verify this order");
        }
      } else if (extraData?.requireCallerProof || extraData?.guestToken !== undefined) {
        if (!verifyGuestOrderToken(extraData?.guestToken, order)) {
          throw new ForbiddenError("Valid guest order verification token is required");
        }
      }

      const orderIdStr = String((order as any)._id || order.id);
      const payment = paymentByGateway
        || (order.gatewayOrderId ? await PaymentRepository.findByGatewayOrderId(order.gatewayOrderId, session) : null)
        || (await PaymentRepository.findByOrderId(orderIdStr, session));
      if (!payment) throw new AppError("Payment record not found", 404);
      paymentRecord = payment;

      const gateway = PaymentGatewayFactory.create(payment.gateway);
      const verifyResult = await gateway.verifyPayment(payment as unknown as IPayment, {
        gatewayOrderId,
        paymentId,
        signature,
        paymentData: extraData?.paymentData,
        tezResponse: extraData?.tezResponse,
        utr: extraData?.utr || (signature && /^\d{12}$/.test(signature) ? signature : undefined),
      });

      if (!verifyResult.success) {
        throw new AppError(verifyResult.message || "Payment verification failed", 400);
      }

      if (payment.paymentPurpose === "exchange_fee") {
        await this.applyExchangeFeeCapture(
          order,
          payment,
          verifyResult.gatewayPaymentId || paymentId || gatewayOrderId,
          session
        );
        return;
      }

      if (order.status !== "confirmed") {
        const orderIdStr = String((order as any)._id || order.id);
        
        let allStockDecremented = true;
        const decrementedItems = [];
        if (order.items && order.items.length > 0) {
          for (const itm of order.items) {
            const success = await ProductRepository.decrementStock(itm.productId, itm.variantId, itm.quantity, session);
            if (success) {
              decrementedItems.push(itm);
            } else {
              allStockDecremented = false;
              break;
            }
          }
        }

        const paymentIdStr = String((payment as any)._id || payment.id);
        const fromVerifyStatuses = ["created", "pending", "failed"] as any;

        if (!allStockDecremented) {
          // Manual rollback of stock
          for (const itm of decrementedItems) {
            await ProductRepository.incrementStock(itm.productId, itm.variantId, itm.quantity, session);
          }

          const racedInsufficientStock = await PaymentRepository.atomicStatusTransition(
            paymentIdStr,
            fromVerifyStatuses,
            "captured",
            { gatewayPaymentId: verifyResult.gatewayPaymentId },
            session
          );
          if (racedInsufficientStock === null) {
            return;
          }

          await OrderRepository.updateStatus(orderIdStr, "failed", { paymentId, paymentSignature: signature }, session);
          stockFailed = true;
          return;
        }

        const transitionedPayment = await PaymentRepository.atomicStatusTransition(
          paymentIdStr,
          fromVerifyStatuses,
          "captured",
          { gatewayPaymentId: verifyResult.gatewayPaymentId },
          session
        );
        if (transitionedPayment === null) {
          for (const itm of decrementedItems) {
            await ProductRepository.incrementStock(itm.productId, itm.variantId, itm.quantity, session);
          }
          logger.info(`verifyPayment skipped duplicate confirmation because payment ${paymentIdStr} was already captured.`);
          return;
        }

        await OrderRepository.updateStatus(orderIdStr, "confirmed", { paymentId, paymentSignature: signature }, session);
        verifiedOrderIdForEdgistify = orderIdStr;
        
        for (const itm of order.items) {
          await ProductRepository.incrementSalesCount(itm.productId, itm.quantity, session);
        }

        if (order.pricing && order.pricing.couponCode) {
          await CouponService.incrementUsage(order.pricing.couponCode, order.userId, session);
        }
        if (order.userId) {
          await CartService.clearCart(order.userId, session);
        }

        const resolvedUser = order.userId ? await UserRepository.findById(order.userId) : null;
        verifyPostCommitConfirmation = { order, user: resolvedUser };
      }
    });

    for (const [to, subject, body] of postCommitEmails) {
      addEmailJob(to, subject, body);
    }

    if (verifyPostCommitConfirmation && !stockFailed) {
      const confirmation = verifyPostCommitConfirmation as { order: any; user: any };
      void this.dispatchOrderConfirmationEmail(confirmation.order, confirmation.user).catch(() => {});
      void sendOrderConfirmedWhatsApp(confirmation.order, confirmation.user).catch(() => {});
    }

    if (verifiedOrderIdForEdgistify && !stockFailed) {
      this.triggerEdgistifyAutoPush(verifiedOrderIdForEdgistify);
    }

    if (paymentRecord?.orderId) {
      try {
        const { adminEventHub } = await import("../../core/events/adminEventHub");
        adminEventHub.publish("ORDER_UPDATED", { orderId: String(paymentRecord.orderId) });
      } catch {}
    }

    if (stockFailed && paymentRecord) {
      // Initiate refund outside the transaction since it's an external API call
      await this.executeStockFailureAutoRefund(
        { ...(paymentRecord.order || {}), _id: paymentRecord.orderId, orderNumber: gatewayOrderId },
        paymentRecord,
        paymentId,
        "verifyPayment"
      );
      throw new AppError("Insufficient stock for one or more items. Your payment will be refunded.", 400);
    }
  }

  static async handleWebhook(rawBody: string, headers: any, gatewayType: string) {
    // Note: We now expect the gatewayRoute to pass the gatewayType explicitly (e.g. /webhooks/payu)
    if (!gatewayType || gatewayType === "unknown") throw new AppError("Unknown webhook source", 400);

    const gateway = PaymentGatewayFactory.create(gatewayType);
    const event = await gateway.handleWebhook(headers, rawBody);
    
    // Extract info specific to gateway
    let gatewayOrderId = event?.gatewayOrderId || "";
    let eventName = event?.event || "";
    let paymentEntity = event?.payload || null;

    if (!gatewayOrderId) {
      logger.warn(`Webhook received without gatewayOrderId for ${gatewayType}`);
      return { success: false, message: "Missing gatewayOrderId" };
    }

    // Security: Snapmint Checkout 3.0 callbacks lack an HMAC checksum, so never trust a claimed capture or refund without S2S verification
    if (gatewayType === "snapmint" && (eventName === "payment.captured" || eventName === "refund.processed")) {
      try {
        const liveStatus = await gateway.getPaymentStatus(gatewayOrderId);
        const s2sCheck = this.evaluateGatewaySyncResponse("snapmint", gatewayOrderId, liveStatus);
        if (eventName === "payment.captured") {
          if (s2sCheck.isSuccess) {
            if (s2sCheck.gatewayPaymentId && paymentEntity && !paymentEntity.id) {
              paymentEntity.id = s2sCheck.gatewayPaymentId;
            }
          } else if (s2sCheck.isPending || s2sCheck.isNotInitiated) {
            logger.info(`Snapmint webhook capture downgraded to pending after S2S check for ${gatewayOrderId}`);
            eventName = "payment.pending";
          } else {
            logger.error(
              `CRITICAL SECURITY ALERT: Unverified Snapmint capture webhook rejected against S2S status for ${gatewayOrderId}`
            );
            eventName = "payment.failed";
            if (paymentEntity) {
              paymentEntity.isCancelled = s2sCheck.isCancelled;
              paymentEntity.statusMessage = s2sCheck.failureReason || "Rejected by Snapmint S2S verification";
            }
          }
        } else if (eventName === "refund.processed") {
          const snapPayload = liveStatus?.data && typeof liveStatus.data === "object" ? liveStatus.data : liveStatus;
          const liveState = String(snapPayload?.order_status || snapPayload?.status || "").trim().toLowerCase();
          if (!liveState.includes("refund")) {
            logger.warn(`Ignoring unconfirmed Snapmint refund webhook for ${gatewayOrderId} (S2S state: ${liveState || "unknown"})`);
            return { success: false, message: "Unconfirmed Snapmint refund webhook" };
          }
        }
      } catch {
        if (eventName === "payment.captured") {
          eventName = "payment.pending";
        } else {
          return { success: false, message: "Unable to verify Snapmint refund against S2S API" };
        }
      }
    }

    let stockFailed = false;
    let paymentRecord: any = null;
    let finalOrderNumber = "";
    let finalOrderId = "";
    let guestOrderToken: string | undefined = undefined;
    let isExchangeFeePayment = false;
    let resolvedFailureReason = "";
    let isDuplicateEvent = false;
    let skippedReason = "";
    let webhookConfirmedOrderIdForEdgistify: string | undefined = undefined;
    let postCommitEmails: Array<[string, string, string]> = [];
    let postCommitDisputeAlert: { orderId: string; orderNumber: string; noteText: string; gateway: string } | null = null;
    let webhookPostCommitConfirmation: { order: any; user: any } | null = null;

    await withTransactionSafe(async (session) => {
      stockFailed = false;
      webhookConfirmedOrderIdForEdgistify = undefined;
      postCommitEmails = [];
      postCommitDisputeAlert = null;
      webhookPostCommitConfirmation = null;
      const paymentByGateway =
        (await PaymentRepository.findByGatewayOrderId(gatewayOrderId, session)) ||
        (typeof PaymentRepository.findByGatewayPaymentId === "function"
          ? await PaymentRepository.findByGatewayPaymentId(gatewayOrderId, session)
          : null);
      const order =
        (await OrderRepository.findByGatewayOrderId(gatewayOrderId, session)) ||
        (paymentByGateway?.orderId ? await OrderRepository.findById(paymentByGateway.orderId, session) : null);

        if (!order) {
          logger.warn(`Order not found for Gateway Order ID: ${gatewayOrderId}`);
          return;
        }

        finalOrderNumber = order.orderNumber;
        finalOrderId = String((order as any)._id || order.id);
        if (!order.userId) {
          try {
            const guestEmail = (order as any).guestEmail || order.shippingAddress?.email || (order as any).customerEmail || "";
            guestOrderToken = signGuestOrderToken(finalOrderNumber || gatewayOrderId, guestEmail);
          } catch {}
        }

        let payment = paymentByGateway;
        if (!payment) {
          payment = await PaymentRepository.findByOrderId(finalOrderId, session);
        }
        if (!payment) {
          logger.warn(`Payment not found for Gateway Order ID: ${gatewayOrderId}`);
          return;
        }
        paymentRecord = payment;
        isExchangeFeePayment = payment.paymentPurpose === "exchange_fee";

        const orderIdStr = String((order as any)._id || order.id);
        const paymentIdStr = String((payment as any)._id || payment.id);
        const eventId = headers["x-payu-event-id"] || headers["x-ccavenue-event-id"] || event?.id;

        if (eventId) {
          if (typeof PaymentRepository.claimWebhookEvent === "function") {
            const claimed = await PaymentRepository.claimWebhookEvent(paymentIdStr, eventId, session);
            if (claimed === false) {
              isDuplicateEvent = true;
              logger.info(`Webhook event ${eventId} already processed for payment ${paymentIdStr}`);
              return;
            }
          } else {
            const alreadyProcessed = await PaymentRepository.hasProcessedEvent(paymentIdStr, eventId);
            if (alreadyProcessed) {
              isDuplicateEvent = true;
              logger.info(`Webhook event ${eventId} already processed for payment ${paymentIdStr}`);
              return;
            }
            await PaymentRepository.addWebhookEvent(paymentIdStr, eventId, session);
          }
        }

        if (isExchangeFeePayment) {
          if (eventName === "payment.captured") {
            if (paymentEntity?.amount !== undefined && paymentEntity.amount !== null) {
              const receivedAmountPaise = Math.round(Number(paymentEntity.amount) * 100);
              const expectedAmountPaise = Math.round(Number(payment.amount) * 100);
              if (Number.isNaN(receivedAmountPaise) || receivedAmountPaise < expectedAmountPaise) {
                logger.error(
                  `CRITICAL SECURITY ALERT: Exchange fee amount tampering detected for order ${orderIdStr}! Expected ₹${payment.amount}, received ₹${paymentEntity.amount}`
                );
                await PaymentRepository.atomicStatusTransition(
                  paymentIdStr,
                  ["created", "pending"],
                  "failed",
                  {},
                  session
                );
                return;
              }
            }
            await this.applyExchangeFeeCapture(
              order,
              payment,
              paymentEntity?.id || gatewayOrderId,
              session
            );
          } else if (eventName === "payment.pending") {
            await PaymentRepository.atomicStatusTransition(
              paymentIdStr,
              "created",
              "pending",
              { ...(paymentEntity?.id ? { gatewayPaymentId: paymentEntity.id } : {}) },
              session
            );
          } else if (eventName === "payment.failed") {
            await PaymentRepository.atomicStatusTransition(
              paymentIdStr,
              ["created", "pending"],
              "failed",
              {},
              session
            );
          }
          return;
        }

        if (eventName === "payment.captured") {
          if (["confirmed", "processing", "packed", "shipped", "delivered"].includes(order.status)) return;

          // CRITICAL SECURITY: Verify payment amount matches order payment record amount
          if (paymentEntity?.amount !== undefined && paymentEntity.amount !== null) {
            const receivedAmountPaise = Math.round(Number(paymentEntity.amount) * 100);
            const expectedAmountPaise = Math.round(Number(payment.amount) * 100);
            if (Number.isNaN(receivedAmountPaise) || receivedAmountPaise < expectedAmountPaise) {
              logger.error(
                `CRITICAL SECURITY ALERT: Payment amount tampering detected for order ${orderIdStr}! Expected ₹${payment.amount}, received ₹${paymentEntity.amount}`
              );
              await OrderRepository.updateStatus(orderIdStr, "failed", {
                failureReason: `Amount tampering detected: expected ₹${payment.amount}, received ₹${paymentEntity.amount}`
              }, session);
              await PaymentRepository.atomicStatusTransition(
                paymentIdStr,
                ["created", "pending"],
                "failed",
                {},
                session
              );
              return;
            }
          }
          
          let allStockDecremented = true;
          const decrementedItems = [];
          if (order.items && order.items.length > 0) {
            for (const itm of order.items) {
              const success = await ProductRepository.decrementStock(itm.productId, itm.variantId, itm.quantity, session);
              if (success) {
                decrementedItems.push(itm);
              } else {
                allStockDecremented = false;
                break;
              }
            }
          }

          const fromCaptureStatuses = payment.status === "failed" ? ["created", "pending", "failed"] as any : ["created", "pending"] as any;

          if (!allStockDecremented) {
            for (const itm of decrementedItems) {
              await ProductRepository.incrementStock(itm.productId, itm.variantId, itm.quantity, session);
            }

            const racedInsufficientStock = await PaymentRepository.atomicStatusTransition(
              paymentIdStr,
              fromCaptureStatuses,
              "captured",
              { gatewayPaymentId: paymentEntity?.id },
              session
            );
            if (racedInsufficientStock === null) {
              return;
            }

            await OrderRepository.updateStatus(orderIdStr, "failed", { paymentId: paymentEntity?.id }, session);
            stockFailed = true;
            return;
          }

          // Atomic guard prevents duplicate stock/coupon/email side effects if concurrent webhook/sync-payment already captured payment
          const transitionedPayment = await PaymentRepository.atomicStatusTransition(
            paymentIdStr,
            fromCaptureStatuses,
            "captured",
            { gatewayPaymentId: paymentEntity?.id },
            session
          );
          if (transitionedPayment === null) {
            for (const itm of decrementedItems) {
              await ProductRepository.incrementStock(itm.productId, itm.variantId, itm.quantity, session);
            }
            logger.info(`Webhook skipped duplicate side effects for order ${orderIdStr} (already captured concurrently).`);
            return;
          }

          await OrderRepository.updateStatus(orderIdStr, "confirmed", { paymentId: paymentEntity?.id }, session);
          webhookConfirmedOrderIdForEdgistify = orderIdStr;
          
          for (const itm of order.items) {
            await ProductRepository.incrementSalesCount(itm.productId, itm.quantity, session);
          }

          if (order.pricing && order.pricing.couponCode) {
            await CouponService.incrementUsage(order.pricing.couponCode, order.userId, session);
          }
          if (order.userId) {
            await CartService.clearCart(order.userId, session);
          }

          const resolvedUser = order.userId ? await UserRepository.findById(order.userId) : null;
          webhookPostCommitConfirmation = { order, user: resolvedUser };
          logger.info(`Webhook successfully processed order ${orderIdStr}`);
        } 
        else if (eventName === "payment.pending") {
          // Keep order in pending_payment and do not fire a premature failure email while bank settles
          await PaymentRepository.atomicStatusTransition(
            paymentIdStr,
            "created",
            "pending",
            { ...(paymentEntity?.id ? { gatewayPaymentId: paymentEntity.id } : {}) },
            session
          );
          logger.info(`Webhook recorded pending payment confirmation for order ${orderIdStr}`);
        }
        else if (eventName === "payment.failed") {
          const isCancelledExit = Boolean(event?.payload?.isCancelled);
          const failureReason =
            this.formatGatewayFailureReason({
              gatewayLabel: gatewayType.toUpperCase(),
              isCancelled: isCancelledExit,
              gatewayErrMsg: event?.payload?.statusMessage || event?.payload?.error_Message,
              rawSubStatus: event?.payload?.unmappedStatus || event?.payload?.reason || event?.payload?.status,
            }) ||
            (isCancelledExit
              ? "Payment cancelled or exited by customer before completion"
              : event?.payload?.status
              ? `Payment failed: ${event.payload.status}`
              : "Payment declined or cancelled by customer at gateway");
          resolvedFailureReason = failureReason;
          if (order.status !== "pending_payment") {
            skippedReason = order.failureReason || `Order already in '${order.status}' status`;
            return;
          }
          await OrderRepository.updateStatus(orderIdStr, "failed", { failureReason }, session);
          await PaymentRepository.atomicStatusTransition(paymentIdStr, ["created", "pending"], "failed", {}, session);
          
          if (!isCancelledExit) {
            const resolvedFailUser = order.userId ? await UserRepository.findById(order.userId) : null;
            void this.dispatchPaymentFailedEmailOnce(order, failureReason, resolvedFailUser).catch(() => {});
            void this.dispatchPaymentFailedWhatsAppOnce(order, failureReason, resolvedFailUser).catch(() => {});
          }
          logger.info(`Webhook processed ${isCancelledExit ? "cancellation" : "failure"} for order ${orderIdStr}: ${failureReason}`);
        }
        else if (eventName === "refund.processed") {
          const parsedRefundAmt = Number(paymentEntity?.amount);
          const refundAmount = Number.isFinite(parsedRefundAmt) && parsedRefundAmt > 0 ? parsedRefundAmt : (Number(payment.amount) || 0);
          const refundRefId = String(paymentEntity?.refundId || paymentEntity?.bankArn || paymentEntity?.id || eventId || `wh_ref_${Date.now()}`);
          const existingRefunds: any[] = Array.isArray(payment.refunds) ? payment.refunds : [];
          const alreadyLoggedRefund = existingRefunds.some((r: any) => String(r?.refundId || "") === refundRefId);
          const refundedSoFar = existingRefunds.reduce((sum: number, r: any) => sum + (Number(r?.amount) || 0), 0);
          const paymentTotal = Number(payment.amount) || refundAmount;
          const remainingRefundable = Math.max(0, Math.round((paymentTotal - refundedSoFar) * 100) / 100);
          const effectiveRefundAmount = remainingRefundable > 0 ? Math.min(refundAmount, remainingRefundable) : 0;
          const newTotalRefunded = refundedSoFar + (alreadyLoggedRefund ? 0 : effectiveRefundAmount);
          const isFullRefund = paymentTotal > 0 ? newTotalRefunded + 0.01 >= paymentTotal : true;

          // Never double-record a refund entry if the full amount was already recorded via API refund
          if (!alreadyLoggedRefund && effectiveRefundAmount > 0 && typeof PaymentRepository.addRefund === "function") {
            await PaymentRepository.addRefund(
              paymentIdStr,
              {
                refundId: refundRefId,
                amount: effectiveRefundAmount,
                status: "processed",
                createdAt: new Date(),
              },
              session
            );
          }

          await PaymentRepository.atomicStatusTransition(
            paymentIdStr,
            ["captured", "partially_refunded"],
            isFullRefund ? "refunded" : "partially_refunded",
            {},
            session
          );

          if (isFullRefund && order.status !== "refunded" && order.status !== "cancelled") {
            if (["confirmed", "processing", "packed"].includes(order.status)) {
              for (const itm of order.items || []) {
                await ProductRepository.incrementStock(itm.productId, itm.variantId, itm.quantity, session);
                await ProductRepository.decrementSalesCount(itm.productId, itm.quantity, session);
              }
            }
            await OrderRepository.updateStatus(orderIdStr, "refunded", null, session);
          }

          if (!alreadyLoggedRefund && effectiveRefundAmount > 0) {
            if (typeof OrderRepository.addNote === "function") {
              await OrderRepository.addNote(
                orderIdStr,
                {
                  text: `${isFullRefund ? "Full" : "Partial"} refund confirmed by ${gatewayType.toUpperCase()} webhook (Ref: ${refundRefId}, Amount: INR ${effectiveRefundAmount}).`,
                  author: "system",
                  timestamp: new Date(),
                },
                session
              );
            }

            if (order.userId) {
              const user = await UserRepository.findById(order.userId);
              const targetEmail = user?.email || extractValidCustomerEmail(order);
              if (targetEmail) {
                postCommitEmails.push([targetEmail, "Refund Processed", `Your refund of INR ${effectiveRefundAmount} has been processed (Ref: ${refundRefId}).`]);
              }
            } else {
              const targetEmail = extractValidCustomerEmail(order);
              if (targetEmail) {
                postCommitEmails.push([targetEmail, "Refund Processed", `Your refund of INR ${effectiveRefundAmount} has been processed (Ref: ${refundRefId}).`]);
              }
            }
          }
          logger.info(`Webhook processed ${isFullRefund ? "full" : "partial"} refund for order ${orderIdStr}`);
          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("ORDER_UPDATED", { orderId: orderIdStr });
          } catch {}
        }
        else if (eventName === "refund.failed") {
          const failedRefId = String(paymentEntity?.refundId || paymentEntity?.id || eventId || "N/A");
          const failedAmt = paymentEntity?.amount ? Number(paymentEntity.amount) : (Number(payment.amount) || 0);
          const failMsg = String(paymentEntity?.error_Message || paymentEntity?.statusMessage || "Refund failed at payment gateway");
          const noteText = `[REFUND FAILED ALERT] ${gatewayType.toUpperCase()} Refund Ref: ${failedRefId} | Amount: INR ${failedAmt} | Reason: ${failMsg}`;
          if (typeof OrderRepository.addNote === "function") {
            await OrderRepository.addNote(
              orderIdStr,
              { text: noteText, author: "system", timestamp: new Date() },
              session
            );
          }
          logger.error(`Webhook reported failed refund for order ${orderIdStr}: ${noteText}`);
          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("ORDER_UPDATED", { orderId: orderIdStr });
          } catch {}
        }
        else if (eventName === "payment.disputed") {
          const cbId = String(paymentEntity?.disputeId || paymentEntity?.id || eventId || "N/A");
          const cbStatus = String(paymentEntity?.disputeStatus || paymentEntity?.status || "Open");
          const cbReason = String(paymentEntity?.reasonCode || paymentEntity?.statusMessage || "Bank/Cardholder Dispute");
          const cbAmount = paymentEntity?.amount ? Number(paymentEntity.amount) : (Number(payment.amount) || 0);
          const dueDate = String(paymentEntity?.dueDate || "Review urgently (RBI URCS 15-day TAT)");
          const noteText = `[CHARGEBACK / DISPUTE ALERT] ${gatewayType.toUpperCase()} Dispute ID: ${cbId} | Status: ${cbStatus} | Disputed Amount: INR ${cbAmount} | Reason: ${cbReason} | Due: ${dueDate}`;

          if (typeof OrderRepository.addNote === "function") {
            await OrderRepository.addNote(
              orderIdStr,
              { text: noteText, author: "system", timestamp: new Date() },
              session
            );
          }
          postCommitDisputeAlert = {
            orderId: orderIdStr,
            orderNumber: finalOrderNumber || gatewayOrderId,
            noteText,
            gateway: gatewayType,
          };
          logger.warn(`Dispute/chargeback webhook recorded for order ${orderIdStr}: ${noteText}`);
        }
      });

    for (const [to, subject, body] of postCommitEmails) {
      addEmailJob(to, subject, body);
    }

    if (webhookPostCommitConfirmation && !stockFailed) {
      const confirmation = webhookPostCommitConfirmation as { order: any; user: any };
      await this.dispatchOrderConfirmationEmail(confirmation.order, confirmation.user).catch(() => {});
      void sendOrderConfirmedWhatsApp(confirmation.order, confirmation.user).catch(() => {});
    }

    if (webhookConfirmedOrderIdForEdgistify && !stockFailed) {
      this.triggerEdgistifyAutoPush(webhookConfirmedOrderIdForEdgistify);
    }

    if (postCommitDisputeAlert) {
      const disputeAlert = postCommitDisputeAlert as { orderId: string; orderNumber: string; noteText: string; gateway: string };
      try {
        const { adminEventHub } = await import("../../core/events/adminEventHub");
        adminEventHub.publish("PAYMENT_DISPUTE", {
          orderId: disputeAlert.orderId,
          orderNumber: disputeAlert.orderNumber,
          gateway: disputeAlert.gateway,
          message: disputeAlert.noteText,
        });
      } catch {}
    }

    if (stockFailed && paymentRecord) {
      await this.executeStockFailureAutoRefund(
        { _id: finalOrderId, orderNumber: finalOrderNumber },
        paymentRecord,
        paymentEntity?.id,
        "handleWebhook"
      );
    }

    const resolvedGatewayStatus = paymentEntity?.status ? String(paymentEntity.status) : undefined;
    const resolvedUnmappedStatus = paymentEntity?.unmappedStatus ? String(paymentEntity.unmappedStatus) : undefined;
    const rawFallbackErr = String(paymentEntity?.statusMessage || paymentEntity?.error_Message || "").trim();
    const safeFallbackErr =
      rawFallbackErr && rawFallbackErr.toLowerCase() !== "no error" ? rawFallbackErr : "";
    const effectiveFailureReason =
      resolvedFailureReason ||
      safeFallbackErr ||
      undefined;

    return {
      success: eventName === "payment.captured" && !stockFailed,
      isPending: eventName === "payment.pending",
      isCancelled: Boolean(paymentEntity?.isCancelled),
      isDuplicate: isDuplicateEvent,
      isExchangeFee: isExchangeFeePayment,
      orderNumber: finalOrderNumber || gatewayOrderId,
      orderId: finalOrderId || gatewayOrderId,
      ...(guestOrderToken ? { guestOrderToken } : {}),
      eventName,
      ...(resolvedGatewayStatus ? { gatewayStatus: resolvedGatewayStatus } : {}),
      ...(resolvedUnmappedStatus ? { unmappedStatus: resolvedUnmappedStatus } : {}),
      ...(effectiveFailureReason ? { failureReason: effectiveFailureReason } : {}),
      ...(skippedReason ? { skippedReason } : {}),
      message: isDuplicateEvent
        ? "Duplicate webhook event skipped (already processed)"
        : eventName === "payment.captured"
        ? stockFailed
          ? "Insufficient stock"
          : "Payment captured"
        : eventName === "payment.pending"
        ? "Payment pending bank confirmation"
        : eventName === "payment.failed"
        ? effectiveFailureReason ||
          (paymentEntity?.isCancelled ? "Payment cancelled by customer at gateway" : "Payment failed at gateway")
        : `Webhook event: ${eventName}`,
    };
  }


  /**
   * Formats a human-readable gateway decline or cancellation reason while discarding placeholder values like "NO ERROR".
   */
  private static formatGatewayFailureReason(opts: {
    gatewayLabel: string;
    isCancelled: boolean;
    gatewayErrMsg?: string;
    rawSubStatus?: string;
  }): string | undefined {
    const cleanSub = String(opts.rawSubStatus || "").trim();
    const rawErr = String(opts.gatewayErrMsg || "").trim();
    const errLower = rawErr.toLowerCase();
    const cleanErr =
      rawErr && errLower !== "no error" && errLower !== "-" && errLower !== "--" ? rawErr : "";

    if (cleanErr) {
      if (cleanErr.toLowerCase().startsWith(opts.gatewayLabel.toLowerCase())) {
        return cleanErr;
      }
      return cleanSub ? `${opts.gatewayLabel} (${cleanSub}): ${cleanErr}` : `${opts.gatewayLabel}: ${cleanErr}`;
    }

    if (opts.isCancelled) {
      if (cleanSub.toLowerCase() === "bounced") {
        return `${opts.gatewayLabel} (bounced): Customer exited checkout before completing payment`;
      }
      return cleanSub
        ? `${opts.gatewayLabel} (${cleanSub}): Payment cancelled or exited by customer before completion`
        : `${opts.gatewayLabel}: Payment cancelled or exited by customer before completion`;
    }

    return undefined;
  }

  private static evaluateGatewaySyncResponse(gateway: string, gatewayOrderId: string, liveStatus: any, expectedAmount?: number) {
    let isSuccess = false;
    let isPending = false;
    let isCancelled = false;
    let isNotInitiated = false;
    let gatewayPaymentId = "";
    let failureReason: string | undefined = undefined;

    if (gateway === "payu") {
      const payuMsgLower = String(liveStatus?.msg || "").trim().toLowerCase();
      if (
        !liveStatus ||
        (liveStatus?.status === 0 &&
          !liveStatus?.transaction_details &&
          !payuMsgLower.includes("not found"))
      ) {
        isPending = true;
      } else {
        const rawTransObj = liveStatus?.transaction_details?.[gatewayOrderId];
        const transObj = typeof rawTransObj === "object" && rawTransObj !== null ? rawTransObj : null;

        if (!transObj) {
          // PayU returns "Not Found" when customer left PayU / pressed Back without initiating a transaction
          isNotInitiated = true;
        } else {
          const rawStatus = String(transObj?.status || "").trim().toLowerCase();
          const unmappedDisplay = String(transObj?.unmappedstatus || "").trim();
          const rawUnmapped = unmappedDisplay.toLowerCase();
          const primaryErr = String(transObj?.error_Message || "").trim();
          const secondaryErr = String(transObj?.field9 || "").trim();
          const pickValidPayuErr = (val: string) => {
            const lower = val.toLowerCase();
            return val && lower !== "no error" && lower !== "-" && lower !== "--" ? val : "";
          };
          const errMsg = pickValidPayuErr(primaryErr) || pickValidPayuErr(secondaryErr);
          const errLower = errMsg.toLowerCase();

          const pendingSet = new Set(["pending", "in progress", "in_progress", "auth"]);
          const cancelledUnmappedSet = new Set([
            "usercancelled",
            "user_cancelled",
            "user cancelled",
            "cancelled",
            "canceled",
            "cancel",
            "dropped",
            "bounced",
            "abandoned",
            "auto_cancelled",
          ]);
          isSuccess = rawStatus === "success" || rawUnmapped === "captured";
          isCancelled =
            !isSuccess &&
            (cancelledUnmappedSet.has(rawUnmapped) ||
              rawUnmapped.includes("cancel") ||
              rawStatus === "cancel" ||
              rawStatus === "cancelled" ||
              rawStatus === "canceled" ||
              rawStatus === "dropped" ||
              rawStatus === "bounced" ||
              rawStatus === "aborted" ||
              errLower.includes("cancel") ||
              errLower.includes("dropped") ||
              errLower.includes("abandoned"));
          const hasPaymentInstrument = Boolean(
            String(transObj?.mode || "").trim() ||
              String(transObj?.PG_TYPE || "").trim() ||
              String(transObj?.bank_ref_num || "").trim()
          );
          isNotInitiated =
            !isSuccess &&
            !isCancelled &&
            (rawUnmapped === "initiated" ||
              (rawStatus === "pending" && !rawUnmapped && !hasPaymentInstrument));
          isPending =
            !isSuccess &&
            !isCancelled &&
            !isNotInitiated &&
            (rawStatus === "pending" || pendingSet.has(rawUnmapped));
          gatewayPaymentId = transObj?.mihpayid || "";

          if (isSuccess && expectedAmount && transObj?.amt !== undefined && transObj?.amt !== "") {
            const paidAmt = parseFloat(String(transObj.amt));
            if (!isNaN(paidAmt) && Math.round(paidAmt * 100) < Math.round(expectedAmount * 100)) {
              logger.error(`PayU sync amount mismatch for ${gatewayOrderId}: expected ${expectedAmount}, got ${paidAmt}`);
              isSuccess = false;
              isPending = false;
              failureReason = "Amount mismatch detected";
            }
          }
          if (!isSuccess && !isPending && !isNotInitiated && !failureReason) {
            failureReason = this.formatGatewayFailureReason({
              gatewayLabel: "PayU",
              isCancelled,
              gatewayErrMsg: errMsg,
              rawSubStatus: unmappedDisplay || rawStatus,
            });
          }
        }
      }
    } else if (gateway === "ccavenue") {
      const ccPayload =
        liveStatus?.Order_Status_Result && typeof liveStatus.Order_Status_Result === "object"
          ? liveStatus.Order_Status_Result
          : liveStatus;
      const ccRawOrderStatus = String(ccPayload?.order_status || "").trim().toLowerCase();
      const ccApiInternalStatus = String(ccPayload?.status ?? "").trim();
      const ccErrCode = String(ccPayload?.error_code || liveStatus?.error_code || "").trim();
      const ccStatus = ccRawOrderStatus || (ccApiInternalStatus === "1" ? "unknown" : ccApiInternalStatus.toLowerCase());
      const ccErrMsg = String(
        ccPayload?.status_message || ccPayload?.order_bank_response || ccPayload?.error_desc || liveStatus?.status_message || ""
      ).trim();
      const ccErrLower = ccErrMsg.toLowerCase();

      isSuccess =
        ccStatus === "success" ||
        ccStatus === "successful" ||
        ccStatus === "shipped" ||
        ccStatus === "captured";
      isNotInitiated =
        !isSuccess &&
        (ccStatus === "not_initiated" ||
          ccStatus === "initiated" ||
          (ccStatus === "unknown" &&
            (ccErrCode === "51313" ||
              ccErrCode === "51308" ||
              ccErrLower.includes("not found") ||
              ccErrLower.includes("invalid order") ||
              ccErrLower.includes("no record") ||
              ccErrLower.includes("does not exist"))));
      isCancelled =
        !isSuccess &&
        !isNotInitiated &&
        (ccStatus === "aborted" ||
          ccStatus === "cancelled" ||
          ccStatus === "canceled" ||
          ccStatus === "cancel" ||
          ccStatus === "auto-cancelled" ||
          ccStatus === "dropped" ||
          ccStatus === "user cancelled");
      isPending =
        !isSuccess &&
        !isNotInitiated &&
        !isCancelled &&
        (!ccStatus ||
          ccStatus === "awaited" ||
          ccStatus === "pending" ||
          ccStatus === "timeout" ||
          ccStatus === "unknown" ||
          ccStatus === "network_error");
      gatewayPaymentId = String(ccPayload?.tracking_id || ccPayload?.reference_no || "");

      const ccAmtRaw = ccPayload?.order_amt ?? ccPayload?.amount;
      if (isSuccess && expectedAmount && ccAmtRaw !== undefined && ccAmtRaw !== "") {
        const paidAmt = parseFloat(String(ccAmtRaw));
        if (!isNaN(paidAmt) && Math.round(paidAmt * 100) < Math.round(expectedAmount * 100)) {
          logger.error(`CCAvenue sync amount mismatch for ${gatewayOrderId}: expected ${expectedAmount}, got ${paidAmt}`);
          isSuccess = false;
          isPending = false;
          failureReason = "Amount mismatch detected";
        }
      }
      if (!isSuccess && !isPending && !isNotInitiated && !failureReason) {
        failureReason = this.formatGatewayFailureReason({
          gatewayLabel: "CCAvenue",
          isCancelled,
          gatewayErrMsg: ccErrMsg,
          rawSubStatus: ccPayload?.order_status || ccStatus,
        });
      }
    } else if (gateway === "snapmint") {
      const snapPayload =
        liveStatus?.data && typeof liveStatus.data === "object" ? liveStatus.data : liveStatus;
      const snapStatus = String(
        snapPayload?.order_status || snapPayload?.status || snapPayload?.payment_status || ""
      )
        .trim()
        .toLowerCase();
      const snapErrMsg = String(snapPayload?.message || snapPayload?.error || "").trim();
      const snapCode = String(snapPayload?.code || "").trim().toUpperCase();

      isSuccess =
        snapStatus === "success" ||
        snapStatus === "completed" ||
        snapStatus === "authorized" ||
        snapStatus === "captured" ||
        snapStatus === "settled";
      isNotInitiated =
        !isSuccess &&
        (snapStatus === "not_initiated" ||
          snapStatus === "not_found" ||
          snapStatus === "initiated" ||
          snapStatus === "pending_status" ||
          snapCode === "SNM0002");
      isCancelled =
        !isSuccess &&
        !isNotInitiated &&
        (snapStatus === "cancelled" ||
          snapStatus === "canceled" ||
          snapStatus === "voided" ||
          snapStatus === "aborted" ||
          snapStatus === "dropped" ||
          snapStatus === "abandoned" ||
          snapStatus === "expired" ||
          snapStatus === "user_cancelled");
      isPending =
        !isSuccess &&
        !isNotInitiated &&
        !isCancelled &&
        (!snapStatus ||
          snapStatus === "pending" ||
          snapStatus === "in_progress" ||
          snapStatus === "in progress" ||
          snapStatus === "processing" ||
          snapStatus === "awaited" ||
          snapStatus === "unknown" ||
          snapStatus === "network_error" ||
          snapCode === "SNM0001" ||
          snapCode === "SNM0100");
      gatewayPaymentId = String(
        snapPayload?.snapmint_id ?? snapPayload?.id ?? snapPayload?.payment_id ?? snapPayload?.token ?? ""
      );

      const snapAmtRaw = snapPayload?.orderValue ?? snapPayload?.order_value ?? snapPayload?.amount;
      if (isSuccess && expectedAmount && snapAmtRaw !== undefined && snapAmtRaw !== "") {
        const paidAmt = parseFloat(String(snapAmtRaw));
        if (!isNaN(paidAmt) && Math.round(paidAmt * 100) < Math.round(expectedAmount * 100)) {
          logger.error(`Snapmint sync amount mismatch for ${gatewayOrderId}: expected ${expectedAmount}, got ${paidAmt}`);
          isSuccess = false;
          isPending = false;
          failureReason = "Amount mismatch detected";
        }
      }
      if (!isSuccess && !isPending && !isNotInitiated && !failureReason) {
        failureReason = this.formatGatewayFailureReason({
          gatewayLabel: "Snapmint",
          isCancelled,
          gatewayErrMsg: snapErrMsg,
          rawSubStatus: snapStatus,
        });
      }
    } else if (gateway === "upi" || gateway === "gpay") {
      const upiStatus = String(liveStatus?.status || "").trim().toUpperCase();
      isSuccess = upiStatus === "SUCCESS" || liveStatus?.isSuccess === true;
      isNotInitiated = !isSuccess && (upiStatus === "CREATED" || upiStatus === "NOT_FOUND");
      isPending = !isSuccess && !isNotInitiated && upiStatus === "PENDING";
      gatewayPaymentId = liveStatus?.gatewayPaymentId || "";
    }

    const gatewayStatus = isSuccess
      ? "confirmed"
      : isPending
      ? "pending"
      : isCancelled
      ? "cancelled"
      : isNotInitiated
      ? "not_initiated"
      : "failed";

    return { isSuccess, isPending, isCancelled, isNotInitiated, gatewayPaymentId, failureReason, gatewayStatus };
  }

  private static buildConfirmedOrderAnalyticsSummary(order: any) {
    const items = Array.isArray(order?.items)
      ? order.items
          .map((it: any) => ({
            id: String(it?.productId || ""),
            sku: String(it?.sku || it?.variantId || it?.productId || "").trim() || undefined,
            name: String(it?.name || "Product"),
            price: Number(it?.unitPrice ?? it?.price ?? 0),
            quantity: Math.max(1, Number(it?.quantity) || 1),
          }))
          .filter((it: any) => Boolean(it.sku || it.id))
      : [];
    return {
      orderNumber: String(order?.orderNumber || ""),
      pricing: {
        total: Number(order?.pricing?.total ?? 0),
        tax: Number(order?.pricing?.tax ?? 0),
        shipping: Number(order?.pricing?.shipping ?? 0),
        ...(order?.pricing?.couponCode ? { couponCode: String(order.pricing.couponCode) } : {}),
      },
      items,
    };
  }

  /**
   * Returns a privacy-safe, non-PII retry order summary (items, quantities, pricing, status)
   * for checkout retry links opened in fresh browsers/WebViews (e.g. WhatsApp/Email) without forced login.
   * Requires either a valid signed retryToken, valid guestOrderToken, or authenticated ownership.
   */
  static async getRetryOrderSummary(
    orderIdOrNumber: string,
    options?: { userId?: string; retryToken?: string; guestToken?: string }
  ) {
    // Call findById first so OrderRepository.populateItemImages populates any missing item images/slugs
    let order = await OrderRepository.findById(orderIdOrNumber);
    if (!order) {
      const byGw = await OrderRepository.findByGatewayOrderId(orderIdOrNumber);
      if (byGw) {
        order = (await OrderRepository.findById(String((byGw as any)._id || byGw.orderNumber || orderIdOrNumber))) || byGw;
      }
    }

    if (!order) {
      throw new NotFoundError("Order");
    }

    const hasValidRetryToken = verifyOrderRetryToken(options?.retryToken, order);
    const hasValidGuestToken = verifyGuestOrderToken(options?.guestToken, order);
    let isOwner = false;

    if (options?.userId) {
      if (order.userId && String(order.userId) === String(options.userId)) {
        isOwner = true;
      } else if (!order.userId) {
        const caller = await UserRepository.findById(options.userId).catch(() => null);
        const callerEmail = String(caller?.email || "").trim().toLowerCase();
        const orderEmail = this.resolveOrderEmailRecipient(order)?.toLowerCase() || "";
        if (callerEmail && orderEmail && callerEmail === orderEmail) {
          isOwner = true;
        }
      }
    }

    if (!hasValidRetryToken && !hasValidGuestToken && !isOwner) {
      throw new ForbiddenError("Valid retry link or sign-in is required to view this order");
    }

    // Enrich items with live catalog stock, price changes, and variant attributes (non-PII)
    const rawItems = Array.isArray(order.items) ? order.items : [];
    const uniquePids = Array.from(
      new Set(rawItems.map((it: any) => String(it?.productId || "")).filter(Boolean))
    );
    const liveProductMap = new Map<string, any>();
    await Promise.all(
      uniquePids.map(async (pid) => {
        try {
          const prod =
            typeof ProductRepository.findById === "function"
              ? await ProductRepository.findById(pid)
              : null;
          if (prod) liveProductMap.set(pid, prod);
        } catch {
          // Non-fatal: fall back to order item snapshot
        }
      })
    );

    const items = await Promise.all(
      rawItems.map(async (it: any) => {
        const productId = String(it?.productId || "");
        const variantId = it?.variantId ? String(it.variantId) : undefined;
        const oldUnitPrice = Number(it?.unitPrice ?? it?.price ?? 0);
        const liveProd = liveProductMap.get(productId);

        let inStock = true;
        let availableStock: number | null = null;
        let liveUnitPrice = oldUnitPrice;
        let selectedColor: string | undefined;
        let selectedSize: string | undefined;
        let resolvedImage = it?.image ? String(it.image) : undefined;
        let resolvedSlug = it?.slug ? String(it.slug) : undefined;

        if (liveProd) {
          const hasEmbeddedVariants = Array.isArray(liveProd.variants) && liveProd.variants.length > 0;
          const embeddedMatch =
            hasEmbeddedVariants && variantId
              ? findMatchingEmbeddedVariant<IProductVariant>(liveProd.variants, variantId)
              : undefined;
          const matchedVariant: any = embeddedMatch?.variant;
          const linkedChild: any =
            !hasEmbeddedVariants &&
            variantId &&
            typeof ProductRepository.findLinkedChildProduct === "function"
              ? await ProductRepository.findLinkedChildProduct(liveProd, variantId).catch(() => null)
              : null;
          const effectiveNode: any = matchedVariant || linkedChild;

          const parentDates = {
            specialPriceFromDate: liveProd.specialPriceFromDate,
            specialPriceToDate: liveProd.specialPriceToDate,
          };
          const basePrice = Number(effectiveNode?.price || effectiveNode?.basePrice || liveProd.basePrice || 0);
          const activeSpecial = effectiveNode
            ? resolveActiveSpecialPrice(
                {
                  basePrice,
                  specialPrice: effectiveNode.specialPrice,
                  specialPriceFromDate: effectiveNode.specialPriceFromDate,
                  specialPriceToDate: effectiveNode.specialPriceToDate,
                },
                undefined,
                parentDates
              )
            : resolveActiveSpecialPrice({
                basePrice,
                specialPrice: liveProd.specialPrice,
                ...parentDates,
              });
          if (activeSpecial !== undefined) {
            liveUnitPrice = activeSpecial;
          } else if (basePrice > 0) {
            liveUnitPrice = basePrice;
          }

          availableStock = matchedVariant
            ? Number(matchedVariant.stock)
            : linkedChild
              ? typeof linkedChild.qty === "number"
                ? Number(linkedChild.qty)
                : linkedChild.stockStatus === 0
                  ? 0
                  : null
              : typeof (liveProd as any).qty === "number"
                ? Number((liveProd as any).qty)
                : liveProd.stockStatus === 0
                  ? 0
                  : null;
          const allowBackorders = Boolean(
            (linkedChild && linkedChild.allowBackorders) || liveProd.allowBackorders
          );
          inStock =
            allowBackorders ||
            ((linkedChild ? linkedChild.stockStatus !== 0 : liveProd.stockStatus !== 0) &&
              (availableStock === null || availableStock > 0));

          const attrs: any = effectiveNode?.attributes || {};
          selectedColor = attrs.color || attrs.Color || undefined;
          selectedSize = attrs.size || attrs.Size || undefined;
          resolvedImage =
            resolvedImage ||
            effectiveNode?.imageUrl ||
            effectiveNode?.images?.[0]?.url ||
            liveProd.images?.[0]?.url ||
            undefined;
          resolvedSlug = resolvedSlug || liveProd.slug || undefined;
        }

        const priceChanged = liveProd ? Math.abs(liveUnitPrice - oldUnitPrice) >= 0.01 : false;

        return {
          productId,
          variantId,
          sku: String(it?.sku || ""),
          name: String(it?.name || "Riding Gear"),
          quantity: Math.max(1, Number(it?.quantity) || 1),
          unitPrice: oldUnitPrice,
          liveUnitPrice,
          priceChanged,
          inStock,
          availableStock,
          selectedColor,
          selectedSize,
          image: resolvedImage,
          slug: resolvedSlug,
        };
      })
    );

    return {
      orderNumber: String(order.orderNumber || ""),
      status: String(order.status || "failed"),
      failureReason: order.failureReason ? String(order.failureReason) : undefined,
      paymentMethod: String(order.paymentMethod || ""),
      createdAt: order.createdAt || undefined,
      items,
      pricing: {
        subtotal: Number(order?.pricing?.subtotal ?? 0),
        discount: Number(order?.pricing?.discount ?? 0),
        couponCode: order?.pricing?.couponCode ? String(order.pricing.couponCode) : undefined,
        couponDiscount: Number(order?.pricing?.couponDiscount ?? 0),
        tax: Number(order?.pricing?.tax ?? 0),
        taxRate: Number(order?.pricing?.taxRate ?? 0),
        shipping: Number(order?.pricing?.shipping ?? 0),
        codHandlingFee: Number(order?.pricing?.codHandlingFee ?? 0),
        total: Number(order?.pricing?.total ?? 0),
      },
    };
  }

  static async syncPaymentStatus(
    orderIdOrNumber: string,
    userId?: string,
    options?: { requireCallerProof?: boolean; guestToken?: string; includeGuestToken?: boolean }
  ) {
    const isObjectId = mongoose.Types.ObjectId.isValid(orderIdOrNumber);
    const paymentByGateway = await PaymentRepository.findByGatewayOrderId(orderIdOrNumber);
    const order = await OrderRepository.findByGatewayOrderId(orderIdOrNumber) 
      || (isObjectId ? await OrderRepository.findById(orderIdOrNumber) : null)
      || (paymentByGateway?.orderId ? await OrderRepository.findById(paymentByGateway.orderId) : null);

    if (!order) {
      throw new NotFoundError("Order");
    }

    if (order.userId) {
      if (userId) {
        if (String(order.userId) !== String(userId)) {
          throw new AppError("Unauthorized access to this order", 403);
        }
      } else if (options?.requireCallerProof) {
        throw new UnauthorizedError("Authentication required to access this order");
      }
    } else if (options?.requireCallerProof || options?.guestToken !== undefined) {
      if (!verifyGuestOrderToken(options?.guestToken, order)) {
        throw new ForbiddenError("Valid guest order verification token is required");
      }
    } else if (userId) {
      const caller = await UserRepository.findById(userId);
      const callerEmail = String(caller?.email || "").trim().toLowerCase();
      const orderEmail = String(
        (order as any).guestEmail || order.shippingAddress?.email || (order as any).customerEmail || ""
      )
        .trim()
        .toLowerCase();
      if (!callerEmail || !orderEmail || callerEmail !== orderEmail) {
        throw new AppError("Unauthorized access to this order", 403);
      }
    }

    const orderIdStr = String((order as any)._id || order.id);
    const guestTokenSuffix =
      options?.includeGuestToken && !order.userId
        ? {
            guestOrderToken: signGuestOrderToken(
              order.orderNumber || order.gatewayOrderId || orderIdStr,
              (order as any).guestEmail || order.shippingAddress?.email || (order as any).customerEmail || ""
            ),
          }
        : {};

    // Handle Exchange Fee payment sync separately without altering main order confirmed status
    if (paymentByGateway?.paymentPurpose === "exchange_fee") {
      if (order.exchangeDetails?.shippingFeeStatus === "paid_online") {
        return {
          status: order.status,
          orderId: orderIdStr,
          orderNumber: order.orderNumber,
          isConfirmed: true,
          isPending: false,
          isCancelled: false,
          gatewayStatus: "confirmed",
          isExchangeFee: true,
          message: "Exchange shipping fee is already paid!",
        };
      }
      try {
        const gateway = PaymentGatewayFactory.create(paymentByGateway.gateway);
        const liveStatus = await gateway.getPaymentStatus(paymentByGateway.gatewayOrderId);
        const evaluated = this.evaluateGatewaySyncResponse(
          paymentByGateway.gateway,
          paymentByGateway.gatewayOrderId,
          liveStatus,
          paymentByGateway.amount
        );

        if (evaluated.isSuccess) {
          await withTransactionSafe(async (session) => {
            await this.applyExchangeFeeCapture(
              order,
              paymentByGateway,
              evaluated.gatewayPaymentId || paymentByGateway.gatewayPaymentId || paymentByGateway.gatewayOrderId,
              session
            );
          });
          return {
            status: order.status,
            orderId: orderIdStr,
            orderNumber: order.orderNumber,
            isConfirmed: true,
            isPending: false,
            isCancelled: false,
            gatewayStatus: "confirmed",
            isExchangeFee: true,
            reconciled: true,
            message: "Exchange shipping fee verified with bank!",
          };
        }

        return {
          status: order.status,
          orderId: orderIdStr,
          orderNumber: order.orderNumber,
          isConfirmed: false,
          isPending: evaluated.isPending,
          isCancelled: evaluated.isCancelled,
          isNotInitiated: evaluated.isNotInitiated,
          gatewayStatus: evaluated.gatewayStatus,
          isExchangeFee: true,
          message: evaluated.isPending
            ? "Exchange shipping fee is awaiting bank confirmation."
            : evaluated.isNotInitiated
            ? "Exchange shipping fee payment was not started at the gateway yet."
            : evaluated.isCancelled
            ? "Exchange shipping fee payment was cancelled at the gateway."
            : "Exchange shipping fee payment not confirmed yet.",
        };
      } catch (err: any) {
        const errMsg = String(err?.message || "");
        const isConfigOrClientError =
          (err instanceof AppError && err.statusCode >= 400 && err.statusCode < 500) ||
          errMsg.toLowerCase().includes("not configured");
        if (isConfigOrClientError) {
          return {
            status: order.status,
            orderId: orderIdStr,
            orderNumber: order.orderNumber,
            isConfirmed: false,
            isPending: false,
            isCancelled: false,
            isNotInitiated: false,
            gatewayStatus: "failed",
            isExchangeFee: true,
            failureReason: errMsg || "Exchange shipping fee verification failed.",
            message: errMsg || "Payment gateway configuration or verification error.",
          };
        }
      }

      return {
        status: order.status,
        orderId: orderIdStr,
        orderNumber: order.orderNumber,
        isConfirmed: false,
        isPending: true,
        isCancelled: false,
        isNotInitiated: false,
        gatewayStatus: "pending",
        isExchangeFee: true,
        message: "Exchange shipping fee payment not confirmed yet.",
      };
    }

    // If order is already confirmed, processing, shipped, etc.
    if (order.status !== "pending_payment" && order.status !== "failed") {
      return {
        status: order.status,
        orderNumber: order.orderNumber,
        paymentMethod: order.paymentMethod,
        isConfirmed: true,
        isPending: false,
        isCancelled: false,
        gatewayStatus: "confirmed",
        message: "Order is already confirmed and active.",
        orderSummary: this.buildConfirmedOrderAnalyticsSummary(order),
        ...guestTokenSuffix,
      };
    }

    const payment = await PaymentRepository.findByGatewayOrderId(order.gatewayOrderId || "") 
      || await PaymentRepository.findByOrderId(orderIdStr);

    if (!payment || !payment.gateway || !payment.gatewayOrderId) {
      return {
        status: order.status,
        orderNumber: order.orderNumber,
        paymentMethod: order.paymentMethod,
        isConfirmed: false,
        isPending: false,
        isCancelled: false,
        gatewayStatus: "failed",
        failureReason: order.failureReason,
        message: "No online payment transaction found for this order.",
      };
    }

    try {
      const gateway = PaymentGatewayFactory.create(payment.gateway);
      const liveStatus = await gateway.getPaymentStatus(payment.gatewayOrderId);
      const evaluated = this.evaluateGatewaySyncResponse(
        payment.gateway,
        payment.gatewayOrderId,
        liveStatus,
        payment.amount
      );
      const gatewayPaymentId = evaluated.gatewayPaymentId || payment.gatewayPaymentId || "";

      if (evaluated.isSuccess) {
        let syncStockFailed = false;
        let syncPostCommitEmails: Array<[string, string, string]> = [];
        let syncPostCommitConfirmation: { order: any; user: any } | null = null;
        await withTransactionSafe(async (session) => {
          syncStockFailed = false;
          syncPostCommitEmails = [];
          syncPostCommitConfirmation = null;
          const paymentIdStr = String((payment as any)._id || payment.id);
          const transitionedPayment = await PaymentRepository.atomicStatusTransition(
            paymentIdStr,
            ["created", "pending", "failed"],
            "captured",
            { gatewayPaymentId },
            session
          );

          // Only decrement stock and send emails when this request won the atomic transition
          if (transitionedPayment) {
            const decrementedItems: any[] = [];
            let allStockDecremented = true;
            for (const itm of order.items || []) {
              const decResult = await ProductRepository.decrementStock(
                itm.productId,
                itm.variantId,
                itm.quantity,
                session
              );
              if (decResult === false) {
                allStockDecremented = false;
                break;
              }
              decrementedItems.push(itm);
            }

            if (!allStockDecremented) {
              for (const itm of decrementedItems) {
                await ProductRepository.incrementStock(itm.productId, itm.variantId, itm.quantity, session);
              }
              await OrderRepository.updateStatus(
                orderIdStr,
                "failed",
                {
                  paymentId: gatewayPaymentId,
                  failureReason: "Insufficient stock after payment capture; manual refund required.",
                },
                session
              );
              syncStockFailed = true;
              return;
            }

            await OrderRepository.updateStatus(orderIdStr, "confirmed", { paymentId: gatewayPaymentId }, session);

            for (const itm of order.items || []) {
              await ProductRepository.incrementSalesCount(itm.productId, itm.quantity, session);
            }
            if (order.pricing && order.pricing.couponCode) {
              await CouponService.incrementUsage(order.pricing.couponCode, order.userId, session);
            }
            if (order.userId) {
              await CartService.clearCart(order.userId, session);
            }
            const resolvedUser = order.userId ? await UserRepository.findById(order.userId) : null;
            syncPostCommitConfirmation = { order, user: resolvedUser };
          } else {
            await OrderRepository.updateStatus(orderIdStr, "confirmed", { paymentId: gatewayPaymentId }, session);
          }
        });

        for (const [to, subject, body] of syncPostCommitEmails) {
          addEmailJob(to, subject, body);
        }
        if (syncPostCommitConfirmation && !syncStockFailed) {
          const confirmation = syncPostCommitConfirmation as { order: any; user: any };
          await this.dispatchOrderConfirmationEmail(confirmation.order, confirmation.user).catch(() => {});
          void sendOrderConfirmedWhatsApp(confirmation.order, confirmation.user).catch(() => {});
          this.triggerEdgistifyAutoPush(orderIdStr);
        }

        if (syncStockFailed) {
          const refundOutcome = await this.executeStockFailureAutoRefund(
            order,
            payment,
            gatewayPaymentId,
            "syncPaymentStatus"
          );
          return {
            status: "failed",
            orderNumber: order.orderNumber,
            paymentMethod: order.paymentMethod,
            isConfirmed: false,
            isPending: false,
            isCancelled: false,
            gatewayStatus: "failed",
            failureReason: refundOutcome.refunded
              ? "Insufficient stock for one or more items. Automatic refund initiated."
              : "Insufficient stock after capture; manual refund queued by support.",
            message: refundOutcome.refunded
              ? "Payment captured, but stock ran out. Automatic refund has been initiated."
              : "Payment captured, but stock ran out. Support has been alerted to process your refund urgently.",
          };
        }

        return {
          status: "confirmed",
          orderNumber: order.orderNumber,
          paymentMethod: order.paymentMethod,
          isConfirmed: true,
          isPending: false,
          isCancelled: false,
          gatewayStatus: "confirmed",
          reconciled: true,
          message: "Payment successfully verified with bank! Your order is now confirmed.",
          orderSummary: this.buildConfirmedOrderAnalyticsSummary(order),
          ...guestTokenSuffix,
        };
      }

      // If a webhook/callback already marked the payment as pending (bank processing),
      // do not downgrade a lagging PENDING_STATUS / not_initiated S2S read to "never attempted".
      if (evaluated.isPending || (evaluated.isNotInitiated && payment.status === "pending")) {
        return {
          status: order.status,
          orderNumber: order.orderNumber,
          paymentMethod: order.paymentMethod,
          isConfirmed: false,
          isPending: true,
          isCancelled: false,
          isNotInitiated: false,
          gatewayStatus: "pending",
          message: "Payment is awaiting confirmation from your bank. Please wait a moment...",
          ...guestTokenSuffix,
        };
      }

      if (evaluated.isNotInitiated) {
        return {
          status: order.status,
          orderNumber: order.orderNumber,
          paymentMethod: order.paymentMethod,
          isConfirmed: false,
          isPending: false,
          isCancelled: false,
          isNotInitiated: true,
          gatewayStatus: "not_initiated",
          message: "No payment was initiated at the payment gateway yet.",
          ...guestTokenSuffix,
        };
      }

      const syncFailureReason = evaluated.isCancelled
        ? evaluated.failureReason || "Payment was cancelled or exited before completion."
        : evaluated.failureReason || order.failureReason || "Transaction not confirmed or was declined at gateway.";

      if (!evaluated.isCancelled && evaluated.gatewayStatus === "failed") {
        void this.dispatchPaymentFailedEmailOnce(order, syncFailureReason).catch(() => {});
        void this.dispatchPaymentFailedWhatsAppOnce(order, syncFailureReason).catch(() => {});
      }

      return {
        status: order.status,
        orderNumber: order.orderNumber,
        paymentMethod: order.paymentMethod,
        isConfirmed: false,
        isPending: false,
        isCancelled: evaluated.isCancelled,
        isNotInitiated: false,
        gatewayStatus: evaluated.gatewayStatus,
        failureReason: syncFailureReason,
        message: evaluated.isCancelled
          ? "Payment was cancelled at the payment gateway."
          : "Payment has not been completed or was declined.",
        ...guestTokenSuffix,
      };
    } catch (err: any) {
      const errMsg = String(err?.message || "");
      const isConfigOrClientError =
        (err instanceof AppError && err.statusCode >= 400 && err.statusCode < 500) ||
        errMsg.toLowerCase().includes("not configured");
      if (isConfigOrClientError) {
        return {
          status: order.status,
          orderNumber: order.orderNumber,
          paymentMethod: order.paymentMethod,
          isConfirmed: false,
          isPending: false,
          isCancelled: false,
          isNotInitiated: false,
          gatewayStatus: "failed",
          failureReason: errMsg || order.failureReason,
          message: errMsg || "Payment gateway configuration or verification error.",
          ...guestTokenSuffix,
        };
      }
      return {
        status: order.status,
        orderNumber: order.orderNumber,
        paymentMethod: order.paymentMethod,
        isConfirmed: false,
        isPending: true,
        isCancelled: false,
        isNotInitiated: false,
        gatewayStatus: "pending",
        failureReason: order.failureReason,
        message: "Unable to reach gateway for status update at this moment.",
        ...guestTokenSuffix,
      };
    }
  }
  static async requestRefund(
    orderId: string,
    amount?: number,
    reason?: string,
    options?: { restoreStock?: boolean; targetOrderStatus?: "cancelled" | "refunded" }
  ) {
    // 1. Pre-flight read & validation OUTSIDE write transaction so TransientTransactionError retries can never double-refund
    const initialOrder = await OrderRepository.findById(orderId);
    if (!initialOrder) throw new AppError("Order not found", 404);

    if (
      initialOrder.status !== "confirmed" &&
      initialOrder.status !== "processing" &&
      initialOrder.status !== "packed" &&
      initialOrder.status !== "shipped" &&
      initialOrder.status !== "delivered" &&
      initialOrder.status !== "cancelled" &&
      initialOrder.status !== "failed"
    ) {
      throw new AppError(`Cannot refund order in ${initialOrder.status} status`, 400);
    }

    const initialPayment =
      (initialOrder.gatewayOrderId
        ? await PaymentRepository.findByGatewayOrderId(initialOrder.gatewayOrderId)
        : null) || (await PaymentRepository.findByOrderId(String((initialOrder as any)._id || orderId)));
    if (!initialPayment) throw new AppError("Payment record not found", 404);

    if (initialPayment.status !== "captured" && initialPayment.status !== "partially_refunded") {
      throw new AppError(`Cannot refund payment in ${initialPayment.status} status`, 400);
    }

    const initialPaymentIdStr = String((initialPayment as any)._id || initialPayment.id || "");
    const refundAmount = amount !== undefined ? Number(amount) : Number(initialPayment.amount);
    if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
      throw new AppError("Invalid refund amount", 400);
    }

    return await this.withPaymentRefundLock(initialPaymentIdStr || orderId, initialPaymentIdStr || undefined, async () => {
      // Double-checked read inside exclusive lock prevents concurrent Admin double-clicks or Admin+Customer races
      const lockedPayment =
        (initialPaymentIdStr && typeof PaymentRepository.findById === "function"
          ? await PaymentRepository.findById(initialPaymentIdStr)
          : null) || initialPayment;

      if (lockedPayment.status !== "captured" && lockedPayment.status !== "partially_refunded") {
        throw new AppError(`Cannot refund payment in ${lockedPayment.status} status`, 400);
      }

      const totalRefundedSoFar =
        lockedPayment.refunds?.reduce((sum: number, r: any) => sum + (Number(r.amount) || 0), 0) || 0;

      if (totalRefundedSoFar + refundAmount > lockedPayment.amount + 0.01) {
        throw new AppError("Refund amount exceeds total payment amount", 400);
      }

      // 2. Call external gateway API ONCE inside exclusive lock before opening DB write transaction
      const gateway = PaymentGatewayFactory.create(lockedPayment.gateway);
      const refundResult = await gateway.initiateRefund(lockedPayment as unknown as IPayment, refundAmount);

      if (!refundResult.success) {
        throw new AppError(refundResult.message || "Refund initiation failed", 400);
      }

      const refundRecord = {
        refundId: refundResult.refundId || `ref_${Date.now()}`,
        amount: refundAmount,
        reason: reason || "Customer request",
        createdAt: new Date(),
        status: "processed",
      };

      const paymentIdStr = String((lockedPayment as any)._id || lockedPayment.id);
      const isFullRefund = totalRefundedSoFar + refundAmount + 0.01 >= lockedPayment.amount;
      const newPaymentStatus = isFullRefund ? "refunded" : "partially_refunded";
      const shouldRestoreStock =
        options?.restoreStock !== undefined
          ? Boolean(options.restoreStock)
          : !["failed", "cancelled"].includes(initialOrder.status);
      const resolvedFullOrderStatus = options?.targetOrderStatus === "refunded" ? "refunded" : "cancelled";
      let postCommitEmails: Array<[string, string, string]> = [];

      // 3. Persist financial & inventory mutations atomically inside DB transaction
      const outcome = await withTransactionSafe(async (session) => {
        postCommitEmails = [];
        const order = (await OrderRepository.findById(orderId, session)) || initialOrder;
        const payment =
          (order.gatewayOrderId
            ? await PaymentRepository.findByGatewayOrderId(order.gatewayOrderId, session)
            : null) ||
          (await PaymentRepository.findByOrderId(String((order as any)._id || orderId), session)) ||
          lockedPayment;

        await PaymentRepository.addRefund(paymentIdStr, refundRecord as any, session);

        await PaymentRepository.atomicStatusTransition(
          paymentIdStr,
          ["captured", "partially_refunded"],
          newPaymentStatus,
          {},
          session
        );

        if (typeof OrderRepository.addNote === "function") {
          await OrderRepository.addNote(
            orderId,
            {
              text: `${isFullRefund ? "Full" : "Partial"} refund initiated (${lockedPayment.gateway.toUpperCase()}): INR ${refundAmount} | Ref: ${refundRecord.refundId} | Reason: ${refundRecord.reason}`,
              author: "admin",
              timestamp: new Date(),
            },
            session
          );
        }

        if (isFullRefund) {
          if (order.status === "failed") {
            await OrderRepository.updateStatus(
              orderId,
              "failed",
              { failureReason: `Manual refund processed (Ref: ${refundRecord.refundId})` },
              session
            );
          } else {
            await OrderRepository.updateStatus(
              orderId,
              resolvedFullOrderStatus,
              resolvedFullOrderStatus === "cancelled" ? { cancelReason: reason || "Refunded" } : {},
              session
            );

            // Restore stock only when inventory had actually been decremented (never inflate stock on failed/cancelled orders)
            if (shouldRestoreStock) {
              await this.restoreInventoryAndCoupon(order, session);
            }
          }
        }

        const emailTarget = extractValidCustomerEmail(order);
        if (emailTarget) {
          postCommitEmails.push([
            emailTarget,
            `Refund Initiated — Order #${order.orderNumber || orderId}`,
            `A ${isFullRefund ? "full" : "partial"} refund of INR ${refundAmount} (Ref: ${refundRecord.refundId}) has been initiated and will reflect in 1-5 business days per RBI TAT.`,
          ]);
        } else if (order.userId) {
          const user = await UserRepository.findById(order.userId);
          if (user?.email) {
            postCommitEmails.push([
              user.email,
              `Refund Initiated — Order #${order.orderNumber || orderId}`,
              `A ${isFullRefund ? "full" : "partial"} refund of INR ${refundAmount} (Ref: ${refundRecord.refundId}) has been initiated and will reflect in 1-5 business days per RBI TAT.`,
            ]);
          }
        }

        return { success: true, refundId: refundRecord.refundId, status: newPaymentStatus, gatewayRefunded: Boolean(payment) };
      });

      for (const [to, subject, body] of postCommitEmails) {
        addEmailJob(to, subject, body);
      }

      if (
        initialOrder.status !== "failed" &&
        ((isFullRefund &&
          (resolvedFullOrderStatus === "cancelled" ||
            initialOrder.status === "cancelled" ||
            initialOrder.cancellationRequest?.status === "approved" ||
            initialOrder.cancellationRequest?.status === "pending")) ||
          (!isFullRefund && initialOrder.status === "cancelled"))
      ) {
        void (async () => {
          const resolvedUser = initialOrder.userId
            ? await UserRepository.findById(initialOrder.userId).catch(() => null)
            : null;
          const cancelReason = reason || initialOrder.cancelReason || "Cancelled & refunded";
          await Promise.allSettled([
            sendOrderCancelledWhatsAppOnce(initialOrder, cancelReason, resolvedUser, sendOrderCancelledWhatsApp),
            this.dispatchOrderCancelledEmailOnce(
              initialOrder,
              cancelReason,
              resolvedUser,
              `A ${isFullRefund ? "full" : "partial"} refund of ₹${refundAmount} (Ref: ${refundRecord.refundId}) has been initiated and will reflect in 1–5 business days.`
            ),
          ]);
        })().catch(() => {});
      }

      try {
        const { adminEventHub } = await import("../../core/events/adminEventHub");
        adminEventHub.publish("ORDER_UPDATED", { orderId });
      } catch {}

      return { success: true, refundId: outcome.refundId, status: outcome.status };
    });
  }

  static async getOrderById(orderId: string) {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order not found");
    }

    await OrderRepository.populateItemShippingSpecs(order);

    if (order.userId) {
      try {
        const { UserModel } = await import("../user/user.model");
        const user: any = await UserModel.findById(order.userId).select("email firstName lastName phone name").lean().exec();
        if (user) {
          (order as any).customer = user;
          (order as any).customerEmail = (order as any).customerEmail || (order as any).guestEmail || user.email;
          if (!order.shippingAddress?.fullName) {
            if (!order.shippingAddress) (order as any).shippingAddress = {} as any;
            (order.shippingAddress as any).fullName = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.name || "Customer";
          }
          if (!order.shippingAddress?.phone && user.phone) {
            (order.shippingAddress as any).phone = user.phone;
          }
        }
      } catch {
        // graceful
      }
    } else {
      (order as any).customerEmail = (order as any).customerEmail || (order as any).guestEmail || "";
    }

    return order;
  }

  /**
   * Batch-enriches order & exchange items with customer-facing `variantLabel`
   * for historical orders that only stored a variant ObjectId or SKU.
   * Never mutates `variantId` (required for stock restoration and edits).
   */
  static async enrichOrderVariantLabels<T = any>(ordersInput: T[]): Promise<T[]> {
    if (!Array.isArray(ordersInput) || ordersInput.length === 0) {
      return ordersInput;
    }

    const collectTargetItems = (order: any): any[] => {
      if (!order || typeof order !== "object") return [];
      const list: any[] = [];
      if (Array.isArray(order.items)) list.push(...order.items);
      if (Array.isArray(order.exchangeDetails?.items)) list.push(...order.exchangeDetails.items);
      if (Array.isArray(order.exchanges)) {
        for (const ex of order.exchanges) {
          if (Array.isArray(ex?.items)) list.push(...ex.items);
        }
      }
      return list;
    };

    const productIdsToFetch = new Set<string>();
    const rawHexRe = /^[0-9a-fA-F]{24}$/;

    for (const order of ordersInput) {
      for (const item of collectTargetItems(order)) {
        if (!item || (typeof item.variantLabel === "string" && item.variantLabel.trim())) {
          continue;
        }
        const lookupKey = String(item.variantId || item.sku || "").trim();
        const pid = String(item.productId || "").trim();
        if (lookupKey && pid && rawHexRe.test(pid)) {
          productIdsToFetch.add(pid);
        }
      }
    }

    if (productIdsToFetch.size === 0) {
      return ordersInput;
    }

    const productMap = new Map<string, any>();
    try {
      const { ProductModel } = await import("../product/product.model");
      const products = await ProductModel.find({
        _id: { $in: Array.from(productIdsToFetch) },
      })
        .select("variants attributes configurableVariationLabels variationLabels")
        .lean()
        .exec();

      for (const prod of products || []) {
        productMap.set(String((prod as any)._id), prod);
      }
    } catch {
      // Non-fatal: keep existing snapshots if product lookup fails or DB is unavailable
      return ordersInput;
    }

    if (productMap.size === 0) {
      return ordersInput;
    }

    const enrichItem = (item: any) => {
      if (!item || (typeof item.variantLabel === "string" && item.variantLabel.trim())) {
        return item;
      }
      const prod = productMap.get(String(item.productId || "").trim());
      if (!prod) return item;

      const embeddedMatch = Array.isArray(prod.variants) && prod.variants.length > 0
        ? findMatchingEmbeddedVariant<IProductVariant>(prod.variants, item.variantId) ||
          findMatchingEmbeddedVariant<IProductVariant>(prod.variants, item.sku)
        : undefined;

      const label = formatVariantDisplayLabel(
        (embeddedMatch?.variant?.attributes || (!Array.isArray(prod.variants) || prod.variants.length === 0 ? prod.attributes : undefined)) as
          | Record<string, unknown>
          | undefined,
        prod.configurableVariationLabels || prod.variationLabels
      );

      if (!label) return item;
      return {
        ...item,
        variantLabel: label,
      };
    };

    return ordersInput.map((order: any) => {
      if (!order || typeof order !== "object") return order;
      const next: any = { ...order };
      if (Array.isArray(order.items)) {
        next.items = order.items.map(enrichItem);
      }
      if (order.exchangeDetails && Array.isArray(order.exchangeDetails.items)) {
        next.exchangeDetails = {
          ...order.exchangeDetails,
          items: order.exchangeDetails.items.map(enrichItem),
        };
      }
      if (Array.isArray(order.exchanges)) {
        next.exchanges = order.exchanges.map((ex: any) =>
          ex && Array.isArray(ex.items) ? { ...ex, items: ex.items.map(enrichItem) } : ex
        );
      }
      return next;
    });
  }

  private static async restoreInventoryAndCoupon(order: any, session?: any) {
    if (order?.items && order.items.length > 0) {
      for (const itm of order.items) {
        await ProductRepository.incrementStock(itm.productId, itm.variantId, itm.quantity, session);
        await ProductRepository.decrementSalesCount(itm.productId, itm.quantity, session);
      }
    }
    if (order?.pricing?.couponCode) {
      await CouponService.decrementUsage(order.pricing.couponCode, session);
    }
  }

  private static isRepositoryAvailable(repoMethod: unknown): boolean {
    return Boolean((repoMethod as any)?.mock || mongoose.connection?.readyState === 1);
  }

  static async buildPaymentSummaryForOrder(order: any): Promise<IPaymentSummary | undefined> {
    const dbId = String(order?._id || order?.id || "");
    if (!dbId && !order?.gatewayOrderId) return undefined;
    const canQuery =
      this.isRepositoryAvailable(PaymentRepository.findByGatewayOrderId) ||
      this.isRepositoryAvailable(PaymentRepository.findByOrderId);
    if (!canQuery) return undefined;

    try {
      const payment =
        (order.gatewayOrderId
          ? await PaymentRepository.findByGatewayOrderId(order.gatewayOrderId)
          : null) || (dbId ? await PaymentRepository.findByOrderId(dbId) : null);
      if (!payment) return undefined;

      const refunds = Array.isArray((payment as any).refunds) ? (payment as any).refunds : [];
      const totalRefunded =
        Math.round(refunds.reduce((sum: number, r: any) => sum + (Number(r?.amount) || 0), 0) * 100) / 100;
      const capturedAmount = Number(payment.amount || 0);
      const refundableAmount =
        payment.status === "captured" || payment.status === "partially_refunded"
          ? Math.max(0, Math.round((capturedAmount - totalRefunded) * 100) / 100)
          : 0;

      return {
        id: String((payment as any)._id || payment.id || ""),
        gateway: payment.gateway,
        method: payment.method,
        status: payment.status,
        amount: capturedAmount,
        gatewayOrderId: payment.gatewayOrderId,
        gatewayPaymentId: payment.gatewayPaymentId,
        totalRefunded,
        refundableAmount,
        refunds: refunds.map((r: any) => ({
          refundId: String(r?.refundId || ""),
          amount: Number(r?.amount || 0),
          reason: r?.reason,
          status: r?.status,
          createdAt: r?.createdAt,
        })),
      };
    } catch {
      return undefined;
    }
  }

  static async attachPaymentSummary(order: any) {
    const paymentSummary = await this.buildPaymentSummaryForOrder(order);
    return { ...order, ...(paymentSummary ? { paymentSummary } : {}) };
  }

  static async adminGetOrderById(orderId: string) {
    const order = await this.getOrderById(orderId);
    return this.attachPaymentSummary(order);
  }

  static async cancelOrderByCustomer(orderId: string, userId: string, reason: string) {
    const cleanReason = String(reason || "").trim();
    if (cleanReason.length < 3) {
      throw new ValidationError("Please provide a valid cancellation reason (at least 3 characters)");
    }

    const initialOrder = await OrderRepository.findById(orderId);
    if (!initialOrder || !initialOrder.userId || String(initialOrder.userId) !== String(userId)) {
      throw new NotFoundError("Order");
    }

    const dbId = String((initialOrder as any)._id || initialOrder.id || orderId);
    const currentStatus = String(initialOrder.status || "").toLowerCase();

    if (!["confirmed", "processing"].includes(currentStatus)) {
      if (currentStatus === "packed" || currentStatus === "shipped") {
        throw new ValidationError(
          "This order has already been packed or dispatched and cannot be cancelled online."
        );
      }
      if (["delivered", "return_requested", "return_approved", "return_picked", "returned"].includes(currentStatus)) {
        throw new ValidationError("Delivered orders cannot be cancelled online. Please submit an exchange request if eligible.");
      }
      if (currentStatus === "cancelled" || currentStatus === "refunded") {
        throw new ValidationError("This order has already been cancelled.");
      }
      throw new ValidationError(`Orders in "${initialOrder.status}" status cannot be cancelled online.`);
    }

    if (initialOrder.cancellationRequest?.status === "pending") {
      throw new ConflictError("A cancellation request is already pending review for this order.");
    }

    // Verify courier shipment stage so already-packed/dispatched orders cannot request online cancel
    try {
      const { ShipmentRepository } = await import("../shipping/shipment.repository");
      if (this.isRepositoryAvailable(ShipmentRepository.findByOrderId)) {
        const shipments = await ShipmentRepository.findByOrderId(dbId);
        const forwardShipments = (shipments || []).filter(
          (s: any) =>
            s?.shipmentType !== "reverse" &&
            !["CANCELLED", "FAILED", "RTO_INITIATED", "RTO_IN_TRANSIT", "RTO_DELIVERED"].includes(
              String(s?.status || "").toUpperCase()
            )
        );

        const lockedShipment = forwardShipments.find((s: any) =>
          [
            "SHIPMENT_CREATED",
            "AWB_ASSIGNED",
            "READY_TO_SHIP",
            "PICKED_UP",
            "IN_TRANSIT",
            "OUT_FOR_DELIVERY",
            "DELIVERED",
            "NDR",
          ].includes(String(s?.status || "").toUpperCase())
        );
        if (lockedShipment) {
          throw new ValidationError(
            "This parcel has been packed and is already manifested or handed over to our courier partner and cannot be cancelled online."
          );
        }
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.warn("[OrderService.cancelOrderByCustomer] Shipment pre-check skipped safely", { error: (err as any)?.message });
    }

    const requestedAt = new Date();
    const cancellationRequest = {
      status: "pending" as const,
      reason: cleanReason,
      requestedAt,
      requestedBy: String(userId),
    };

    const updatedOrder = await OrderRepository.submitCancellationRequest(dbId, cancellationRequest, {
      text: `Cancellation requested by customer. Reason: ${cleanReason}. Pending admin approval (no auto-cancel, refund, or notification triggered).`,
      author: "customer",
      timestamp: requestedAt,
    });

    if (!updatedOrder) {
      throw new ConflictError(
        "Unable to submit cancellation request — order status changed or a request is already pending. Please refresh."
      );
    }

    const orderNum = String((updatedOrder as any).orderNumber || initialOrder.orderNumber || dbId);
    const userMessage = `Cancellation request received for Order #${orderNum}. Our team will review and approve or reject it shortly. Any eligible refund will be processed manually after approval.`;

    await this.invalidateAdminCountsCache();
    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("ORDER_UPDATED", { orderId: dbId });
    } catch {}

    const enrichedOrder = await this.attachPaymentSummary(updatedOrder);

    return {
      order: enrichedOrder,
      cancellationRequest,
      refundStatus: "not_applicable" as const,
      refundAmount: 0,
      refundId: undefined,
      gateway: undefined,
      message: userMessage,
    };
  }

  static async adminHandleCancelRequest(
    orderId: string,
    action: "approve" | "reject",
    adminUserId: string,
    adminNote?: string
  ) {
    const cleanNote = String(adminNote || "").trim();
    const initialOrder = await OrderRepository.findById(orderId);
    if (!initialOrder) {
      throw new NotFoundError("Order");
    }

    const dbId = String((initialOrder as any)._id || initialOrder.id || orderId);
    const pendingReq = initialOrder.cancellationRequest;
    if (!pendingReq || pendingReq.status !== "pending") {
      throw new ConflictError("There is no pending cancellation request on this order.");
    }

    const reviewedAt = new Date();

    if (action === "reject") {
      const noteText = cleanNote
        ? `Cancellation request rejected by staff (${adminUserId}). Reason: ${cleanNote}`
        : `Cancellation request rejected by staff (${adminUserId}).`;

      const rejectedOrder = await OrderRepository.resolveCancellationRequest(
        dbId,
        {
          "cancellationRequest.status": "rejected",
          "cancellationRequest.reviewedAt": reviewedAt,
          "cancellationRequest.reviewedBy": String(adminUserId),
          "cancellationRequest.adminNote": cleanNote || undefined,
        },
        {
          text: noteText,
          author: `Admin (${adminUserId})`,
          timestamp: reviewedAt,
        }
      );

      if (!rejectedOrder) {
        throw new ConflictError("This cancellation request has already been processed.");
      }

      await this.invalidateAdminCountsCache();
      try {
        const { adminEventHub } = await import("../../core/events/adminEventHub");
        adminEventHub.publish("ORDER_UPDATED", { orderId: dbId });
      } catch {}

      return await this.attachPaymentSummary(rejectedOrder);
    }

    // Approve & Cancel: verify courier/Edgistify safety first, NEVER trigger automated refund!
    try {
      const { ShipmentRepository } = await import("../shipping/shipment.repository");
      if (this.isRepositoryAvailable(ShipmentRepository.findByOrderId)) {
        const shipments = await ShipmentRepository.findByOrderId(dbId);
        const activeForward = (shipments || []).filter(
          (s: any) =>
            s?.shipmentType !== "reverse" &&
            !["CANCELLED", "FAILED", "RTO_INITIATED", "RTO_IN_TRANSIT", "RTO_DELIVERED"].includes(
              String(s?.status || "").toUpperCase()
            )
        );
        const dispatchedShip = activeForward.find((s: any) =>
          ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "NDR"].includes(
            String(s?.status || "").toUpperCase()
          )
        );
        if (dispatchedShip) {
          throw new ValidationError(
            `Cannot approve cancellation while shipment (${(dispatchedShip as any).awb || (dispatchedShip as any).status}) is already dispatched/delivered. Recall or mark RTO first.`
          );
        }

        if (activeForward.length > 0) {
          const { ShippingProviderFactory } = await import("../../core/shipping/ShippingProviderFactory");
          for (const ship of activeForward) {
            const shipAny = ship as any;
            const shipProvider = String(shipAny.provider || "").toLowerCase();
            if (shipAny.awb && shipProvider && shipProvider !== "manual") {
              try {
                const provider = ShippingProviderFactory.create(shipProvider);
                await provider.cancelShipment(
                  String(shipAny.providerShipmentId || shipAny.shipmentId || shipAny._id),
                  shipAny.awb
                );
              } catch (shipErr: any) {
                throw new ValidationError(
                  `Courier shipment (${shipAny.awb}) could not be cancelled automatically: ${shipErr?.message || shipErr}. Cancel it in your courier panel first.`
                );
              }
            }
            if (this.isRepositoryAvailable(ShipmentRepository.updateStatus)) {
              await ShipmentRepository.updateStatus(String(shipAny._id), "CANCELLED" as any);
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.warn("[OrderService.adminHandleCancelRequest] Shipment pre-check skipped safely", {
        error: (err as any)?.message,
      });
    }

    const edgSync = (initialOrder as any)?.edgistify;
    if (edgSync?.syncStatus === "syncing") {
      throw new ConflictError(
        "This order is currently syncing with Edgistify. Please wait a few seconds and try again."
      );
    }
    if (
      Array.isArray(edgSync?.submittedItems) &&
      edgSync.submittedItems.length > 0 &&
      edgSync.syncStatus !== "cancelled"
    ) {
      const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
      await EdgistifyService.cancelOrder(dbId, undefined, pendingReq.reason, { throwOnReject: true });
    }

    const activeConfirmedStatuses = ["confirmed", "processing", "packed", "shipped"];
    const wasConfirmed = activeConfirmedStatuses.includes(String(initialOrder.status || "").toLowerCase());
    const cancelReason = pendingReq.reason || "Cancellation request approved by Store4Riders team";

    const approvedOrder = await withTransactionSafe(async (session) => {
      const noteText = cleanNote
        ? `Cancellation request approved by staff (${adminUserId}). Order marked Cancelled. Note: ${cleanNote}`
        : `Cancellation request approved by staff (${adminUserId}). Order marked Cancelled.`;

      const transitioned = await OrderRepository.resolveCancellationRequest(
        dbId,
        {
          status: "cancelled",
          cancelReason,
          cancelledAt: reviewedAt,
          cancelledBy: "admin",
          "cancellationRequest.status": "approved",
          "cancellationRequest.reviewedAt": reviewedAt,
          "cancellationRequest.reviewedBy": String(adminUserId),
          ...(cleanNote ? { "cancellationRequest.adminNote": cleanNote } : {}),
        },
        {
          text: noteText,
          author: `Admin (${adminUserId})`,
          timestamp: reviewedAt,
        },
        session,
        { invoiceUrl: 1 }
      );

      if (!transitioned) {
        throw new ConflictError("This cancellation request has already been processed.");
      }

      if (wasConfirmed) {
        await this.restoreInventoryAndCoupon(transitioned, session);
      }

      return transitioned;
    });

    // Always remind staff to refund manually — NEVER trigger automated refund!
    // Hold order_cancelled WhatsApp/Email until Admin actually processes the refund when money is refundable.
    let pendingRefundAmount = 0;
    try {
      const pSummary = await this.buildPaymentSummaryForOrder(approvedOrder);
      pendingRefundAmount = Number(pSummary?.refundableAmount || 0);
      if (pSummary && pendingRefundAmount > 0 && typeof OrderRepository.addNote === "function") {
        await OrderRepository.addNote(dbId, {
          text: `Cancellation approved — ${pSummary.gateway.toUpperCase()} holds refundable INR ${pendingRefundAmount}. Refund is MANUAL: use 'Issue Refund' in Admin Panel (order_cancelled WhatsApp & Email will be sent after refund is issued).`,
          author: "system",
          timestamp: new Date(),
        });
      }
    } catch {}

    // Fire order_cancelled WhatsApp + Email immediately ONLY when no refund is due (e.g. unpaid COD).
    // For prepaid / Partial COD orders, notification fires once Admin processes the refund.
    if (pendingRefundAmount <= 0) {
      void (async () => {
        const resolvedUser = approvedOrder.userId
          ? await UserRepository.findById(approvedOrder.userId).catch(() => null)
          : null;
        await Promise.allSettled([
          sendOrderCancelledWhatsAppOnce(approvedOrder, cancelReason, resolvedUser, sendOrderCancelledWhatsApp),
          this.dispatchOrderCancelledEmailOnce(approvedOrder, cancelReason, resolvedUser),
        ]);
      })().catch(() => {});
    }

    await this.invalidateAdminCountsCache();
    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("ORDER_STATUS_CHANGED", { orderId: dbId, status: "cancelled" });
      adminEventHub.publish("ORDER_UPDATED", { orderId: dbId });
    } catch {}

    const latestOrder = (await OrderRepository.findById(dbId)) || approvedOrder;
    return await this.attachPaymentSummary(latestOrder);
  }

  static async getAdminRefunds(query: {
    page: number;
    limit: number;
    search?: string;
    gateway?: string;
    status?: string;
  }) {
    return PaymentRepository.findRefundsPaginated(query);
  }

  static async getAllAdmin(query: any, page: number, limit: number) {
    const dbQuery: any = {};
    if (query.status) {
      if (query.status === "cancel_requested") {
        dbQuery["cancellationRequest.status"] = "pending";
        dbQuery.status = { $nin: ["cancelled", "refunded", "failed"] };
      } else if (query.status === "failed") {
        dbQuery.status = { $in: ["failed", "pending_payment"] };
      } else if (query.status === "exchanges") {
        dbQuery.$or = [
          { status: { $in: ["return_requested", "return_approved", "return_picked", "returned"] } },
          { "exchangeDetails.stage": { $exists: true } },
          { "exchanges.stage": { $exists: true } },
        ];
      } else if (query.status === "return_picked") {
        dbQuery.status = "return_picked";
        dbQuery.$or = [
          { "exchangeDetails.stage": "picked_up" },
          { "exchangeDetails.stage": { $exists: false } },
        ];
      } else if (["qc_passed", "qc_failed", "fee_settled", "replacement_dispatched", "rejected"].includes(query.status)) {
        dbQuery["exchangeDetails.stage"] = query.status;
      } else if (query.status === "awaiting_fee") {
        dbQuery["exchangeDetails.stage"] = "qc_passed";
        dbQuery["exchangeDetails.shippingFeeStatus"] = "pending";
      } else if (query.status === "all_orders") {
        dbQuery.status = { $nin: ["failed", "pending_payment"] };
      } else if (query.status === "all" || query.status === "any") {
        // Show any status without restriction
      } else {
        dbQuery.status = query.status;
      }
    } else {
      // DEFAULT: Do NOT include failed or pending_payment transactions in the main orders list!
      // Main orders list only shows legitimate placed orders when browsing!
      // But if the merchant is searching for a specific order or customer, don't hide it just because payment failed or is pending!
      if ((!query.search || !query.search.trim()) && (!query.userId || !query.userId.trim())) {
        dbQuery.status = { $nin: ["failed", "pending_payment"] };
      }
    }

    if (query.paymentMethod) {
      if (query.paymentMethod === "prepaid") {
        dbQuery.paymentMethod = { $ne: "cod" };
      } else {
        dbQuery.paymentMethod = query.paymentMethod;
      }
    }

    if (query.search && query.search.trim()) {
      const cleanSearch = query.search.trim();
      const strippedOrder = cleanSearch.replace(/^(order|ord|#|\s)+/i, "").trim();
      const escaped = cleanSearch.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      const digits = cleanSearch.replace(/[^0-9]/g, "");

      // Match shipments (AWB, Courier Name)
      let shipmentOrderIds: string[] = [];
      try {
        const { ShipmentModel } = await import("../shipping/shipment.model");
        const matchingShipments = await ShipmentModel.find({
          $or: [
            { awb: { $regex: escaped, $options: "i" } },
            { courierName: { $regex: escaped, $options: "i" } }
          ]
        }).select("orderId").limit(50).lean().exec();
        shipmentOrderIds = matchingShipments.map((s) => s.orderId).filter(Boolean);
      } catch {
        // graceful
      }

      // Match registered users (email, phone, fullName)
      let userOrderIds: string[] = [];
      try {
        const { UserModel } = await import("../user/user.model");
        const userOrConditions: any[] = [
          { email: { $regex: escaped, $options: "i" } },
          { firstName: { $regex: escaped, $options: "i" } },
          { lastName: { $regex: escaped, $options: "i" } },
          {
            $expr: {
              $regexMatch: {
                input: { $concat: ["$firstName", " ", "$lastName"] },
                regex: escaped,
                options: "i"
              }
            }
          }
        ];
        if (digits.length >= 4) {
          userOrConditions.push({ phone: { $regex: digits, $options: "i" } });
        }
        const matchingUsers = await UserModel.find({ $or: userOrConditions }).select("_id").limit(50).lean().exec();
        userOrderIds = matchingUsers.map((u) => String(u._id));
      } catch {
        // graceful
      }

      const searchOr: any[] = [];

      if (strippedOrder) {
        const escapedOrder = strippedOrder.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
        searchOr.push({ orderNumber: { $regex: escapedOrder, $options: "i" } });
      }

      if (digits.length >= 2 && !cleanSearch.includes("@")) {
        searchOr.push({ orderNumber: { $regex: digits, $options: "i" } });
      }

      if (mongoose.Types.ObjectId.isValid(cleanSearch)) {
        searchOr.push({ _id: new mongoose.Types.ObjectId(cleanSearch) });
      }

      searchOr.push(
        { orderNumber: { $regex: escaped, $options: "i" } },
        { "shippingAddress.fullName": { $regex: escaped, $options: "i" } },
        { "shippingAddress.phone": { $regex: escaped, $options: "i" } },
        { "shippingAddress.city": { $regex: escaped, $options: "i" } },
        { "shippingAddress.state": { $regex: escaped, $options: "i" } },
        { "shippingAddress.pincode": { $regex: escaped, $options: "i" } },
        { guestEmail: { $regex: escaped, $options: "i" } },
        { "items.name": { $regex: escaped, $options: "i" } },
        { "items.sku": { $regex: escaped, $options: "i" } }
      );

      // Multi-word full name support
      const words = cleanSearch.split(/\s+/).filter(Boolean);
      if (words.length > 1) {
        const wordRegexes = words.map((w: string) => w.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&"));
        searchOr.push({
          $and: wordRegexes.map((w: string) => ({ "shippingAddress.fullName": { $regex: w, $options: "i" } }))
        });
      }

      if (digits.length >= 4) {
        searchOr.push({ "shippingAddress.phone": { $regex: digits, $options: "i" } });
      }

      if (shipmentOrderIds.length > 0) {
        const validObjIds = shipmentOrderIds
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
          .map((id) => new mongoose.Types.ObjectId(id));
        if (validObjIds.length > 0) {
          searchOr.push({ _id: { $in: validObjIds } });
        }
        searchOr.push({ orderNumber: { $in: shipmentOrderIds } });
      }

      if (userOrderIds.length > 0) {
        searchOr.push({ userId: { $in: userOrderIds } });
      }

      if (dbQuery.$or) {
        const existingOr = dbQuery.$or;
        delete dbQuery.$or;
        dbQuery.$and = [...(dbQuery.$and || []), { $or: existingOr }, { $or: searchOr }];
      } else {
        dbQuery.$or = searchOr;
      }
    }
    if (query.userId) dbQuery.userId = query.userId;

    const result = await OrderRepository.findPaginated(dbQuery, page, limit);

    // Populate customer email and user details for user accounts if guestEmail is not on order
    const userIdsToFetch = result.items
      .filter((o: any) => !o.guestEmail && o.userId)
      .map((o: any) => o.userId);

    if (userIdsToFetch.length > 0) {
      try {
        const { UserModel } = await import("../user/user.model");
        const users = await UserModel.find({ _id: { $in: userIdsToFetch } }).select("email name phone").lean().exec();
        const userMap = new Map(users.map((u: any) => [String(u._id), u]));
        result.items.forEach((o: any) => {
          if (!o.guestEmail && o.userId && userMap.has(String(o.userId))) {
            const u = userMap.get(String(o.userId));
            (o as any).customerEmail = u.email;
            if (!o.shippingAddress?.fullName) {
              if (!o.shippingAddress) o.shippingAddress = {} as any;
              o.shippingAddress.fullName = u.name;
            }
          } else {
            (o as any).customerEmail = o.guestEmail || "";
          }
        });
      } catch (err) {
        // graceful
      }
    } else {
      result.items.forEach((o: any) => {
        (o as any).customerEmail = o.guestEmail || "";
      });
    }

    return result;
  }

  static async suggestAdmin(q: string) {
    if (!q || !q.trim() || q.trim().length < 2) return [];
    const cleanSearch = q.trim();
    const cacheKey = `order_suggest_${encodeURIComponent(cleanSearch.toLowerCase())}`;
    try {
      const cached = await getCache(cacheKey);
      if (cached && Array.isArray(cached)) return cached;
    } catch {
      // ignore
    }

    const { OrderModel } = await import("./order.model");
    const escaped = cleanSearch.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
    const strippedOrder = cleanSearch.replace(/^(order|ord|#|\s)+/i, "").trim();
    const digits = cleanSearch.replace(/[^0-9]/g, "");

    const searchOr: any[] = [];
    if (strippedOrder) {
      const escapedOrder = strippedOrder.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      searchOr.push({ orderNumber: { $regex: escapedOrder, $options: "i" } });

      // Normalize dash/space-less order searches like "ods4r2612100094" -> matches "OD-S4R-2612100094"
      const alnumOrder = strippedOrder.replace(/[^a-zA-Z0-9]/g, "");
      if (alnumOrder.length >= 2) {
        const dashTolerantRegex = alnumOrder.split("").join("[-\\s]*");
        searchOr.push({ orderNumber: { $regex: dashTolerantRegex, $options: "i" } });
      }
    }
    if (digits.length >= 2) {
      searchOr.push({ orderNumber: { $regex: digits, $options: "i" } });
    }
    if (mongoose.Types.ObjectId.isValid(cleanSearch)) {
      searchOr.push({ _id: new mongoose.Types.ObjectId(cleanSearch) });
    }

    searchOr.push(
      { orderNumber: { $regex: escaped, $options: "i" } },
      { "shippingAddress.fullName": { $regex: escaped, $options: "i" } },
      { "shippingAddress.phone": { $regex: escaped, $options: "i" } },
      { "shippingAddress.city": { $regex: escaped, $options: "i" } },
      { guestEmail: { $regex: escaped, $options: "i" } },
      { "items.name": { $regex: escaped, $options: "i" } },
      { "items.sku": { $regex: escaped, $options: "i" } }
    );

    if (digits.length >= 4) {
      searchOr.push({ "shippingAddress.phone": { $regex: digits, $options: "i" } });
    }

    const items = await OrderModel.find({ $or: searchOr })
      .select("_id orderNumber status paymentMethod pricing.total guestEmail userId shippingAddress.fullName shippingAddress.phone shippingAddress.city shippingAddress.state createdAt items.name items.image items.sku items.quantity")
      .sort({ createdAt: -1 })
      .limit(6)
      .lean()
      .exec();

    // Cache for 15s to prevent hammering MongoDB while typing
    try {
      await setCache(cacheKey, items, 15);
    } catch {
      // ignore
    }

    return items;
  }

  static async getAdminCounts() {
    const cacheKey = "admin_order_counts";
    const cached = await getCache(cacheKey);
    if (cached) {
      return cached;
    }

    const { OrderModel } = await import("./order.model");
    const [
      activeCount,
      failedCount,
      exchangeCount,
      cancelRequestCount,
      cancelledCount,
      prepaidCount,
      codCount,
      earliestOrder
    ] = await Promise.all([
      OrderModel.countDocuments({ status: { $nin: ["failed", "pending_payment"] } }).exec(),
      OrderModel.countDocuments({ status: { $in: ["failed", "pending_payment"] } }).exec(),
      OrderModel.countDocuments({
        $or: [
          { status: { $in: ["return_requested", "return_approved", "return_picked", "returned"] } },
          { "exchangeDetails.stage": { $exists: true } },
          { "exchanges.stage": { $exists: true } },
        ],
      }).exec(),
      OrderModel.countDocuments({
        "cancellationRequest.status": "pending",
        status: { $nin: ["cancelled", "refunded", "failed"] },
      }).exec(),
      OrderModel.countDocuments({ status: "cancelled" }).exec(),
      OrderModel.countDocuments({ status: { $nin: ["failed", "pending_payment"] }, paymentMethod: { $ne: "cod" } }).exec(),
      OrderModel.countDocuments({ status: { $nin: ["failed", "pending_payment"] }, paymentMethod: "cod" }).exec(),
      OrderModel.findOne({ status: { $nin: ["failed", "pending_payment"] } })
        .sort({ createdAt: 1 })
        .select("createdAt")
        .lean()
        .exec(),
    ]);

    const earliestOrderDate = (earliestOrder as any)?.createdAt
      ? new Date((earliestOrder as any).createdAt).toISOString().slice(0, 10)
      : null;

    const result = {
      activeCount,
      failedCount,
      exchangeCount,
      cancelRequestCount,
      cancelledCount,
      prepaidCount,
      codCount,
      earliestOrderDate,
    };

    await setCache(cacheKey, result, 20); // 20s TTL
    return result;
  }

  static async addNote(orderId: string, author: string, text: string) {
    const existing = await OrderRepository.findById(orderId);
    if (!existing) throw new AppError("Order not found", 404);
    const dbId = String((existing as any)._id || existing.id || orderId);
    const note = {
      text,
      author,
      timestamp: new Date()
    };
    const order = await OrderRepository.addNote(dbId, note);
    if (!order) throw new AppError("Order not found", 404);
    return order;
  }

  static async adminUpdateStatus(orderId: string, newStatus: string) {
    const allowedStatuses = [
      "pending_payment", "confirmed", "processing", "packed", "shipped", 
      "delivered", "cancelled", "failed", "refunded", 
      "return_requested", "return_approved", "return_picked", "returned"
    ];

    if (!allowedStatuses.includes(newStatus)) {
      throw new AppError(`Invalid status: ${newStatus}`, 400);
    }

    const order = await OrderRepository.findById(orderId);
    if (!order) throw new AppError("Order not found", 404);

    const activeConfirmedStatuses = ["confirmed", "processing", "packed", "shipped"];
    const wasConfirmed = activeConfirmedStatuses.includes(order.status);
    const isNowCancelledOrRefunded = newStatus === "cancelled" || newStatus === "refunded";

    if (wasConfirmed && isNowCancelledOrRefunded) {
      if (newStatus === "cancelled") {
        const edgSync = (order as any)?.edgistify;
        if (edgSync?.syncStatus === "syncing") {
          throw new ConflictError(
            "This order is currently syncing with Edgistify. Please wait a few seconds and try again."
          );
        }
        if (
          Array.isArray(edgSync?.submittedItems) &&
          edgSync.submittedItems.length > 0 &&
          edgSync.syncStatus !== "cancelled"
        ) {
          const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
          await EdgistifyService.cancelOrder(
            String((order as any)._id || order.id || orderId),
            undefined,
            "Cancelled by Store4Riders Admin",
            { throwOnReject: true }
          );
        }
      }
      await this.restoreInventoryAndCoupon(order);
    } else if ((order.status === "cancelled" || order.status === "refunded") && activeConfirmedStatuses.includes(newStatus)) {
      // Re-deduct stock & re-increment coupon if transitioning back to active
      if (order.items && order.items.length > 0) {
        for (const itm of order.items) {
          await ProductRepository.decrementStock(itm.productId, itm.variantId, itm.quantity);
          await ProductRepository.incrementSalesCount(itm.productId, itm.quantity);
        }
      }
      if (order.pricing?.couponCode) {
        await CouponService.incrementUsage(order.pricing.couponCode, order.userId);
      }
    }

    const dbId = String((order as any)._id || order.id || orderId);
    const deliveredAtUpdate =
      newStatus === "delivered"
        ? { deliveredAt: (order as any).deliveredAt || new Date() }
        : undefined;
    const updatedOrder = await OrderRepository.updateStatus(dbId, newStatus, deliveredAtUpdate);
    if (updatedOrder) {
      try {
        if (mongoose.connection?.readyState === 1) {
          const { OrderModel } = await import("./order.model");
          await OrderModel.findByIdAndUpdate(dbId, { $unset: { invoiceUrl: 1 } });
        }
      } catch {}

      if (newStatus === "shipped" && order.status !== "shipped") {
        void (async () => {
          const resolvedUser = order.userId
            ? await UserRepository.findById(order.userId).catch(() => null)
            : null;
          let shipmentMeta: { courierName?: string; awb?: string; trackingUrl?: string } = {};
          try {
            const { ShipmentRepository } = await import("../shipping/shipment.repository");
            if (this.isRepositoryAvailable(ShipmentRepository.findByOrderId)) {
              const shipments = await ShipmentRepository.findByOrderId(dbId);
              const activeForward = (shipments || []).find(
                (s: any) =>
                  s?.shipmentType !== "reverse" &&
                  !["CANCELLED", "FAILED", "RTO_INITIATED", "RTO_IN_TRANSIT", "RTO_DELIVERED"].includes(
                    String(s?.status || "").toUpperCase()
                  )
              );
              if (activeForward) {
                shipmentMeta = {
                  courierName: (activeForward as any).courierName || (activeForward as any).provider || undefined,
                  awb: (activeForward as any).awb || undefined,
                  trackingUrl: (activeForward as any).trackingUrl || undefined,
                };
              }
            }
          } catch {}
          const shippedTasks: Array<Promise<unknown>> = [
            sendOrderShippedWhatsAppOnce(order, shipmentMeta, resolvedUser, sendOrderShippedWhatsApp),
            this.dispatchOrderShippedEmailOnce(order, shipmentMeta, resolvedUser),
          ];
          if ((process.env.WHATSAPP_TEMPLATE_INVOICE_PDF || "").trim()) {
            shippedTasks.push(
              (async () => {
                try {
                  const { InvoiceGenerator } = await import("../../core/utils/invoiceGenerator");
                  const invoiceUrl = await InvoiceGenerator.generateAndSaveInvoice(order);
                  if (invoiceUrl) {
                    const invRes = await sendInvoicePdfWhatsApp(order, invoiceUrl, resolvedUser);
                    if (invRes?.sent) {
                      void clearOrderNotificationIssue(dbId, "invoice_wa");
                      if (mongoose.Types.ObjectId.isValid(dbId) && mongoose.connection?.readyState === 1) {
                        const { OrderModel } = await import("./order.model");
                        await OrderModel.updateOne(
                          { _id: dbId },
                          {
                            $push: {
                              whatsappMessages: {
                                direction: "outbound",
                                text: `Invoice PDF sent on WhatsApp (#${order?.orderNumber || dbId})`,
                                sender: "system",
                                timestamp: new Date(),
                              },
                            },
                          }
                        ).catch(() => {});
                      }
                      try {
                        const { adminEventHub } = await import("../../core/events/adminEventHub");
                        adminEventHub.publish("ORDER_UPDATED", { orderId: dbId, orderNumber: order?.orderNumber });
                      } catch {}
                    } else if (invRes?.reason) {
                      void recordOrderNotificationIssue(
                        dbId,
                        "invoice_wa",
                        invRes.skipped ? "skipped" : "failed",
                        invRes.reason,
                        order?.orderNumber
                      );
                    }
                  }
                } catch (err: any) {
                  logger.warn(
                    `[OrderService] Failed to send WhatsApp invoice PDF for #${order?.orderNumber || dbId}:`,
                    err?.message || err
                  );
                }
              })()
            );
          }
          await Promise.allSettled(shippedTasks);
        })().catch(() => {});
      }

      if (newStatus === "delivered" && order.status !== "delivered") {
        void (async () => {
          const resolvedUser = order.userId
            ? await UserRepository.findById(order.userId).catch(() => null)
            : null;
          await Promise.allSettled([
            sendOrderDeliveredWhatsAppOnce(order, resolvedUser, sendOrderDeliveredWhatsApp),
            this.dispatchOrderDeliveredEmailOnce(order, resolvedUser),
          ]);
        })().catch(() => {});
      }

      if (newStatus === "cancelled" && order.status !== "cancelled") {
        // Resolve any pending customer cancellation request so it leaves the Cancel Requests queue
        if ((order as any).cancellationRequest?.status === "pending") {
          try {
            if (mongoose.connection?.readyState === 1) {
              const { OrderModel } = await import("./order.model");
              await OrderModel.findByIdAndUpdate(dbId, {
                $set: {
                  "cancellationRequest.status": "approved",
                  "cancellationRequest.reviewedAt": new Date(),
                  "cancellationRequest.reviewedBy": "admin",
                },
              }).exec();
            }
          } catch {}
        }

        let pendingRefundAmount = 0;
        try {
          const pSummary = await this.buildPaymentSummaryForOrder(order);
          pendingRefundAmount = Number(pSummary?.refundableAmount || 0);
          if (pSummary && pendingRefundAmount > 0 && typeof OrderRepository.addNote === "function") {
            await OrderRepository.addNote(dbId, {
              text: `Order marked Cancelled by staff — ${pSummary.gateway.toUpperCase()} still holds refundable INR ${pendingRefundAmount}. Admin must click 'Issue Refund' (order_cancelled WhatsApp & Email will be sent after refund is issued).`,
              author: "system",
              timestamp: new Date(),
            });
          }
        } catch {}

        // Only send order_cancelled WA + Email immediately if no refund is pending.
        // For prepaid / Partial COD orders, it fires once Admin processes the refund in adminRefundOrder.
        if (pendingRefundAmount <= 0) {
          void (async () => {
            const resolvedUser = order.userId
              ? await UserRepository.findById(order.userId).catch(() => null)
              : null;
            const cancelReason = (order as any).cancelReason || "Cancelled by Store4Riders team";
            await Promise.allSettled([
              sendOrderCancelledWhatsAppOnce(order, cancelReason, resolvedUser, sendOrderCancelledWhatsApp),
              this.dispatchOrderCancelledEmailOnce(order, cancelReason, resolvedUser),
            ]);
          })().catch(() => {});
        }
      }
    }
    await this.invalidateAdminCountsCache();
    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("ORDER_STATUS_CHANGED", {
        orderId: dbId,
        status: newStatus,
      });
    } catch {}

    return updatedOrder;
  }

  static async adminDeleteOrder(orderId: string) {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new AppError("Order not found", 404);
    }
    const dbId = String((order as any)._id || order.id || orderId);
    await OrderRepository.deleteById(dbId);
    return true;
  }

  private static async invalidateAdminCountsCache() {
    try {
      await deleteCache("admin_order_counts");
    } catch {}
  }

  private static resolveExchangeDetails(
    order: IOrder,
    configuredShippingFee: number,
    exchangeId?: string
  ): IExchangeDetails {
    const exchangesList = Array.isArray((order as any).exchanges) ? (order as any).exchanges : [];
    if (exchangeId && exchangesList.length > 0) {
      const matched = exchangesList.find((ex: any) => ex?.exchangeId === exchangeId);
      if (matched) {
        return { ...matched };
      }
    }

    if (order.exchangeDetails && (!exchangeId || order.exchangeDetails.exchangeId === exchangeId)) {
      return { ...order.exchangeDetails };
    }

    if (exchangesList.length > 0) {
      const active =
        exchangesList.find((ex: any) => !["completed", "rejected", "qc_failed"].includes(ex?.stage)) ||
        exchangesList[exchangesList.length - 1];
      if (active) return { ...active };
    }

    const returnNote = findExchangeRequestNote(order.notes);
    const parsed = parseExchangeNote(returnNote?.text);
    const inferred = inferExchangeProgressFromNotes(order.notes, order.status, configuredShippingFee);

    return {
      stage: inferred.stage as IExchangeDetails["stage"],
      reasonType: parsed.reasonType || "Exchange Requested",
      desiredReplacement: parsed.replacementRequirement || "",
      customerNote: parsed.customerNote || "",
      requestedItemNames: parsed.itemsList || "",
      requestedAt: returnNote?.timestamp || order.updatedAt || new Date(),
      reverseAwb: inferred.reverseAwb || undefined,
      qcStatus: inferred.qcStatus,
      qcNotes: inferred.qcNotes || undefined,
      rejectionReason: inferred.rejectionReason || undefined,
      replacementAwb: inferred.replacementAwb || undefined,
      shippingFee: inferred.shippingFee,
      shippingFeeStatus: inferred.shippingFeeStatus as IExchangeDetails["shippingFeeStatus"],
    };
  }

  private static computeAggregateExchangeOrderStatus(
    order: IOrder,
    updatedExchange: IExchangeDetails,
    singleExchangeFallbackStatus: string
  ): string {
    const existingList: IExchangeDetails[] = Array.isArray((order as any).exchanges)
      ? [...(order as any).exchanges]
      : [];

    if (existingList.length === 0) {
      return singleExchangeFallbackStatus;
    }

    const targetId = updatedExchange.exchangeId;
    if (targetId) {
      const idx = existingList.findIndex((ex) => ex?.exchangeId === targetId);
      if (idx >= 0) existingList[idx] = updatedExchange;
      else existingList.push(updatedExchange);
    } else {
      existingList[existingList.length - 1] = updatedExchange;
    }

    if (existingList.length <= 1) {
      return singleExchangeFallbackStatus;
    }

    const stages = existingList.map((ex) => ex.stage);
    if (stages.some((s) => ["picked_up", "qc_passed", "fee_settled", "replacement_dispatched"].includes(s))) {
      return "return_picked";
    }
    if (stages.includes("approved")) return "return_approved";
    if (stages.includes("requested")) return "return_requested";
    if (stages.includes("completed")) return "returned";
    return "delivered";
  }

  private static matchOrderItemForExchange(orderItem: any, reqItem: any): boolean {
    const reqOrderItemId = reqItem?.orderItemId ? String(reqItem.orderItemId) : "";
    const oiId = String(orderItem?._id || orderItem?.id || "");
    if (reqOrderItemId && oiId && reqOrderItemId === oiId) return true;

    const reqProdId = reqItem?.productId ? String(reqItem.productId) : "";
    const oiProdId = String(orderItem?.productId || "");
    if (reqProdId && oiProdId && reqProdId === oiProdId) {
      const reqVar = reqItem?.variantId ? String(reqItem.variantId).toLowerCase() : "";
      const oiVar = orderItem?.variantId ? String(orderItem.variantId).toLowerCase() : "";
      if (reqVar) return reqVar === oiVar;
      const reqSku = reqItem?.sku ? String(reqItem.sku).toLowerCase() : "";
      const oiSku = orderItem?.sku ? String(orderItem.sku).toLowerCase() : "";
      if (reqSku) return reqSku === oiSku;
      return true;
    }
    return false;
  }

  private static async applyExchangeFeeCapture(
    order: IOrder,
    payment: any,
    gatewayPaymentId: string,
    session?: any
  ) {
    const orderIdStr = String((order as any)._id || order.id);
    const paymentIdStr = String((payment as any)._id || payment.id);
    const exchangesList = Array.isArray((order as any).exchanges) ? (order as any).exchanges : [];
    const matchedByGateway = exchangesList.find(
      (ex: any) => ex?.shippingFeeGatewayOrderId && ex.shippingFeeGatewayOrderId === payment.gatewayOrderId
    );
    const existing = this.resolveExchangeDetails(
      order,
      Number(payment.amount) || 0,
      matchedByGateway?.exchangeId
    );

    const transitioned = await PaymentRepository.atomicStatusTransition(
      paymentIdStr,
      ["created", "pending", "failed"],
      "captured",
      { gatewayPaymentId },
      session
    );

    if (!transitioned && existing.shippingFeeStatus === "paid_online") {
      return order;
    }

    const nextStage =
      existing.stage === "replacement_dispatched" || existing.stage === "completed"
        ? existing.stage
        : "fee_settled";

    const updatedExchange: IExchangeDetails = {
      ...existing,
      qcStatus: existing.qcStatus === "failed" ? "failed" : "passed",
      shippingFee: typeof payment.amount === "number" ? payment.amount : existing.shippingFee,
      shippingFeeStatus: "paid_online",
      shippingFeeCollectionMode: "online",
      shippingFeePaymentMethod: payment.gateway,
      shippingFeePaymentRef: gatewayPaymentId,
      shippingFeeGatewayOrderId: payment.gatewayOrderId,
      shippingFeePaidAt: new Date(),
      stage: nextStage,
    };

    const note = {
      text: `Exchange shipping fee of Rs. ${updatedExchange.shippingFee} paid online via ${String(payment.gateway || "online").toUpperCase()} (Ref: ${gatewayPaymentId}). Ready for replacement dispatch.`,
      author: order.userId || "customer",
      timestamp: new Date(),
    };

    const updated = await OrderRepository.updateExchangeDetails(
      orderIdStr,
      updatedExchange,
      undefined,
      note,
      session
    );
    await this.invalidateAdminCountsCache();

    const customerEmail = this.resolveOrderEmailRecipient(order);
    if (customerEmail) {
      addEmailJob(
        customerEmail,
        `Exchange Shipping Fee Received — Order #${order.orderNumber}`,
        renderTransactionalNoticeEmail({
          title: "Exchange Shipping Fee Received",
          customerName: order.shippingAddress?.fullName,
          tone: "success",
          paragraphs: [
            `We have received your 2-way exchange shipping fee of Rs. ${updatedExchange.shippingFee} for Order #${order.orderNumber}.`,
            `Our warehouse team is preparing your replacement parcel and will share tracking details once dispatched.`,
          ],
          highlightBox: `Order: #${order.orderNumber} | Payment Ref: ${gatewayPaymentId}`,
        })
      );
    }
    void sendExchangeUpdateWhatsApp(order, {
      stageLabel: "Exchange Fee Received",
      details: `Rs. ${updatedExchange.shippingFee} received (Ref: ${gatewayPaymentId})`,
    }).catch(() => {});

    return updated;
  }

  static async requestReturn(
    orderId: string,
    userId: string,
    reason: string,
    images?: string[],
    items?: Array<{
      orderItemId?: string;
      productId: string;
      variantId?: string;
      sku?: string;
      name?: string;
      quantity?: number;
      desiredReplacement?: string;
    }>
  ) {
    const order = await OrderRepository.findById(orderId);
    if (!order || !order.userId || String(order.userId) !== String(userId)) {
      throw new AppError("Order not found", 404);
    }

    const hasStructuredItems = Array.isArray(items) && items.length > 0;
    const isDeliveredOrExchanging = [
      "delivered",
      "return_requested",
      "return_approved",
      "return_picked",
      "returned",
    ].includes(order.status);

    if (hasStructuredItems ? !isDeliveredOrExchanging : order.status !== "delivered") {
      throw new AppError("Only delivered orders can be exchanged", 400);
    }

    const settings = await SettingRepository.getSettings();
    const windowDays = typeof settings.returnWindowDays === "number" ? settings.returnWindowDays : 7;
    const windowReferenceDate = (order as any).deliveredAt || (order as any).updatedAt;
    const windowStatus = getExchangeWindowStatus(windowReferenceDate, windowDays);
    if (!windowStatus.allowed) {
      if (windowStatus.reason === "disabled") {
        throw new AppError("Exchanges are currently disabled per store policy", 400);
      }
      throw new AppError(`Exchange window of ${windowDays} days has expired for this order`, 400);
    }

    const orderItems = Array.isArray(order.items) ? order.items : [];
    const existingExchanges: IExchangeDetails[] = Array.isArray((order as any).exchanges)
      ? (order as any).exchanges
      : order.exchangeDetails?.stage
      ? [order.exchangeDetails]
      : [];

    const resolveProductForExchange = async (orderItem: any) => {
      try {
        if (orderItem?.productId) {
          const byId = await ProductRepository.findById(String(orderItem.productId));
          if (byId) return byId;
        }
        if (orderItem?.sku) {
          const bySku = await ProductRepository.findBySkus([String(orderItem.sku)]);
          if (Array.isArray(bySku) && bySku.length > 0) return bySku[0];
        }
      } catch {
        // Fall back to order item snapshot metadata if product lookup is unavailable
      }
      return undefined;
    };

    let resolvedExchangeItems: IExchangeItem[] | undefined;
    if (hasStructuredItems) {
      resolvedExchangeItems = [];
      for (const reqItem of items!) {
        const matchedOrderItem = orderItems.find((oi: any) => this.matchOrderItemForExchange(oi, reqItem));
        if (!matchedOrderItem) {
          throw new ValidationError(`Item ${reqItem.name || reqItem.productId} does not belong to this order`);
        }

        // Enforce Store4Riders Exchange & Replacement Policy (no spares, hygiene items, sale/clearance, decals, etc.)
        const prod = await resolveProductForExchange(matchedOrderItem);
        const eligibility = getOrderItemExchangeEligibility(matchedOrderItem, prod);
        if (!eligibility.eligible) {
          throw new ValidationError(
            `${matchedOrderItem.name} is not eligible for exchange. ${eligibility.reason}`
          );
        }

        // Prevent duplicate active or completed exchange on the same item
        const alreadyCovered = existingExchanges.some((ex) => {
          if (ex.stage === "rejected" || ex.stage === "qc_failed") return false;
          if (Array.isArray(ex.items) && ex.items.length > 0) {
            return ex.items.some((exItm) => this.matchOrderItemForExchange(matchedOrderItem, exItm));
          }
          // Legacy order-level exchange without structured items covers all order items
          return true;
        });

        if (alreadyCovered) {
          throw new ValidationError(
            `${matchedOrderItem.name} already has an active or completed exchange request.`
          );
        }

        resolvedExchangeItems.push({
          orderItemId: String((matchedOrderItem as any)._id || matchedOrderItem.id || "") || undefined,
          productId: String(matchedOrderItem.productId),
          ...(matchedOrderItem.variantId ? { variantId: matchedOrderItem.variantId } : {}),
          ...(matchedOrderItem.variantLabel ? { variantLabel: matchedOrderItem.variantLabel } : {}),
          sku: matchedOrderItem.sku || reqItem.sku || "EXCHANGE",
          name: matchedOrderItem.name,
          quantity: Math.min(matchedOrderItem.quantity || 1, reqItem.quantity || matchedOrderItem.quantity || 1),
          unitPrice: matchedOrderItem.unitPrice,
          ...(matchedOrderItem.image ? { image: matchedOrderItem.image } : {}),
          ...(reqItem.desiredReplacement ? { desiredReplacement: reqItem.desiredReplacement } : {}),
        });
      }
    } else if (orderItems.length > 0) {
      // Legacy order-level exchange request without explicit item selection:
      // block when every item in the order is non-exchangeable per store policy.
      const eligibilityResults = [];
      for (const oi of orderItems) {
        const prod = await resolveProductForExchange(oi);
        eligibilityResults.push({
          item: oi,
          eligibility: getOrderItemExchangeEligibility(oi, prod),
        });
      }
      const hasAnyEligible = eligibilityResults.some((r) => r.eligibility.eligible);
      if (!hasAnyEligible) {
        const firstBlocked = eligibilityResults[0];
        throw new ValidationError(
          `${firstBlocked.item?.name || "This item"} is not eligible for exchange. ${firstBlocked.eligibility.reason}`
        );
      }
    }

    const parsed = parseExchangeNote(reason);
    const exchangeId = `ex_${crypto.randomUUID().slice(0, 8)}`;

    const computedItemNames = resolvedExchangeItems?.length
      ? resolvedExchangeItems
          .map((i) => {
            const variantDisplay = resolveOrderItemVariantDisplay(i);
            return `${i.name}${variantDisplay ? ` [${variantDisplay}]` : ""}`;
          })
          .join(", ")
      : parsed.itemsList || order.items?.map((i: any) => i.name).join(", ");

    // Do NOT auto-charge or pre-assign any re-shipping fee when the customer raises a request.
    // Admin decides whether a fee applies (online / COD / waived) only during review / post Warehouse QC.
    const exchangeDetails: IExchangeDetails = {
      exchangeId,
      ...(resolvedExchangeItems?.length ? { items: resolvedExchangeItems } : {}),
      stage: "requested",
      reasonType: parsed.reasonType || "Exchange Requested",
      desiredReplacement: parsed.replacementRequirement || "",
      customerNote: parsed.customerNote || reason,
      requestedItemNames: computedItemNames,
      requestedAt: new Date(),
      qcStatus: "pending",
      shippingFee: 0,
      shippingFeeStatus: "pending",
    };

    const dbId = (order as any)._id?.toString() || order.id || orderId;
    const note = {
      text: `Exchange requested: ${reason}`,
      author: userId,
      timestamp: new Date(),
    };

    const nextOrderStatus = this.computeAggregateExchangeOrderStatus(
      order,
      exchangeDetails,
      "return_requested"
    );

    const updated = await OrderRepository.updateExchangeDetails(dbId, exchangeDetails, nextOrderStatus, note);
    await this.invalidateAdminCountsCache();
    return updated;
  }

  static async adminHandleReturn(
    orderId: string,
    action: string,
    adminNote?: string,
    options?: {
      exchangeId?: string;
      shippingFee?: number;
      reverseCourier?: string;
      reverseAwb?: string;
      reverseTrackingUrl?: string;
      warehouseId?: string;
      triggerCourier?: "none" | "shiprocket" | "delhivery" | "xpressbees" | "manual";
    }
  ) {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new AppError("Order not found", 404);
    }

    const dbId = (order as any)._id?.toString() || order.id || orderId;
    const baseDetails = this.resolveExchangeDetails(order, 0, options?.exchangeId);

    const hasRequestedExchange =
      order.status === "return_requested" ||
      (Array.isArray((order as any).exchanges) &&
        baseDetails.stage === "requested" &&
        ["return_requested", "return_approved", "return_picked", "returned"].includes(order.status));

    if (!hasRequestedExchange) {
      throw new AppError("Order is not in return_requested status", 400);
    }

    if (action === "reject") {
      const rejectionReason = adminNote?.trim() || "Exchange request rejected per store policy guidelines.";
      const alreadyPaidOnReject = ["paid_online", "paid_manual"].includes(baseDetails.shippingFeeStatus);
      const updatedExchange: IExchangeDetails = {
        ...baseDetails,
        stage: "rejected",
        rejectionReason,
        ...(alreadyPaidOnReject ? {} : { shippingFee: 0 }),
      };
      const nextStatus = this.computeAggregateExchangeOrderStatus(order, updatedExchange, "delivered");
      const updated = await OrderRepository.updateExchangeDetails(dbId, updatedExchange, nextStatus, {
        text: `Exchange rejected. Reason: ${rejectionReason}`,
        author: "Admin",
        timestamp: new Date(),
      });
      await this.invalidateAdminCountsCache();
      return updated;
    }

    const effectiveFee =
      typeof options?.shippingFee === "number" && options.shippingFee >= 0
        ? options.shippingFee
        : baseDetails.shippingFee;

    let reverseMeta: Partial<IExchangeDetails> = {};
    let reverseLog = "";

    const edgSyncForExchange = (order as any)?.edgistify;
    const submittedEdgItems: any[] = Array.isArray(edgSyncForExchange?.submittedItems)
      ? edgSyncForExchange.submittedItems
      : [];
    let exchangeItemsForInternalCourier = baseDetails.items;
    let edgReturnNote = "";
    if (submittedEdgItems.length > 0) {
      const reqExchangeItems =
        Array.isArray(baseDetails.items) && baseDetails.items.length > 0 ? baseDetails.items : order.items || [];
      const edgExchangeLines = reqExchangeItems.filter((oi: any) =>
        submittedEdgItems.some((sub: any) => this.matchesEdgistifySubmittedItem(oi, sub))
      );
      const ownExchangeLines = reqExchangeItems.filter(
        (oi: any) => !submittedEdgItems.some((sub: any) => this.matchesEdgistifySubmittedItem(oi, sub))
      );
      if (edgExchangeLines.length > 0) {
        const { EdgistifyService } = await import("../../core/fulfillment/edgistify.service");
        const edgRetRes = await EdgistifyService.returnOrder(
          dbId,
          edgExchangeLines.map((l: any) => ({
            sku: l.sku,
            productId: l.productId,
            variantId: l.variantId,
            quantity: l.quantity,
            reason: adminNote?.trim() || baseDetails.reasonType || "Customer exchange request",
          })),
          adminNote?.trim() || baseDetails.reasonType || "Customer exchange request",
          { throwOnReject: true }
        );
        if (edgRetRes.ok && !edgRetRes.skipped) {
          edgReturnNote = ` Edgistify return initiated for ${edgExchangeLines.map((l: any) => l.sku).join(", ")}.`;
        }
      }
      exchangeItemsForInternalCourier = ownExchangeLines;
    }

    const hasInternalExchangeItems =
      submittedEdgItems.length === 0 || (Array.isArray(exchangeItemsForInternalCourier) && exchangeItemsForInternalCourier.length > 0);
    const triggerProvider = options?.triggerCourier;
    if (
      hasInternalExchangeItems &&
      (triggerProvider === "shiprocket" ||
      triggerProvider === "delhivery" ||
      triggerProvider === "xpressbees")
    ) {
      const { ShipmentService } = await import("../shipping/shipment.service");
      const rev = await ShipmentService.createExchangeReverseShipment({
        orderId: dbId,
        provider: triggerProvider,
        ...(options?.warehouseId ? { warehouseId: options.warehouseId } : {}),
        ...(exchangeItemsForInternalCourier?.length ? { exchangeItems: exchangeItemsForInternalCourier } : {}),
      });
      reverseMeta = {
        reverseCourier: rev.courierName || `${triggerProvider.toUpperCase()} Reverse`,
        reverseAwb: rev.awb,
        reverseTrackingUrl: rev.trackingUrl,
        reverseShipmentId: rev.shipment?._id ? String(rev.shipment._id) : undefined,
        reverseStatus: "scheduled",
      };
      reverseLog = rev.awb
        ? ` Reverse pickup AWB: ${rev.awb} (${reverseMeta.reverseCourier}).`
        : ` Reverse pickup pushed to ${triggerProvider.toUpperCase()}.`;
    } else if (hasInternalExchangeItems && triggerProvider === "manual" && options?.reverseCourier && options?.reverseAwb) {
      const { ShipmentService } = await import("../shipping/shipment.service");
      const rev = await ShipmentService.createExchangeReverseShipment({
        orderId: dbId,
        provider: "manual",
        courierName: options.reverseCourier,
        awb: options.reverseAwb,
        trackingUrl: options.reverseTrackingUrl,
        ...(options?.warehouseId ? { warehouseId: options.warehouseId } : {}),
        ...(exchangeItemsForInternalCourier?.length ? { exchangeItems: exchangeItemsForInternalCourier } : {}),
      });
      reverseMeta = {
        reverseCourier: rev.courierName,
        reverseAwb: rev.awb,
        reverseTrackingUrl: rev.trackingUrl,
        reverseShipmentId: rev.shipment?._id ? String(rev.shipment._id) : undefined,
        reverseStatus: "scheduled",
      };
      reverseLog = ` Reverse pickup AWB: ${rev.awb} (${rev.courierName}).`;
    }
    reverseLog = `${edgReturnNote}${reverseLog}`;

    const hasExplicitFeeOption = typeof options?.shippingFee === "number" && options.shippingFee >= 0;
    const updatedExchange: IExchangeDetails = {
      ...baseDetails,
      ...reverseMeta,
      stage: "approved",
      approvedAt: new Date(),
      qcStatus: "pending",
      shippingFee: effectiveFee,
      shippingFeeStatus:
        hasExplicitFeeOption && effectiveFee === 0
          ? "waived"
          : effectiveFee > 0 && baseDetails.shippingFeeStatus === "waived"
          ? "pending"
          : baseDetails.shippingFeeStatus,
    };

    const noteText = adminNote ? `Exchange approved. Note: ${adminNote}${reverseLog}` : `Exchange approved.${reverseLog}`;
    const nextStatus = this.computeAggregateExchangeOrderStatus(order, updatedExchange, "return_approved");
    const updated = await OrderRepository.updateExchangeDetails(dbId, updatedExchange, nextStatus, {
      text: noteText,
      author: "Admin",
      timestamp: new Date(),
    });
    await this.invalidateAdminCountsCache();
    return updated;
  }

  static async adminExchangePickup(
    orderId: string,
    payload: {
      exchangeId?: string;
      action: "schedule_reverse" | "mark_picked_up" | "update_tracking";
      provider?: "shiprocket" | "delhivery" | "xpressbees" | "manual";
      reverseCourier?: string;
      reverseAwb?: string;
      reverseTrackingUrl?: string;
      warehouseId?: string;
      weightKg?: number;
      length?: number;
      breadth?: number;
      height?: number;
    }
  ) {
    const order = await OrderRepository.findById(orderId);
    if (!order) throw new NotFoundError("Order");

    const dbId = (order as any)._id?.toString() || order.id || orderId;
    const details = this.resolveExchangeDetails(order, 0, payload.exchangeId);

    const canUpdatePickup =
      ["return_approved", "return_picked"].includes(order.status) ||
      ["approved", "picked_up"].includes(details.stage);

    if (!canUpdatePickup) {
      throw new ValidationError("Order must be in Exchange Approved or Picked Up state for reverse pickup updates");
    }

    if (payload.action === "schedule_reverse") {
      const { ShipmentService } = await import("../shipping/shipment.service");
      const rev = await ShipmentService.createExchangeReverseShipment({
        orderId: dbId,
        provider: payload.provider || "shiprocket",
        warehouseId: payload.warehouseId,
        courierName: payload.reverseCourier,
        awb: payload.reverseAwb,
        trackingUrl: payload.reverseTrackingUrl,
        ...(details.items?.length ? { exchangeItems: details.items } : {}),
        weightKg: payload.weightKg,
        length: payload.length,
        breadth: payload.breadth,
        height: payload.height,
      });

      const updatedExchange: IExchangeDetails = {
        ...details,
        reverseCourier: rev.courierName,
        reverseAwb: rev.awb,
        reverseTrackingUrl: rev.trackingUrl,
        reverseShipmentId: rev.shipment?._id ? String(rev.shipment._id) : details.reverseShipmentId,
        reverseStatus: "scheduled",
      };

      const updated = await OrderRepository.updateExchangeDetails(dbId, updatedExchange, undefined, {
        text: rev.awb
          ? `Reverse pickup scheduled via ${rev.courierName} (AWB: ${rev.awb})`
          : `Reverse pickup order created in ${rev.courierName || "Shiprocket"}`,
        author: "Admin",
        timestamp: new Date(),
      });
      await this.invalidateAdminCountsCache();
      return updated;
    }

    if (payload.action === "update_tracking") {
      const updatedExchange: IExchangeDetails = {
        ...details,
        ...(payload.reverseCourier ? { reverseCourier: payload.reverseCourier.trim() } : {}),
        ...(payload.reverseAwb ? { reverseAwb: payload.reverseAwb.trim() } : {}),
        ...(payload.reverseTrackingUrl !== undefined ? { reverseTrackingUrl: payload.reverseTrackingUrl.trim() } : {}),
        reverseStatus: details.reverseStatus || "scheduled",
      };
      return await OrderRepository.updateExchangeDetails(dbId, updatedExchange, undefined, {
        text: `Reverse tracking updated (${updatedExchange.reverseCourier || "Courier"}: ${updatedExchange.reverseAwb || "N/A"})`,
        author: "Admin",
        timestamp: new Date(),
      });
    }

    // mark_picked_up
    const updatedExchange: IExchangeDetails = {
      ...details,
      ...(payload.reverseCourier ? { reverseCourier: payload.reverseCourier.trim() } : {}),
      ...(payload.reverseAwb ? { reverseAwb: payload.reverseAwb.trim() } : {}),
      stage: details.qcStatus === "passed" ? details.stage : "picked_up",
      reverseStatus: "picked_up",
      pickedUpAt: new Date(),
    };
    const nextStatus = this.computeAggregateExchangeOrderStatus(order, updatedExchange, "return_picked");
    const updated = await OrderRepository.updateExchangeDetails(dbId, updatedExchange, nextStatus, {
      text: `Courier picked up exchange parcel from customer${updatedExchange.reverseAwb ? ` (AWB: ${updatedExchange.reverseAwb})` : ""}. In transit to warehouse for QC.`,
      author: "Admin",
      timestamp: new Date(),
    });
    await this.invalidateAdminCountsCache();
    return updated;
  }

  static async adminSubmitExchangeQc(
    orderId: string,
    adminUserId: string,
    payload: {
      exchangeId?: string;
      result: "passed" | "failed";
      tagsIntact: boolean;
      unusedCondition: boolean;
      packagingIntact: boolean;
      qcNotes: string;
      shippingFee?: number;
      feeCollectionMode?: "online" | "cod" | "waived";
    }
  ) {
    const order = await OrderRepository.findById(orderId);
    if (!order) throw new NotFoundError("Order");

    const dbId = (order as any)._id?.toString() || order.id || orderId;
    const details = this.resolveExchangeDetails(order, 0, payload.exchangeId);

    const canPerformQc =
      ["return_approved", "return_picked"].includes(order.status) ||
      ["approved", "picked_up"].includes(details.stage);

    if (!canPerformQc) {
      throw new ValidationError("QC inspection can only be performed on approved or picked-up exchange orders");
    }

    if (details.stage === "replacement_dispatched" || details.stage === "completed") {
      throw new ValidationError("Replacement is already dispatched or completed");
    }

    const requestedMode = payload.feeCollectionMode;
    const effectiveFee =
      requestedMode === "waived"
        ? 0
        : typeof payload.shippingFee === "number" && payload.shippingFee >= 0
        ? payload.shippingFee
        : details.shippingFee;

    const alreadyPaid = ["paid_online", "paid_manual"].includes(details.shippingFeeStatus);

    if (payload.result === "failed") {
      const updatedExchange: IExchangeDetails = {
        ...details,
        stage: "qc_failed",
        qcStatus: "failed",
        qcChecklist: {
          tagsIntact: payload.tagsIntact,
          unusedCondition: payload.unusedCondition,
          packagingIntact: payload.packagingIntact,
        },
        qcNotes: payload.qcNotes,
        qcInspectedAt: new Date(),
        qcInspectedBy: adminUserId,
        reverseStatus: "delivered_to_hub",
        rejectionReason: payload.qcNotes,
        ...(alreadyPaid ? {} : { shippingFee: 0 }),
      };
      const nextStatus = this.computeAggregateExchangeOrderStatus(order, updatedExchange, "return_picked");
      const updated = await OrderRepository.updateExchangeDetails(dbId, updatedExchange, nextStatus, {
        text: `Warehouse QC FAILED: ${payload.qcNotes}`,
        author: "Admin",
        timestamp: new Date(),
      });
      await this.invalidateAdminCountsCache();

      const customerEmail = this.resolveOrderEmailRecipient(order);
      if (customerEmail) {
        addEmailJob(
          customerEmail,
          `Exchange Quality Inspection Update — Order #${order.orderNumber}`,
          renderTransactionalNoticeEmail({
            title: "Exchange Quality Inspection Update",
            customerName: order.shippingAddress?.fullName,
            tone: "danger",
            paragraphs: [
              `Your exchange parcel for Order #${order.orderNumber} did not pass our warehouse quality inspection.`,
              `Our support team will contact you shortly regarding the next steps for returning your parcel.`,
            ],
            highlightBox: `Inspection Note: ${payload.qcNotes}`,
          })
        );
      }
      void sendExchangeUpdateWhatsApp(order, {
        stageLabel: "Exchange QC Update",
        details: payload.qcNotes || "Did not pass warehouse inspection",
      }).catch(() => {});

      return updated;
    }

    if (requestedMode === "cod" && effectiveFee <= 0) {
      throw new ValidationError("COD exchange shipping fee must be greater than Rs. 0.");
    }
    if (requestedMode === "online" && effectiveFee <= 0) {
      throw new ValidationError("Please enter a shipping fee greater than Rs. 0, or choose Waive Fee.");
    }

    let finalFeeStatus = details.shippingFeeStatus;
    let collectionMode: "online" | "cod" | "waived" = details.shippingFeeCollectionMode || "online";
    let paymentMethodVal = details.shippingFeePaymentMethod;

    if (alreadyPaid) {
      finalFeeStatus = details.shippingFeeStatus;
    } else if (effectiveFee <= 0 || requestedMode === "waived") {
      finalFeeStatus = "waived";
      collectionMode = "waived";
      paymentMethodVal = "waived";
    } else if (requestedMode === "cod" || (!requestedMode && details.shippingFeeStatus === "cod_on_replacement")) {
      finalFeeStatus = "cod_on_replacement";
      collectionMode = "cod";
      paymentMethodVal = "cod";
    } else {
      finalFeeStatus = "pending";
      collectionMode = "online";
    }

    const nextStage = finalFeeStatus === "pending" ? "qc_passed" : "fee_settled";

    const updatedExchange: IExchangeDetails = {
      ...details,
      stage: nextStage,
      qcStatus: "passed",
      qcChecklist: {
        tagsIntact: payload.tagsIntact,
        unusedCondition: payload.unusedCondition,
        packagingIntact: payload.packagingIntact,
      },
      qcNotes: payload.qcNotes,
      qcInspectedAt: new Date(),
      qcInspectedBy: adminUserId,
      reverseStatus: "delivered_to_hub",
      pickedUpAt: details.pickedUpAt || new Date(),
      shippingFee: effectiveFee,
      shippingFeeStatus: finalFeeStatus,
      shippingFeeCollectionMode: collectionMode,
      shippingFeePaymentMethod: paymentMethodVal,
    };

    const noteText =
      finalFeeStatus === "pending"
        ? `Warehouse QC PASSED (${payload.qcNotes}). Awaiting 2-way courier fee of Rs. ${effectiveFee} (Online Pay) from customer.`
        : finalFeeStatus === "cod_on_replacement"
        ? `Warehouse QC PASSED (${payload.qcNotes}). Exchange shipping fee set as COD ON REPLACEMENT PARCEL (Rs. ${effectiveFee} to be collected at delivery). Ready for replacement dispatch.`
        : `Warehouse QC PASSED (${payload.qcNotes}). Shipping fee status: ${finalFeeStatus}. Ready for replacement dispatch.`;

    const nextStatus = this.computeAggregateExchangeOrderStatus(order, updatedExchange, "return_picked");
    const updated = await OrderRepository.updateExchangeDetails(dbId, updatedExchange, nextStatus, {
      text: noteText,
      author: "Admin",
      timestamp: new Date(),
    });
    await this.invalidateAdminCountsCache();

    const customerEmail = this.resolveOrderEmailRecipient(order);
    if (customerEmail && finalFeeStatus === "pending" && effectiveFee > 0) {
      const orderUrl = order.userId
        ? `${this.getFrontendBaseUrl()}/account/orders/${encodeURIComponent(dbId)}`
        : `${this.getFrontendBaseUrl()}/track-order?order=${encodeURIComponent(order.orderNumber || dbId)}`;
      addEmailJob(
        customerEmail,
        `QC Passed! Pay Rs. ${effectiveFee} Shipping Fee for Exchange #${order.orderNumber}`,
        renderTransactionalNoticeEmail({
          title: "Exchange Quality Check Passed",
          customerName: order.shippingAddress?.fullName,
          tone: "success",
          paragraphs: [
            `Good news! Your exchange gear for Order #${order.orderNumber} passed our warehouse quality inspection.`,
            `Please complete the 2-way pickup and replacement shipping fee of Rs. ${effectiveFee} online to proceed with immediate dispatch.`,
          ],
          highlightBox: `Order: #${order.orderNumber} | Shipping Fee Due: Rs. ${effectiveFee}`,
          ctaLabel: "Pay Shipping Fee Online",
          ctaUrl: orderUrl,
        })
      );
    }
    if (finalFeeStatus === "pending" && effectiveFee > 0) {
      void sendExchangeUpdateWhatsApp(order, {
        stageLabel: "Exchange QC Passed",
        details: `Pay Rs. ${effectiveFee} shipping fee to dispatch replacement`,
      }).catch(() => {});
    }

    return updated;
  }

  static async adminSettleExchangeFee(
    orderId: string,
    adminUserId: string,
    payload: {
      exchangeId?: string;
      settlementMode: "online_pending" | "paid_manual" | "cod_on_replacement" | "waived";
      paymentRef?: string;
      shippingFee?: number;
      note?: string;
    }
  ) {
    const order = await OrderRepository.findById(orderId);
    if (!order) throw new NotFoundError("Order");

    const dbId = (order as any)._id?.toString() || order.id || orderId;
    const details = this.resolveExchangeDetails(order, 0, payload.exchangeId);

    if (details.qcStatus !== "passed") {
      throw new ValidationError("Quality check must pass before updating shipping fee mode");
    }

    if (details.stage === "replacement_dispatched" || details.stage === "completed") {
      throw new ValidationError("Cannot change fee mode after replacement parcel has been dispatched");
    }

    if (details.shippingFeeStatus === "paid_online" && payload.settlementMode === "online_pending") {
      throw new ValidationError("Customer has already paid the exchange shipping fee online");
    }

    if (payload.settlementMode === "paid_manual" && !payload.paymentRef?.trim()) {
      throw new ValidationError("UPI / Payment reference ID is required when marking fee as manually paid");
    }

    const effectiveFee =
      payload.settlementMode === "waived"
        ? 0
        : typeof payload.shippingFee === "number" && payload.shippingFee >= 0
        ? payload.shippingFee
        : details.shippingFee > 0
        ? details.shippingFee
        : 0;

    if (
      (payload.settlementMode === "cod_on_replacement" || payload.settlementMode === "online_pending") &&
      effectiveFee <= 0
    ) {
      throw new ValidationError("Shipping fee amount must be greater than Rs. 0 for this mode");
    }

    const isOnlinePending = payload.settlementMode === "online_pending";
    const nextFeeStatus =
      payload.settlementMode === "online_pending" ? ("pending" as const) : payload.settlementMode;
    const nextStage = isOnlinePending ? ("qc_passed" as const) : ("fee_settled" as const);
    const collectionMode: "online" | "cod" | "waived" =
      payload.settlementMode === "cod_on_replacement"
        ? "cod"
        : payload.settlementMode === "waived"
        ? "waived"
        : "online";

    const updatedExchange: IExchangeDetails = {
      ...details,
      shippingFee: effectiveFee,
      shippingFeeStatus: nextFeeStatus,
      shippingFeeCollectionMode: collectionMode,
      shippingFeePaymentMethod:
        payload.settlementMode === "cod_on_replacement"
          ? "cod"
          : payload.settlementMode === "paid_manual"
          ? "manual_upi"
          : payload.settlementMode === "waived"
          ? "waived"
          : "payu",
      shippingFeePaymentRef: payload.paymentRef?.trim() || details.shippingFeePaymentRef,
      shippingFeePaidAt: payload.settlementMode === "paid_manual" ? new Date() : details.shippingFeePaidAt,
      stage: nextStage,
    };

    const modeDesc = isOnlinePending
      ? `enabled ONLINE PAY MODE (Rs. ${effectiveFee} — customer can pay via PayU/UPI on website)`
      : payload.settlementMode === "paid_manual"
      ? `marked PAID MANUALLY (Rs. ${effectiveFee}, Ref: ${payload.paymentRef?.trim()})`
      : payload.settlementMode === "cod_on_replacement"
      ? `set as COD ON REPLACEMENT PARCEL (Rs. ${effectiveFee} to be collected at delivery)`
      : `WAIVED by admin`;

    const updated = await OrderRepository.updateExchangeDetails(dbId, updatedExchange, undefined, {
      text: `Exchange shipping fee ${modeDesc}.${payload.note ? ` Note: ${payload.note}` : ""}`,
      author: `Admin (${adminUserId})`,
      timestamp: new Date(),
    });
    await this.invalidateAdminCountsCache();

    const customerEmail = this.resolveOrderEmailRecipient(order);
    if (customerEmail && isOnlinePending) {
      const orderUrl = order.userId
        ? `${this.getFrontendBaseUrl()}/account/orders/${encodeURIComponent(dbId)}`
        : `${this.getFrontendBaseUrl()}/track-order?order=${encodeURIComponent(order.orderNumber || dbId)}`;
      addEmailJob(
        customerEmail,
        `Pay Rs. ${effectiveFee} Exchange Shipping Fee — Order #${order.orderNumber}`,
        renderTransactionalNoticeEmail({
          title: "Exchange Shipping Fee Payment Ready",
          customerName: order.shippingAddress?.fullName,
          tone: "neutral",
          paragraphs: [
            `Online payment of Rs. ${effectiveFee} is now open for your gear exchange on Order #${order.orderNumber}.`,
          ],
          highlightBox: `Order: #${order.orderNumber} | Amount: Rs. ${effectiveFee}`,
          ctaLabel: "Pay Shipping Fee Online",
          ctaUrl: orderUrl,
        })
      );
    }
    if (isOnlinePending) {
      void sendExchangeUpdateWhatsApp(order, {
        stageLabel: "Exchange Shipping Fee Ready",
        details: `Pay Rs. ${effectiveFee} shipping fee online to dispatch replacement`,
      }).catch(() => {});
    }

    return updated;
  }

  static async initiateExchangeFeePayment(
    orderId: string,
    userId: string,
    paymentMethod: "payu" | "ccavenue" | "upi",
    exchangeId?: string
  ) {
    const order = await OrderRepository.findById(orderId);
    if (!order || !order.userId || String(order.userId) !== String(userId)) {
      throw new NotFoundError("Order");
    }

    const dbId = (order as any)._id?.toString() || order.id || orderId;
    const settings = await SettingRepository.getSettings();
    const details = this.resolveExchangeDetails(order, 0, exchangeId);

    if (details.qcStatus !== "passed") {
      throw new ValidationError("Your exchange item must pass warehouse quality inspection before shipping fee payment opens.");
    }

    if (details.shippingFeeStatus === "paid_online" || details.shippingFeeStatus === "paid_manual" || details.shippingFeeStatus === "waived") {
      throw new ValidationError("Exchange shipping fee is already settled for this order.");
    }

    if (details.shippingFeeStatus === "cod_on_replacement") {
      throw new ValidationError("Shipping fee is set to Cash on Delivery when your replacement arrives.");
    }

    const feeAmount = Number(details.shippingFee);
    if (!feeAmount || feeAmount <= 0) {
      throw new ValidationError("No shipping fee is due for this exchange.");
    }

    const enabled = Array.isArray(settings.enabledGateways) ? settings.enabledGateways : [];
    const gatewayAllowed =
      paymentMethod === "upi"
        ? Boolean(settings.upiMerchantVpa || ENV.GOOGLE_PAY_MERCHANT_VPA)
        : enabled.length === 0 || enabled.includes(paymentMethod);
    if (!gatewayAllowed) {
      throw new ValidationError(`Payment gateway '${paymentMethod}' is currently unavailable.`);
    }

    const user = order.userId ? await UserRepository.findById(order.userId) : null;
    const userEmail = user?.email || order.guestEmail || order.customerEmail;
    const previousGatewayOrderId = String(details.shippingFeeGatewayOrderId || "");
    const previousSuffix = previousGatewayOrderId.match(/-E(?:XF-)?(\d{4})$/)?.[1];
    const existingGatewayOrderIds = new Set<string>(
      [
        previousGatewayOrderId,
        String((order as any).exchangeDetails?.shippingFeeGatewayOrderId || ""),
        ...(Array.isArray((order as any).exchanges)
          ? (order as any).exchanges.map((ex: any) => String(ex?.shippingFeeGatewayOrderId || ""))
          : []),
      ].filter(Boolean)
    );
    let feeSuffix = String(crypto.randomInt(1000, 10000));
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidateFull = `${order.orderNumber}-EXF-${feeSuffix}`;
      const candidateCompact = `${order.orderNumber}-E${feeSuffix}`;
      if (
        feeSuffix !== previousSuffix &&
        !existingGatewayOrderIds.has(candidateFull) &&
        !existingGatewayOrderIds.has(candidateCompact)
      ) {
        break;
      }
      feeSuffix = String(((Number(feeSuffix) - 1000 + 1) % 9000) + 1000);
    }
    const feeOrderNumber = `${order.orderNumber}-EXF-${feeSuffix}`;

    const gateway = PaymentGatewayFactory.create(paymentMethod);
    const gatewayResult = await gateway.createOrder(
      {
        ...order,
        id: dbId,
        orderNumber: feeOrderNumber,
        userEmail,
      } as any,
      feeAmount
    );

    const gatewayOrderId = gatewayResult.gatewayOrderId;

    await PaymentRepository.create({
      orderId: dbId,
      status: "created",
      amount: feeAmount,
      gatewayOrderId,
      method: paymentMethod as any,
      gateway: paymentMethod as any,
      paymentPurpose: "exchange_fee",
      webhookEvents: [],
      idempotencyKey: `exf_${dbId}_${gatewayOrderId}`,
    });

    const updatedDetails: IExchangeDetails = {
      ...details,
      shippingFeeGatewayOrderId: gatewayOrderId,
    };
    await OrderRepository.updateExchangeDetails(dbId, updatedDetails);

    return {
      orderId: dbId,
      orderNumber: feeOrderNumber,
      gatewayOrderId,
      amount: feeAmount,
      gatewayResponse: gatewayResult.gatewayResponse,
      paymentMethod,
    };
  }

  static async adminDispatchReplacement(
    orderId: string,
    adminUserId: string,
    payload: {
      exchangeId?: string;
      provider: "shiprocket" | "delhivery" | "xpressbees" | "manual";
      warehouseId?: string;
      courierName?: string;
      awb?: string;
      trackingUrl?: string;
      replacementVariant?: string;
      weightKg?: number;
      length?: number;
      breadth?: number;
      height?: number;
      autoAssignAwb?: boolean;
    }
  ) {
    const order = await OrderRepository.findById(orderId);
    if (!order) throw new NotFoundError("Order");

    const dbId = (order as any)._id?.toString() || order.id || orderId;
    const details = this.resolveExchangeDetails(order, 0, payload.exchangeId);

    if (details.qcStatus !== "passed") {
      throw new ValidationError("Cannot dispatch replacement before Warehouse QC passes.");
    }

    if (details.stage === "replacement_dispatched" || details.stage === "completed") {
      throw new ValidationError("Replacement parcel has already been dispatched for this exchange.");
    }

    const isFeeSettled =
      details.shippingFee <= 0 ||
      ["paid_online", "paid_manual", "cod_on_replacement", "waived"].includes(details.shippingFeeStatus);

    if (!isFeeSettled) {
      throw new ValidationError(
        `Shipping fee (Rs. ${details.shippingFee}) is still pending. Collect fee online/manually or select 'COD on Replacement' before dispatching.`
      );
    }

    const isCodFee = details.shippingFeeStatus === "cod_on_replacement" && details.shippingFee > 0;
    const { ShipmentService } = await import("../shipping/shipment.service");
    const dispatchResult = await ShipmentService.createExchangeReplacementShipment({
      orderId: dbId,
      provider: payload.provider,
      warehouseId: payload.warehouseId,
      courierName: payload.courierName,
      awb: payload.awb,
      trackingUrl: payload.trackingUrl,
      replacementVariant: payload.replacementVariant || details.desiredReplacement,
      ...(details.items?.length ? { exchangeItems: details.items } : {}),
      isCodFee,
      codFeeAmount: isCodFee ? details.shippingFee : 0,
      weightKg: payload.weightKg,
      length: payload.length,
      breadth: payload.breadth,
      height: payload.height,
      autoAssignAwb: payload.autoAssignAwb,
    });

    const updatedExchange: IExchangeDetails = {
      ...details,
      ...(payload.replacementVariant ? { desiredReplacement: payload.replacementVariant.trim() } : {}),
      stage: "replacement_dispatched",
      replacementCourier: dispatchResult.courierName || payload.courierName || payload.provider.toUpperCase(),
      replacementAwb: dispatchResult.awb,
      replacementTrackingUrl: dispatchResult.trackingUrl,
      replacementShipmentId: dispatchResult.shipment?._id ? String(dispatchResult.shipment._id) : undefined,
      replacementDispatchedAt: new Date(),
    };

    const codTag = isCodFee ? ` [COD Fee: Rs. ${details.shippingFee} on delivery]` : " [Prepaid Rs. 0]";
    const noteText = `Replacement dispatched via ${updatedExchange.replacementCourier}${updatedExchange.replacementAwb ? ` (AWB: ${updatedExchange.replacementAwb})` : ""}${codTag}.`;

    const nextStatus = this.computeAggregateExchangeOrderStatus(order, updatedExchange, "return_picked");
    const updated = await OrderRepository.updateExchangeDetails(dbId, updatedExchange, nextStatus, {
      text: noteText,
      author: `Admin (${adminUserId})`,
      timestamp: new Date(),
    });
    await this.invalidateAdminCountsCache();

    const customerEmail = this.resolveOrderEmailRecipient(order);
    if (customerEmail) {
      addEmailJob(
        customerEmail,
        `Replacement Dispatched for Order #${order.orderNumber} — Store4Riders`,
        renderTransactionalNoticeEmail({
          title: "Replacement Gear Dispatched",
          customerName: order.shippingAddress?.fullName,
          tone: "success",
          paragraphs: [
            `Your replacement gear (${updatedExchange.desiredReplacement || "Replacement"}) for Order #${order.orderNumber} has been dispatched via ${updatedExchange.replacementCourier}.`,
            ...(isCodFee
              ? [`Please keep Rs. ${details.shippingFee} ready for the 2-way exchange shipping fee upon delivery.`]
              : []),
          ],
          highlightBox: updatedExchange.replacementAwb
            ? `Courier: ${updatedExchange.replacementCourier} | Tracking AWB: ${updatedExchange.replacementAwb}`
            : `Courier: ${updatedExchange.replacementCourier}`,
        })
      );
    }
    void sendExchangeUpdateWhatsApp(order, {
      stageLabel: "Replacement Dispatched",
      details: `${updatedExchange.replacementCourier || "Courier"}${updatedExchange.replacementAwb ? ` (AWB: ${updatedExchange.replacementAwb})` : ""}`,
    }).catch(() => {});

    return updated;
  }

  static async adminCompleteExchange(orderId: string, adminUserId: string, exchangeId?: string) {
    const order = await OrderRepository.findById(orderId);
    if (!order) throw new NotFoundError("Order");

    const dbId = (order as any)._id?.toString() || order.id || orderId;
    const settings = await SettingRepository.getSettings();
    const details = this.resolveExchangeDetails(order, 0, exchangeId);

    if (details.qcStatus !== "passed") {
      throw new ValidationError("Cannot mark exchange complete before Warehouse QC passes.");
    }

    const updatedExchange: IExchangeDetails = {
      ...details,
      stage: "completed",
      replacementCompletedAt: new Date(),
    };

    const nextStatus = this.computeAggregateExchangeOrderStatus(order, updatedExchange, "returned");
    const updated = await OrderRepository.updateExchangeDetails(dbId, updatedExchange, nextStatus, {
      text: "Exchange completed — replacement gear delivered to customer.",
      author: `Admin (${adminUserId})`,
      timestamp: new Date(),
    });
    await this.invalidateAdminCountsCache();
    return updated;
  }

  static async getInvoiceUrl(orderId: string, userId: string) {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new AppError("Order not found", 404);
    }
    // Allow admin to skip userId check (verified at controller layer) or enforce strict owner check
    if (userId !== "admin" && (!order.userId || String(order.userId) !== String(userId))) {
      throw new AppError("Unauthorized", 403);
    }

    if (order.status === "failed" || order.status === "pending_payment") {
      throw new ValidationError("Tax invoices cannot be generated for uncompleted or failed payment orders");
    }

    const { InvoiceGenerator } = require("../../core/utils/invoiceGenerator");
    const url = await InvoiceGenerator.getOrGenerateInvoiceUrl(order);
    return url;
  }

  static async resendInvoiceEmail(orderId: string): Promise<{ invoiceUrl: string; recipientEmail: string }> {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    if (order.status === "failed" || order.status === "pending_payment") {
      throw new ValidationError("Tax invoices cannot be emailed for uncompleted or failed payment orders");
    }

    const { InvoiceGenerator } = require("../../core/utils/invoiceGenerator");
    const invoiceUrl = await InvoiceGenerator.getOrGenerateInvoiceUrl(order);

    let recipientEmail = order.guestEmail;
    if (!recipientEmail && order.userId) {
      try {
        const { UserModel } = await import("../user/user.model");
        const user = await UserModel.findById(order.userId).lean().exec();
        recipientEmail = (user as any)?.email;
      } catch {}
    }

    if (!recipientEmail) {
      throw new ValidationError("No customer email found for this order");
    }

    const isCod = String(order.paymentMethod || "").toLowerCase() === "cod";
    const advancePaid = isCod ? (order.pricing?.codPartialPaymentAmount || 0) : order.pricing?.total;
    const balanceDue = isCod
      ? (order.pricing?.codAmountToCollect !== undefined
          ? order.pricing.codAmountToCollect
          : Math.max(0, (order.pricing?.total || 0) - advancePaid))
      : 0;

    let activeReturnDays: number | undefined = undefined;
    try {
      const storeSettings = await SettingRepository.getSettings();
      if (typeof storeSettings?.returnWindowDays === "number" && storeSettings.returnWindowDays >= 0) {
        activeReturnDays = storeSettings.returnWindowDays;
      }
    } catch {}
    const policyFooterLine =
      typeof activeReturnDays === "number" && activeReturnDays > 0
        ? `* Note: Store4Riders operates under a strict ${activeReturnDays}-Day Size & Gear Exchange Policy. No monetary returns/refunds.`
        : typeof activeReturnDays === "number" && activeReturnDays === 0
          ? `* Note: Store4Riders operates under a Final Sale Policy for this item. Size exchanges are not applicable.`
          : `* Note: Store4Riders operates under a strict Size & Gear Exchange Policy. No monetary returns/refunds.`;

    const { renderOrderConfirmedEmail, EmailSubjects } = require("../../core/email/emailTemplates");
    const emailSubject = EmailSubjects.resendInvoice(order.orderNumber);
    const emailBody = renderOrderConfirmedEmail({
      orderNumber: order.orderNumber,
      customerName: order.shippingAddress?.fullName,
      items: (order.items || []).map((item: any) => ({
        name: item.name,
        variantName: item.variantName,
        sku: item.sku,
        quantity: item.quantity,
        price: Number(item?.unitPrice ?? item?.price ?? 0),
      })),
      pricing: order.pricing,
      shippingAddress: order.shippingAddress
        ? {
            ...order.shippingAddress,
            postalCode: order.shippingAddress.pincode,
          }
        : undefined,
      paymentMethod: order.paymentMethod,
      invoiceUrl,
      returnWindowDays: activeReturnDays,
    });

    let queuedAttachments: any[] | undefined = undefined;
    let rawAttachments: any[] | undefined = undefined;
    try {
      const pdfBuffer = await InvoiceGenerator.generateInvoiceBuffer(order);
      if (pdfBuffer && pdfBuffer.length > 0) {
        queuedAttachments = [
          {
            filename: `Store4Riders_Tax_Invoice_${order.orderNumber}.pdf`,
            content: pdfBuffer.toString("base64"),
            encoding: "base64",
            contentType: "application/pdf",
          },
        ];
        rawAttachments = [
          {
            filename: `Store4Riders_Tax_Invoice_${order.orderNumber}.pdf`,
            content: pdfBuffer,
            contentType: "application/pdf",
          },
        ];
      }
    } catch (pdfErr) {
      logger.warn("[OrderService] Could not generate PDF attachment for invoice email", pdfErr);
    }

    let invoiceEmailSent = false;
    try {
      const { addEmailJob } = require("../../core/queue/email.queue");
      await addEmailJob(recipientEmail, emailSubject, emailBody, queuedAttachments, { throwOnFallbackError: true });
      invoiceEmailSent = true;
    } catch {
      try {
        const { sendEmail } = require("../../core/email/ses");
        await sendEmail(recipientEmail, emailSubject, emailBody, rawAttachments);
        invoiceEmailSent = true;
      } catch (err: any) {
        logger.error("[OrderService] Failed to queue or send invoice email", err);
      }
    }

    if (!invoiceEmailSent) {
      void recordOrderNotificationIssue(
        String((order as any)._id || order.id || orderId),
        "invoice_email",
        "failed",
        "Invoice email could not be sent (check SES configuration)",
        order.orderNumber
      );
      throw new ValidationError("Invoice email could not be sent. Please check email server configuration.");
    }

    void clearOrderNotificationIssue(String((order as any)._id || order.id || orderId), "invoice_email");

    // Add note on order
    await OrderRepository.addNote(orderId, {
      text: `Tax Invoice resent via email to ${recipientEmail}`,
      author: "admin",
      timestamp: new Date(),
    });

    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("ORDER_UPDATED", {
        orderId: String((order as any)._id || order.id || orderId),
        orderNumber: order.orderNumber,
      });
    } catch {}

    return { invoiceUrl, recipientEmail };
  }

  static async adminAssignWarehouse(orderId: string, warehouseId: string): Promise<any> {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    const { WarehouseRepository } = await import("../warehouse/warehouse.repository");
    const warehouse = await WarehouseRepository.findById(warehouseId);
    if (!warehouse) {
      throw new NotFoundError("Warehouse");
    }

    const note = {
      text: `Dispatch warehouse assigned to ${warehouse.name} (${warehouse.city}, ${warehouse.state})`,
      author: "admin",
      timestamp: new Date(),
    };

    const dbId = String((order as any)._id || order.id || orderId);
    const updatedOrder = await OrderRepository.updateWarehouse(dbId, warehouseId, note);

    // Also update any active forward shipment (never overwrite cancelled/reverse/delivered warehouse history)
    try {
      const { ShipmentModel } = await import("../shipping/shipment.model");
      await ShipmentModel.updateMany(
        {
          orderId: dbId,
          shipmentType: { $ne: "reverse" },
          status: { $nin: ["CANCELLED", "FAILED", "DELIVERED", "RTO_DELIVERED"] },
        },
        { $set: { warehouseId: String(warehouse._id) } }
      );
    } catch {}

    // Regenerate invoice with updated warehouse
    try {
      const { InvoiceGenerator } = require("../../core/utils/invoiceGenerator");
      if (updatedOrder) {
        await InvoiceGenerator.generateAndSaveInvoice(updatedOrder);
      }
    } catch {}

    return updatedOrder;
  }

  /**
   * Edits order items (add/remove products, change variant/size, or adjust quantities)
   * during pre-dispatch / packing stages (`confirmed`, `processing`, `packed`).
   * Reconciles inventory stock deltas, recalculates pricing/taxes/COD balance,
   * clears stale cached invoice URL, and logs an audit note.
   */
  static async adminEditOrderItems(
    orderId: string,
    actorUserId: string,
    input: {
      items: Array<{ productId: string; variantId?: string | null; quantity: number }>;
      reason?: string;
    }
  ): Promise<any> {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    const EDITABLE_STATUSES = new Set(["confirmed", "processing", "packed"]);
    if (!EDITABLE_STATUSES.has(order.status)) {
      throw new ValidationError(
        `Order items cannot be edited when status is "${order.status}". Only confirmed, processing, or packed orders can be edited.`
      );
    }

    const dbOrderId = String((order as any)._id || order.id || orderId);

    // Block edits if an active forward shipment with AWB or dispatch status exists
    const { ShipmentRepository } = await import("../shipping/shipment.repository");
    if (this.isRepositoryAvailable(ShipmentRepository.findByOrderId)) {
      const shipments = await ShipmentRepository.findByOrderId(dbOrderId);
      const blockingShipment = (shipments || []).find((s: any) => {
        if (!s || s.shipmentType === "reverse") return false;
        const st = String(s.status || "").toUpperCase();
        if (["CANCELLED", "FAILED", "RETURNED"].includes(st)) return false;
        return Boolean(s.awb) || !["DRAFT", "CREATED", ""].includes(st);
      });
      if (blockingShipment) {
        throw new ValidationError(
          `Cannot edit order items while an active shipment (${blockingShipment.awb || blockingShipment.status}) exists. Cancel the shipment first.`
        );
      }
    }

    // Merge duplicate (productId, variantId) lines cleanly
    const mergedInputs = new Map<string, { productId: string; variantId?: string; quantity: number }>();
    for (const rawItem of input.items || []) {
      const pid = String(rawItem.productId).trim();
      const vid = rawItem.variantId ? String(rawItem.variantId).trim() : undefined;
      const key = `${pid}::${vid || ""}`;
      const existing = mergedInputs.get(key);
      if (existing) {
        const summedQty = existing.quantity + Number(rawItem.quantity);
        if (summedQty > 99) {
          throw new ValidationError("Quantity for a single line item cannot exceed 99 units");
        }
        existing.quantity = summedQty;
      } else {
        mergedInputs.set(key, {
          productId: pid,
          ...(vid ? { variantId: vid } : {}),
          quantity: Number(rawItem.quantity),
        });
      }
    }

    if (mergedInputs.size === 0) {
      throw new ValidationError("Order must contain at least 1 item");
    }

    const settings = await SettingRepository.getSettings();
    const defaultTaxRate = typeof settings?.taxRate === "number" ? settings.taxRate : 18;
    const isInclusive = settings?.gstPricingMode !== "exclusive";

    // Index existing order items so unchanged (productId, variantId) items keep their original purchase unitPrice
    const existingItemMap = new Map<string, any>();
    for (const oldItem of order.items || []) {
      const key = `${String(oldItem.productId)}::${oldItem.variantId ? String(oldItem.variantId) : ""}`;
      if (!existingItemMap.has(key)) {
        existingItemMap.set(key, oldItem);
      }
    }

    const newOrderItems: any[] = [];
    let subtotal = 0;
    let totalTax = 0;

    for (const [key, itemInput] of mergedInputs.entries()) {
      const product = (await ProductRepository.findById(itemInput.productId)) as any;
      if (!product) {
        throw new NotFoundError(`Product (${itemInput.productId})`);
      }

      const resolvedProductId = String(product._id || itemInput.productId);
      const hasEmbeddedVariants = Array.isArray(product.variants) && product.variants.length > 0;
      const embeddedMatch = itemInput.variantId
        ? findMatchingEmbeddedVariant(product.variants, itemInput.variantId)
        : undefined;
      let matchedVariant: any = embeddedMatch?.variant || null;
      if (itemInput.variantId && !matchedVariant) {
        const linkedChild =
          !hasEmbeddedVariants && typeof ProductRepository.findLinkedChildProduct === "function"
            ? await ProductRepository.findLinkedChildProduct(product, itemInput.variantId)
            : null;
        if (linkedChild) {
          matchedVariant = {
            sku: linkedChild.sku,
            price: linkedChild.basePrice,
            specialPrice: linkedChild.specialPrice,
            specialPriceFromDate: linkedChild.specialPriceFromDate,
            specialPriceToDate: linkedChild.specialPriceToDate,
            hsnCode: linkedChild.hsnCode,
            imageUrl: linkedChild.images?.[0]?.url,
            weight: linkedChild.weight,
            weightUnit: linkedChild.weightUnit,
            length: linkedChild.length,
            breadth: linkedChild.breadth,
            height: linkedChild.height,
            dimensionUnit: linkedChild.dimensionUnit,
          };
        } else if (hasEmbeddedVariants) {
          throw new ValidationError(
            `Selected variant "${itemInput.variantId}" does not exist for ${product.name}`
          );
        }
      } else if (!itemInput.variantId && hasEmbeddedVariants && product.productType === "configurable") {
        throw new ValidationError(`Please select a size/variant for ${product.name}`);
      }

      const prevOrderItem = existingItemMap.get(key) || existingItemMap.get(`${resolvedProductId}::${itemInput.variantId || ""}`);

      const now = new Date();
      const parentDates = {
        specialPriceFromDate: product.specialPriceFromDate,
        specialPriceToDate: product.specialPriceToDate,
      };
      let unitPrice: number;
      if (prevOrderItem && typeof prevOrderItem.unitPrice === "number" && prevOrderItem.unitPrice >= 0) {
        unitPrice = prevOrderItem.unitPrice;
      } else if (matchedVariant) {
        const activeVariantSpecial = resolveActiveSpecialPrice(
          {
            basePrice: matchedVariant.price,
            specialPrice: matchedVariant.specialPrice,
            specialPriceFromDate: matchedVariant.specialPriceFromDate,
            specialPriceToDate: matchedVariant.specialPriceToDate,
          },
          now,
          parentDates
        );
        unitPrice = activeVariantSpecial ?? Number(matchedVariant.price);
      } else {
        unitPrice = resolveActiveSpecialPrice(product, now) ?? Number(product.basePrice);
      }

      const itemTotal = unitPrice * itemInput.quantity;
      subtotal += itemTotal;

      const itemTaxRate = getTaxRateFromClass(product.taxClassName, defaultTaxRate);
      const itemTax = isInclusive
        ? calculateInclusiveTax(itemTotal, itemTaxRate).taxAmount
        : calculateTax(itemTotal, itemTaxRate);
      totalTax += itemTax;

      const itemHsnCode = matchedVariant?.hsnCode || product.hsnCode || "";
      let itemImage =
        matchedVariant?.imageUrl ||
        matchedVariant?.image ||
        matchedVariant?.images?.[0]?.url ||
        "";
      if (!itemImage && matchedVariant?.attributes?.color) {
        itemImage = this.resolveColorFallbackImage(product, matchedVariant.attributes.color);
      }
      if (!itemImage) {
        itemImage = product.images?.[0]?.url || product.thumbnail || product.image || "";
      }

      const itemWeight =
        matchedVariant?.weight && Number(matchedVariant.weight) > 0
          ? Number(matchedVariant.weight)
          : product.weight && Number(product.weight) > 0
          ? Number(product.weight)
          : undefined;
      const itemWeightUnit =
        matchedVariant?.weight && Number(matchedVariant.weight) > 0
          ? matchedVariant.weightUnit || product.weightUnit || "kg"
          : product.weightUnit || "kg";
      const itemLength =
        matchedVariant?.length && Number(matchedVariant.length) > 0
          ? Number(matchedVariant.length)
          : product.length && Number(product.length) > 0
          ? Number(product.length)
          : undefined;
      const itemBreadth =
        matchedVariant?.breadth && Number(matchedVariant.breadth) > 0
          ? Number(matchedVariant.breadth)
          : product.breadth && Number(product.breadth) > 0
          ? Number(product.breadth)
          : undefined;
      const itemHeight =
        matchedVariant?.height && Number(matchedVariant.height) > 0
          ? Number(matchedVariant.height)
          : product.height && Number(product.height) > 0
          ? Number(product.height)
          : undefined;
      const itemDimensionUnit = matchedVariant?.dimensionUnit || product.dimensionUnit || "cm";

      newOrderItems.push({
        productId: resolvedProductId,
        ...(itemInput.variantId ? { variantId: itemInput.variantId } : {}),
        name: product.name,
        sku: matchedVariant?.sku || product.sku,
        quantity: itemInput.quantity,
        unitPrice,
        taxRate: itemTaxRate,
        taxAmount: Math.round(itemTax * 100) / 100,
        hsnCode: itemHsnCode,
        image: itemImage,
        slug: product.slug || "",
        ...(itemWeight !== undefined ? { weight: itemWeight, weightUnit: itemWeightUnit } : {}),
        ...(itemLength !== undefined ? { length: itemLength } : {}),
        ...(itemBreadth !== undefined ? { breadth: itemBreadth } : {}),
        ...(itemHeight !== undefined ? { height: itemHeight } : {}),
        ...(itemLength !== undefined || itemBreadth !== undefined || itemHeight !== undefined
          ? { dimensionUnit: itemDimensionUnit }
          : {}),
      });
    }

    subtotal = Math.round(subtotal * 100) / 100;
    const prevCouponDiscount = Number(order.pricing?.couponDiscount || 0);
    const couponDiscount = prevCouponDiscount > 0 ? Math.min(prevCouponDiscount, subtotal) : 0;
    const discountedSubtotal = Math.max(0, subtotal - couponDiscount);
    if (couponDiscount > 0 && subtotal > 0) {
      totalTax = totalTax * (1 - couponDiscount / subtotal);
    }
    totalTax = Math.round(totalTax * 100) / 100;

    const shipping = Number(order.pricing?.shipping || 0);
    const codHandlingFee = Number(order.pricing?.codHandlingFee || 0);
    const total =
      Math.round(
        (isInclusive
          ? discountedSubtotal + shipping + codHandlingFee
          : discountedSubtotal + totalTax + shipping + codHandlingFee) * 100
      ) / 100;

    const newPricing: any = {
      ...(order.pricing || {}),
      subtotal,
      discount: Number(order.pricing?.discount || 0),
      couponDiscount,
      tax: totalTax,
      taxRate: typeof order.pricing?.taxRate === "number" ? order.pricing.taxRate : defaultTaxRate,
      shipping,
      codHandlingFee,
      total,
    };

    if (String(order.paymentMethod || "").toLowerCase() === "cod") {
      const partialPaid = Number(order.pricing?.codPartialPaymentAmount || 0);
      newPricing.codAmountToCollect = Math.max(0, Math.round((total - partialPaid) * 100) / 100);
    }

    // Compute inventory deltas by (productId, variantId) and salesCount deltas by productId
    const oldQtyBySkuKey = new Map<string, { productId: string; variantId?: string; qty: number; label: string }>();
    for (const it of order.items || []) {
      const pid = String(it.productId);
      const vid = it.variantId ? String(it.variantId) : undefined;
      const k = `${pid}::${vid || ""}`;
      const cur = oldQtyBySkuKey.get(k);
      if (cur) cur.qty += Number(it.quantity || 0);
      else oldQtyBySkuKey.set(k, { productId: pid, variantId: vid, qty: Number(it.quantity || 0), label: `${it.name}${vid ? ` (${vid})` : ""}` });
    }

    const newQtyBySkuKey = new Map<string, { productId: string; variantId?: string; qty: number; label: string }>();
    for (const it of newOrderItems) {
      const pid = String(it.productId);
      const vid = it.variantId ? String(it.variantId) : undefined;
      const k = `${pid}::${vid || ""}`;
      const cur = newQtyBySkuKey.get(k);
      if (cur) cur.qty += Number(it.quantity || 0);
      else newQtyBySkuKey.set(k, { productId: pid, variantId: vid, qty: Number(it.quantity || 0), label: `${it.name}${vid ? ` (${vid})` : ""}` });
    }

    const allSkuKeys = new Set([...oldQtyBySkuKey.keys(), ...newQtyBySkuKey.keys()]);
    const incrementsNeeded: Array<{ productId: string; variantId?: string; qty: number; label: string }> = [];
    const decrementsNeeded: Array<{ productId: string; variantId?: string; qty: number; label: string }> = [];
    const changeSummaryParts: string[] = [];

    for (const k of allSkuKeys) {
      const oldEntry = oldQtyBySkuKey.get(k);
      const newEntry = newQtyBySkuKey.get(k);
      const oldQty = oldEntry?.qty || 0;
      const newQty = newEntry?.qty || 0;
      const delta = newQty - oldQty;
      const label = newEntry?.label || oldEntry?.label || k;

      if (delta > 0) {
        decrementsNeeded.push({
          productId: (newEntry || oldEntry)!.productId,
          variantId: (newEntry || oldEntry)!.variantId,
          qty: delta,
          label,
        });
        changeSummaryParts.push(oldQty === 0 ? `Added ${label} x${newQty}` : `${label}: qty ${oldQty} → ${newQty}`);
      } else if (delta < 0) {
        incrementsNeeded.push({
          productId: (oldEntry || newEntry)!.productId,
          variantId: (oldEntry || newEntry)!.variantId,
          qty: Math.abs(delta),
          label,
        });
        changeSummaryParts.push(newQty === 0 ? `Removed ${label} x${oldQty}` : `${label}: qty ${oldQty} → ${newQty}`);
      }
    }

    const productSalesDelta = new Map<string, number>();
    for (const it of order.items || []) {
      const pid = String(it.productId);
      productSalesDelta.set(pid, (productSalesDelta.get(pid) || 0) - Number(it.quantity || 0));
    }
    for (const it of newOrderItems) {
      const pid = String(it.productId);
      productSalesDelta.set(pid, (productSalesDelta.get(pid) || 0) + Number(it.quantity || 0));
    }

    const prevTotal = Number(order.pricing?.total || 0);
    const noteSummary =
      changeSummaryParts.length > 0
        ? changeSummaryParts.join("; ")
        : "Order items verified/updated";
    const noteText = `Order items edited during packing (${noteSummary}). Total: ₹${prevTotal} → ₹${total}${
      input.reason ? `. Reason: ${input.reason}` : ""
    }`;

    const noteObj = {
      text: noteText,
      author: actorUserId || "staff",
      timestamp: new Date(),
    };

    const updatedOrder = await withTransactionSafe(async (session) => {
      // Decrement new/increased stock first so insufficient stock fails before modifying order
      const decrementedSoFar: Array<{ productId: string; variantId?: string; qty: number }> = [];
      for (const dec of decrementsNeeded) {
        const ok = await ProductRepository.decrementStock(dec.productId, dec.variantId, dec.qty, session);
        if (!ok) {
          // Manual rollback for standalone MongoDB when sessions are no-ops
          for (const prev of decrementedSoFar) {
            await ProductRepository.incrementStock(prev.productId, prev.variantId, prev.qty, session);
          }
          throw new ValidationError(`Insufficient stock to add ${dec.qty} unit(s) of ${dec.label}`);
        }
        decrementedSoFar.push(dec);
      }

      for (const inc of incrementsNeeded) {
        await ProductRepository.incrementStock(inc.productId, inc.variantId, inc.qty, session);
      }

      for (const [pid, delta] of productSalesDelta.entries()) {
        if (delta > 0) {
          await ProductRepository.incrementSalesCount(pid, delta, session);
        } else if (delta < 0) {
          await ProductRepository.decrementSalesCount(pid, Math.abs(delta), session);
        }
      }

      const saved = await OrderRepository.updateItemsAndPricing(
        dbOrderId,
        {
          items: newOrderItems,
          pricing: newPricing,
          note: noteObj,
          clearInvoiceUrl: true,
        },
        session
      );

      if (!saved) {
        throw new NotFoundError("Order");
      }

      return saved;
    });

    await this.invalidateAdminCountsCache();
    return await this.attachPaymentSummary(updatedOrder);
  }

  private static isReconcilingRecentPayments = false;

  /**
   * Fast background S2S reconciliation for recent pending_payment orders & exchange-fee payments (90s to 30m old).
   * Prevents customers who got stuck on gateway relay pages (e.g. PayU newResponse) or lost network
   * from waiting 30+ minutes for order confirmation.
   */
  static async reconcileRecentPendingPayments(): Promise<{ checked: number; confirmed: number }> {
    const metrics = { checked: 0, confirmed: 0 };
    if (this.isReconcilingRecentPayments) {
      return metrics;
    }

    this.isReconcilingRecentPayments = true;
    try {
      const now = Date.now();
      const thirtyMinutesAgo = new Date(now - 30 * 60 * 1000);
      const ninetySecondsAgo = new Date(now - 90 * 1000);

      if (typeof OrderRepository.findRecentPendingGatewayOrders === "function") {
        const recentOrders = await OrderRepository.findRecentPendingGatewayOrders(
          thirtyMinutesAgo,
          ninetySecondsAgo,
          25
        );
        for (const pendingOrder of recentOrders) {
          const orderRef =
            pendingOrder.orderNumber ||
            pendingOrder.gatewayOrderId ||
            String((pendingOrder as any)._id || pendingOrder.id || "");
          if (!orderRef) continue;
          metrics.checked++;
          try {
            const syncResult = await this.syncPaymentStatus(orderRef);
            if (syncResult?.isConfirmed) {
              metrics.confirmed++;
            }
          } catch {
            // Non-blocking: continue reconciling remaining pending orders
          }
        }
      }

      if (typeof PaymentRepository.findRecentPendingExchangeFeePayments === "function") {
        const recentFeePayments = await PaymentRepository.findRecentPendingExchangeFeePayments(
          thirtyMinutesAgo,
          ninetySecondsAgo,
          25
        );
        for (const feePayment of recentFeePayments) {
          const gwOrderId = feePayment.gatewayOrderId;
          if (!gwOrderId) continue;
          metrics.checked++;
          try {
            const syncResult = await this.syncPaymentStatus(gwOrderId);
            if (syncResult?.isConfirmed) {
              metrics.confirmed++;
            }
          } catch {
            // Non-blocking: continue reconciling remaining exchange fee payments
          }
        }
      }

      if (metrics.confirmed > 0) {
        logger.info(
          `Fast pending-payment reconciliation complete: checked=${metrics.checked}, confirmed=${metrics.confirmed}`
        );
      }
      return metrics;
    } catch (error: any) {
      logger.error("Failed to run fast pending-payment reconciliation", { error: error?.message });
      return metrics;
    } finally {
      this.isReconcilingRecentPayments = false;
    }
  }

  static async cleanupAbandonedOrders(): Promise<number> {
    try {
      if (typeof OrderRepository.findStalePendingOrders !== "function") {
        const count = await OrderRepository.markStaleOrdersAsFailed();
        if (count > 0) {
          logger.info(`Cleaned up ${count} abandoned orders stuck in pending_payment`);
        }
        return count;
      }

      const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
      const staleOrders = await OrderRepository.findStalePendingOrders(thirtyMinutesAgo, 50);

      let expiredCount = 0;
      let recoveredCount = 0;
      let expiredWithGatewaySessionCount = 0;
      let expiredWithoutGatewaySessionCount = 0;
      const sampleExpiredOrders: Array<{
        orderNumber: string;
        paymentMethod: string;
        hasGatewaySession: boolean;
        lastS2SStatus: string;
        failureReason: string;
      }> = [];
      // Collect expired orders eligible for payment_failed alerts and send at most ONE alert per customer
      // (the latest expired order) when multiple duplicate pending_payment orders expire in the same cron sweep.
      const latestAlertCandidateByCustomer = new Map<
        string,
        { updated: any; orderDbId: string; orderRef: string; failureReason: string; createdAtMs: number }
      >();

      for (const staleOrder of staleOrders) {
        const orderRef = staleOrder.orderNumber || String((staleOrder as any)._id || staleOrder.id || "");
        const orderDbId = String((staleOrder as any)._id || staleOrder.id || "");
        if (!orderDbId) continue;

        let shouldExpire = true;
        let lastS2SStatus = "not_checked";
        let resolvedFailureReason = "Checkout abandoned / Payment window expired (30m)";
        const hasGatewaySession = Boolean(staleOrder.gatewayOrderId && String(staleOrder.gatewayOrderId).trim());
        // Include Partial COD orders (paymentMethod === "cod" with a PayU gatewayOrderId) in pre-expiry S2S verification
        if (hasGatewaySession || (staleOrder.paymentMethod && staleOrder.paymentMethod !== "cod")) {
          try {
            const syncResult = await this.syncPaymentStatus(orderRef);
            lastS2SStatus = syncResult?.isConfirmed
              ? "confirmed"
              : syncResult?.gatewayStatus || "unconfirmed";
            if (syncResult?.isConfirmed) {
              recoveredCount++;
              shouldExpire = false;
            } else if (syncResult?.gatewayStatus === "pending") {
              const createdAtMs = staleOrder.createdAt ? new Date(staleOrder.createdAt).getTime() : 0;
              if (createdAtMs && createdAtMs > twoHoursAgo.getTime()) {
                shouldExpire = false;
              }
            } else if (
              !syncResult?.isNotInitiated &&
              syncResult?.gatewayStatus !== "not_initiated" &&
              (syncResult?.isCancelled || syncResult?.gatewayStatus === "cancelled" || syncResult?.gatewayStatus === "failed") &&
              syncResult?.failureReason
            ) {
              resolvedFailureReason = syncResult.failureReason;
            }
          } catch (syncErr: any) {
            lastS2SStatus = "s2s_error";
            logger.warn(
              {
                event: "payment.stale_s2s_check_failed",
                orderId: orderDbId,
                orderNumber: orderRef,
                gatewayOrderId: staleOrder.gatewayOrderId || undefined,
                error: syncErr?.message || "Unknown S2S error",
              },
              `Pre-expiry S2S check failed for ${orderRef}: ${syncErr?.message || "Unknown"}`
            );
            const createdAtMs = staleOrder.createdAt ? new Date(staleOrder.createdAt).getTime() : 0;
            if (createdAtMs && createdAtMs > twoHoursAgo.getTime()) {
              shouldExpire = false;
            }
          }
        }

        if (shouldExpire) {
          const updated = await OrderRepository.atomicStatusTransition(
            orderDbId,
            "pending_payment",
            "failed",
            { failureReason: resolvedFailureReason }
          );
          if (updated) {
            expiredCount++;
            if (hasGatewaySession) {
              expiredWithGatewaySessionCount++;
            } else {
              expiredWithoutGatewaySessionCount++;
            }
            if (sampleExpiredOrders.length < 15) {
              sampleExpiredOrders.push({
                orderNumber: orderRef,
                paymentMethod: String(staleOrder.paymentMethod || "unknown"),
                hasGatewaySession,
                lastS2SStatus,
                failureReason: resolvedFailureReason,
              });
            }
            logger.info(
              {
                event: "payment.stale_expired",
                orderId: orderDbId,
                orderNumber: orderRef,
                paymentMethod: staleOrder.paymentMethod,
                hasGatewaySession,
                gatewayOrderId: staleOrder.gatewayOrderId || undefined,
                lastS2SStatus,
                failureReason: resolvedFailureReason,
              },
              `Expired unpaid order ${orderRef}: ${resolvedFailureReason} (hasGatewaySession=${hasGatewaySession}, lastS2SStatus=${lastS2SStatus})`
            );
            if (
              lastS2SStatus !== "not_initiated" &&
              (hasGatewaySession || (staleOrder.paymentMethod && staleOrder.paymentMethod !== "cod"))
            ) {
              const dedupKey = this.getCustomerDedupKey(updated);
              const createdAtMs = staleOrder.createdAt ? new Date(staleOrder.createdAt).getTime() : 0;
              const prev = latestAlertCandidateByCustomer.get(dedupKey);
              if (!prev || createdAtMs >= prev.createdAtMs) {
                latestAlertCandidateByCustomer.set(dedupKey, {
                  updated,
                  orderDbId,
                  orderRef,
                  failureReason: resolvedFailureReason,
                  createdAtMs,
                });
              }
            }
          }
        }
      }

      for (const candidate of latestAlertCandidateByCustomer.values()) {
        void this.dispatchPaymentFailedEmailOnce(candidate.updated, candidate.failureReason).catch(() => {});
        void this.dispatchPaymentFailedWhatsAppOnce(
          candidate.updated,
          candidate.failureReason
        ).catch((waErr: any) => {
          logger.warn(
            {
              event: "payment.stale_whatsapp_failed",
              orderId: candidate.orderDbId,
              orderNumber: candidate.orderRef,
              error: waErr?.message,
            },
            `WhatsApp failure alert failed for ${candidate.orderRef}`
          );
        });
      }

      if (recoveredCount > 0 || expiredCount > 0) {
        logger.info(
          {
            event: "payment.stale_reconciliation.summary",
            recoveredCount,
            expiredCount,
            expiredWithGatewaySessionCount,
            expiredWithoutGatewaySessionCount,
          },
          `Stale order reconciliation complete: recovered ${recoveredCount} captured orders, expired ${expiredCount} unpaid orders`
        );
        void import("../audit-log/audit-log.service")
          .then(({ AuditLogService }) =>
            AuditLogService.record({
              category: "PAYMENT",
              action: "PAYMENT_STALE_RECONCILIATION",
              severity: expiredWithGatewaySessionCount > 0 ? "warning" : "info",
              status: "success",
              resource: { type: "Payment", label: "30m Stale Reconciliation" },
              message: `Stale reconciliation: recovered ${recoveredCount}, expired ${expiredCount} (with gateway session: ${expiredWithGatewaySessionCount}, without session: ${expiredWithoutGatewaySessionCount})`,
              metadata: {
                recoveredCount,
                expiredCount,
                expiredWithGatewaySessionCount,
                expiredWithoutGatewaySessionCount,
                sampleExpiredOrders,
              },
            })
          )
          .catch(() => {});
      }
      return expiredCount;
    } catch (error: any) {
      logger.error("Failed to cleanup abandoned orders", { error: error.message });
      return 0;
    }
  }

  private static isProcessingPostDeliveryReviews = false;

  /**
   * Sends post-delivery WhatsApp review requests with bounded catch-up windows and atomic claims:
   * - Service Review (Google): 24h–72h after delivery (`serviceReviewWaSentAt`)
   * - Product Review (Website): 72h–120h after delivery (`productReviewWaSentAt`)
   */
  static async processPostDeliveryReviewReminders(): Promise<{
    checked: number;
    serviceReviewSent: number;
    productReviewSent: number;
  }> {
    const metrics = { checked: 0, serviceReviewSent: 0, productReviewSent: 0 };
    if (this.isProcessingPostDeliveryReviews) return metrics;

    const providerConfigured = Boolean((process.env.WHATSAPP_PROVIDER || "").trim());
    const serviceWaConfigured = providerConfigured && Boolean((process.env.WHATSAPP_TEMPLATE_SERVICE_REVIEW || "").trim());
    const productWaConfigured = providerConfigured && Boolean((process.env.WHATSAPP_TEMPLATE_PRODUCT_REVIEW || "").trim());
    const emailConfigured = isEmailConfigured();
    if (!serviceWaConfigured && !productWaConfigured && !emailConfigured) {
      return metrics;
    }
    if (
      typeof OrderRepository.findDeliveredOrdersForReview !== "function" ||
      typeof OrderRepository.claimReviewReminder !== "function"
    ) {
      return metrics;
    }

    this.isProcessingPostDeliveryReviews = true;
    try {
      const now = Date.now();
      const HOUR = 60 * 60 * 1000;
      const twentyFourHoursAgo = new Date(now - 24 * HOUR);
      const seventyTwoHoursAgo = new Date(now - 72 * HOUR);
      const oneTwentyHoursAgo = new Date(now - 120 * HOUR);
      const frontendBase = (ENV.FRONTEND_URL || "https://store4riders.com").trim().replace(/\/+$/, "");

      const {
        normalizeWhatsAppPhone,
        resolveReviewableOrderItem,
        resolveReviewableOrderItems,
        sendServiceReviewRequestWhatsApp,
        sendProductReviewRequestWhatsApp,
      } = await import("../../core/notifications/whatsapp");

      const activeExchangeStages = new Set([
        "requested",
        "approved",
        "picked_up",
        "qc_passed",
        "qc_failed",
        "fee_settled",
        "replacement_dispatched",
      ]);
      const hasActiveExchange = (ord: any): boolean => {
        if (ord?.exchangeDetails?.stage && activeExchangeStages.has(String(ord.exchangeDetails.stage))) {
          return true;
        }
        if (Array.isArray(ord?.exchanges)) {
          return ord.exchanges.some((ex: any) => ex?.stage && activeExchangeStages.has(String(ex.stage)));
        }
        return false;
      };

      const resolveUserAndExistingReviews = async (order: any) => {
        const needsUser =
          order?.userId &&
          (!order?.shippingAddress?.phone || !this.resolveOrderEmailRecipient(order));
        const resolvedUser = needsUser
          ? await UserRepository.findById(order.userId).catch(() => null)
          : null;
        return resolvedUser;
      };

      const resolveExcludedProductIds = async (order: any, resolvedUser: any, ReviewModel: any) => {
        const excludeProductIds = new Set<string>();
        const reviewerEmails = Array.from(
          new Set(
            [
              (order as any)?.customerEmail,
              order?.guestEmail,
              order?.shippingAddress?.email,
              resolvedUser?.email,
            ]
              .map((e) => String(e || "").trim().toLowerCase())
              .filter(Boolean)
          )
        );
        const reviewerClauses: Record<string, any>[] = [];
        if (order?.userId) reviewerClauses.push({ userId: String(order.userId) });
        if (reviewerEmails.length > 0) reviewerClauses.push({ userEmail: { $in: reviewerEmails } });

        if (reviewerClauses.length > 0 && Array.isArray(order?.items) && order.items.length > 0) {
          const orderProductIds = Array.from(
            new Set(order.items.map((it: any) => String(it?.productId || "").trim()).filter(Boolean))
          );
          const isReviewQueryReady =
            Boolean(ReviewModel && typeof ReviewModel.find === "function") &&
            (mongoose.connection?.readyState === 1 || Boolean((ReviewModel.find as any)?.mock));
          if (orderProductIds.length > 0 && isReviewQueryReady) {
            const existingReviews = await ReviewModel.find({
              productId: { $in: orderProductIds },
              $or: reviewerClauses,
            })
              .select("productId")
              .lean()
              .exec()
              .catch(() => []);
            for (const rev of existingReviews as any[]) {
              if (rev?.productId) excludeProductIds.add(String(rev.productId));
            }
          }
        }
        return excludeProductIds;
      };

      const buildProductReviewUrl = (slug: string): string => {
        const encoded = slug
          .replace(/^\/+|\/+$/g, "")
          .split("/")
          .filter(Boolean)
          .map((seg) => encodeURIComponent(seg))
          .join("/");
        return encoded ? `${frontendBase}/${encoded}#customer-reviews` : "";
      };

      // Stage 1A: Service Review WhatsApp (24h–72h)
      if (serviceWaConfigured) {
        const orders = await OrderRepository.findDeliveredOrdersForReview(
          seventyTwoHoursAgo,
          twentyFourHoursAgo,
          "serviceReviewWaSentAt",
          30
        );
        for (const order of orders) {
          const orderDbId = String((order as any)?._id || order?.id || "").trim();
          if (!orderDbId) continue;
          if (order.status !== "delivered" || hasActiveExchange(order)) continue;
          metrics.checked++;
          try {
            const resolvedUser = await resolveUserAndExistingReviews(order);
            const phone = order?.shippingAddress?.phone || resolvedUser?.phone || "";
            if (!normalizeWhatsAppPhone(phone)) continue;

            const claimed = await OrderRepository.claimReviewReminder(orderDbId, "serviceReviewWaSentAt");
            if (!claimed) continue;

            const res = await sendServiceReviewRequestWhatsApp(order, resolvedUser);
            if (res.sent) {
              metrics.serviceReviewSent++;
              void clearOrderNotificationIssue(orderDbId, "service_review_wa");
              if (mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1) {
                const { OrderModel } = await import("./order.model");
                await OrderModel.updateOne(
                  { _id: orderDbId },
                  {
                    $push: {
                      whatsappMessages: {
                        direction: "outbound",
                        text: `Service review reminder sent for #${order.orderNumber || orderDbId}`,
                        sender: "system",
                        timestamp: new Date(),
                      },
                      notes: {
                        text: "[WhatsApp Sent] Service review reminder sent",
                        author: "system",
                        timestamp: new Date(),
                      },
                    },
                  }
                ).catch(() => {});
              }
              try {
                const { adminEventHub } = await import("../../core/events/adminEventHub");
                adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber: order.orderNumber });
              } catch {}
            } else if (!res.skipped && typeof OrderRepository.releaseReviewReminder === "function") {
              await OrderRepository.releaseReviewReminder(orderDbId, "serviceReviewWaSentAt").catch(() => {});
              if (res.reason) {
                void recordOrderNotificationIssue(orderDbId, "service_review_wa", "failed", res.reason, order.orderNumber);
              }
            } else if (res.skipped && res.reason) {
              void recordOrderNotificationIssue(orderDbId, "service_review_wa", "skipped", res.reason, order.orderNumber);
            }
          } catch (err: any) {
            logger.warn(
              `[OrderService] Service review WhatsApp failed for order ${order?.orderNumber || orderDbId}: ${err?.message || "Unknown error"}`
            );
          }
        }
      }

      // Stage 1B: Service Review Email (24h–72h)
      if (emailConfigured) {
        const orders = await OrderRepository.findDeliveredOrdersForReview(
          seventyTwoHoursAgo,
          twentyFourHoursAgo,
          "serviceReviewEmailSentAt",
          30
        );
        for (const order of orders) {
          const orderDbId = String((order as any)?._id || order?.id || "").trim();
          if (!orderDbId) continue;
          if (order.status !== "delivered" || hasActiveExchange(order)) continue;
          try {
            const resolvedUser = await resolveUserAndExistingReviews(order);
            const emailTarget = this.resolveOrderEmailRecipient(order, resolvedUser);
            if (!emailTarget) continue;

            const claimed = await OrderRepository.claimReviewReminder(orderDbId, "serviceReviewEmailSentAt");
            if (!claimed) continue;

            const orderNumber = String(order.orderNumber || orderDbId);
            const html = renderServiceReviewRequestEmail({
              orderNumber,
              customerName: order?.shippingAddress?.fullName || (resolvedUser as any)?.firstName,
              googleReviewUrl: GOOGLE_REVIEW_URL,
            });
            try {
              const dispatchMode = await addEmailJob(emailTarget, EmailSubjects.serviceReviewRequest(orderNumber), html, undefined, {
                throwOnFallbackError: true,
                notificationMeta: {
                  orderId: orderDbId,
                  orderNumber,
                  issueKey: "service_review_email",
                  sentAtField: "serviceReviewEmailSentAt",
                  label: "Service review reminder email",
                },
              });
              void clearOrderNotificationIssue(orderDbId, "service_review_email");
              if (dispatchMode === "direct" && mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1) {
                const { OrderModel } = await import("./order.model");
                await OrderModel.updateOne(
                  { _id: orderDbId },
                  {
                    $push: {
                      notes: {
                        text: `[Email Sent] Service review reminder email sent to ${emailTarget}`,
                        author: "system",
                        timestamp: new Date(),
                      },
                    },
                  }
                ).catch(() => {});
              }
            } catch (sendErr: any) {
              if (typeof OrderRepository.releaseReviewReminder === "function") {
                await OrderRepository.releaseReviewReminder(orderDbId, "serviceReviewEmailSentAt").catch(() => {});
              }
              void recordOrderNotificationIssue(orderDbId, "service_review_email", "failed", sendErr?.message || "Service review email failed", orderNumber);
              throw sendErr;
            }
          } catch (err: any) {
            logger.warn(
              `[OrderService] Service review email failed for order ${order?.orderNumber || orderDbId}: ${err?.message || "Unknown error"}`
            );
          }
        }
      }

      // Stage 2A & 2B: Product Review WhatsApp & Email (72h–120h)
      if (productWaConfigured || emailConfigured) {
        const { ReviewModel } = await import("../review/review.model");

        if (productWaConfigured) {
          const orders = await OrderRepository.findDeliveredOrdersForReview(
            oneTwentyHoursAgo,
            seventyTwoHoursAgo,
            "productReviewWaSentAt",
            30
          );
          for (const order of orders) {
            const orderDbId = String((order as any)?._id || order?.id || "").trim();
            if (!orderDbId) continue;
            if (order.status !== "delivered" || hasActiveExchange(order)) continue;
            metrics.checked++;
            try {
              const resolvedUser = await resolveUserAndExistingReviews(order);
              const phone = order?.shippingAddress?.phone || resolvedUser?.phone || "";
              if (!normalizeWhatsAppPhone(phone)) continue;

              const excludeProductIds = await resolveExcludedProductIds(order, resolvedUser, ReviewModel);
              const resolvedItem = await resolveReviewableOrderItem(order, excludeProductIds);
              if (!resolvedItem) continue;

              const claimed = await OrderRepository.claimReviewReminder(orderDbId, "productReviewWaSentAt");
              if (!claimed) continue;

              const res = await sendProductReviewRequestWhatsApp(order, resolvedUser, {
                excludeProductIds,
                resolvedItem,
              });
              if (res.sent) {
                metrics.productReviewSent++;
                void clearOrderNotificationIssue(orderDbId, "product_review_wa");
                if (mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1) {
                  const { OrderModel } = await import("./order.model");
                  await OrderModel.updateOne(
                    { _id: orderDbId },
                    {
                      $push: {
                        whatsappMessages: {
                          direction: "outbound",
                          text: `Product review reminder sent for #${order.orderNumber || orderDbId}`,
                          sender: "system",
                          timestamp: new Date(),
                        },
                        notes: {
                          text: "[WhatsApp Sent] Product review reminder sent",
                          author: "system",
                          timestamp: new Date(),
                        },
                      },
                    }
                  ).catch(() => {});
                }
                try {
                  const { adminEventHub } = await import("../../core/events/adminEventHub");
                  adminEventHub.publish("ORDER_UPDATED", { orderId: orderDbId, orderNumber: order.orderNumber });
                } catch {}
              } else if (!res.skipped && typeof OrderRepository.releaseReviewReminder === "function") {
                await OrderRepository.releaseReviewReminder(orderDbId, "productReviewWaSentAt").catch(() => {});
                if (res.reason) {
                  void recordOrderNotificationIssue(orderDbId, "product_review_wa", "failed", res.reason, order.orderNumber);
                }
              } else if (res.skipped && res.reason) {
                void recordOrderNotificationIssue(orderDbId, "product_review_wa", "skipped", res.reason, order.orderNumber);
              }
            } catch (err: any) {
              logger.warn(
                `[OrderService] Product review WhatsApp failed for order ${order?.orderNumber || orderDbId}: ${err?.message || "Unknown error"}`
              );
            }
          }
        }

        if (emailConfigured) {
          const orders = await OrderRepository.findDeliveredOrdersForReview(
            oneTwentyHoursAgo,
            seventyTwoHoursAgo,
            "productReviewEmailSentAt",
            30
          );
          for (const order of orders) {
            const orderDbId = String((order as any)?._id || order?.id || "").trim();
            if (!orderDbId) continue;
            if (order.status !== "delivered" || hasActiveExchange(order)) continue;
            try {
              const resolvedUser = await resolveUserAndExistingReviews(order);
              const emailTarget = this.resolveOrderEmailRecipient(order, resolvedUser);
              if (!emailTarget) continue;

              const excludeProductIds = await resolveExcludedProductIds(order, resolvedUser, ReviewModel);
              const resolvedItems = await resolveReviewableOrderItems(order, excludeProductIds);
              const emailItems = resolvedItems
                .map((it) => ({
                  name: it.name,
                  productReviewUrl: buildProductReviewUrl(it.slug),
                }))
                .filter((it) => Boolean(it.productReviewUrl));
              if (emailItems.length === 0) continue;

              const claimed = await OrderRepository.claimReviewReminder(orderDbId, "productReviewEmailSentAt");
              if (!claimed) continue;

              const orderNumber = String(order.orderNumber || orderDbId);
              const html = renderProductReviewRequestEmail({
                orderNumber,
                customerName: order?.shippingAddress?.fullName || (resolvedUser as any)?.firstName,
                productName: emailItems[0].name,
                productReviewUrl: emailItems[0].productReviewUrl,
                items: emailItems,
              });
              try {
                const dispatchMode = await addEmailJob(
                  emailTarget,
                  EmailSubjects.productReviewRequest(orderNumber, emailItems[0].name, emailItems.length),
                  html,
                  undefined,
                  {
                    throwOnFallbackError: true,
                    notificationMeta: {
                      orderId: orderDbId,
                      orderNumber,
                      issueKey: "product_review_email",
                      sentAtField: "productReviewEmailSentAt",
                      label: "Product review reminder email",
                    },
                  }
                );
                void clearOrderNotificationIssue(orderDbId, "product_review_email");
                if (dispatchMode === "direct" && mongoose.Types.ObjectId.isValid(orderDbId) && mongoose.connection?.readyState === 1) {
                  const { OrderModel } = await import("./order.model");
                  await OrderModel.updateOne(
                    { _id: orderDbId },
                    {
                      $push: {
                        notes: {
                          text: `[Email Sent] Product review reminder email sent to ${emailTarget}`,
                          author: "system",
                          timestamp: new Date(),
                        },
                      },
                    }
                  ).catch(() => {});
                }
              } catch (sendErr: any) {
                if (typeof OrderRepository.releaseReviewReminder === "function") {
                  await OrderRepository.releaseReviewReminder(orderDbId, "productReviewEmailSentAt").catch(() => {});
                }
                void recordOrderNotificationIssue(orderDbId, "product_review_email", "failed", sendErr?.message || "Product review email failed", orderNumber);
                throw sendErr;
              }
            } catch (err: any) {
              logger.warn(
                `[OrderService] Product review email failed for order ${order?.orderNumber || orderDbId}: ${err?.message || "Unknown error"}`
              );
            }
          }
        }
      }

      if (metrics.serviceReviewSent > 0 || metrics.productReviewSent > 0) {
        logger.info(
          `[OrderService] Post-delivery review WhatsApp complete: checked=${metrics.checked}, serviceReview=${metrics.serviceReviewSent}, productReview=${metrics.productReviewSent}`
        );
      }
      return metrics;
    } finally {
      this.isProcessingPostDeliveryReviews = false;
    }
  }

  /**
   * Daily EOD financial reconciliation across the last 48 hours of failed online orders.
   * Recovers late bank captures (RBI P2M settlement window) and surfaces captured payments pending manual refund.
   */
  static async reconcileDailySettlements(): Promise<{
    checked: number;
    lateRecovered: number;
    pendingManualRefunds: number;
  }> {
    const metrics = { checked: 0, lateRecovered: 0, pendingManualRefunds: 0 };
    try {
      if (typeof OrderRepository.findRecentFailedGatewayOrders !== "function") {
        return metrics;
      }

      const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
      const failedOrders = await OrderRepository.findRecentFailedGatewayOrders(fortyEightHoursAgo, 100);
      metrics.checked = failedOrders.length;

      for (const order of failedOrders) {
        const orderRef = order.orderNumber || String((order as any)._id || order.id || "");
        const gatewayOrderId = order.gatewayOrderId || "";
        if (!orderRef || !gatewayOrderId) continue;

        const payment = await PaymentRepository.findByGatewayOrderId(gatewayOrderId);
        if (!payment) continue;

        const hasRecordedRefund = Array.isArray(payment.refunds) && payment.refunds.length > 0;
        if (payment.status === "captured" && !hasRecordedRefund) {
          metrics.pendingManualRefunds++;
          logger.error(
            `CRITICAL EOD RECONCILIATION ALERT: Order #${orderRef} is 'failed' while payment ${payment.gatewayPaymentId || gatewayOrderId} (INR ${payment.amount}) remains 'captured' with no recorded refund.`
          );
          try {
            const { adminEventHub } = await import("../../core/events/adminEventHub");
            adminEventHub.publish("DAILY_RECONCILIATION_ALERT", {
              orderNumber: orderRef,
              gatewayOrderId,
              amount: payment.amount,
              message: `Order #${orderRef} has a captured payment (INR ${payment.amount}) in failed status requiring refund attention.`,
            });
          } catch {}
          continue;
        }

        if (["created", "pending", "failed"].includes(payment.status)) {
          try {
            const syncResult = await this.syncPaymentStatus(orderRef);
            if (syncResult?.isConfirmed) {
              metrics.lateRecovered++;
            }
          } catch {
            // Non-blocking: continue reconciling remaining orders
          }
        }
      }

      if (metrics.lateRecovered > 0 || metrics.pendingManualRefunds > 0) {
        logger.info(
          `Daily EOD settlement reconciliation complete: checked=${metrics.checked}, lateRecovered=${metrics.lateRecovered}, pendingManualRefunds=${metrics.pendingManualRefunds}`
        );
      }
      return metrics;
    } catch (error: any) {
      logger.error("Failed to run daily EOD settlement reconciliation", { error: error.message });
      return metrics;
    }
  }

  private static readonly TALLY_SALES_HEADERS = [
    "Voucher Date",
    "Voucher Type Name",
    "Voucher Number",
    "Buyer/Supplier - Address",
    "Buyer/Supplier - Pincode",
    "Ledger Name",
    "Ledger Amount",
    "party name",
    "Buyer/Supplier - State",
    "Buyer/Supplier - GST Registration Type",
    "Buyer/Supplier - GSTIN/UIN",
    "Buyer/Supplier - Place of Supply",
    "Bill Type of Ref",
    "Bill Name",
    "Gross Amount",
    "Postage & Courier",
    "Discount",
    "Bill Amount",
    "Output 18% IGST",
    "Output CGST 9%",
    "Output SGST 9%",
    "Voucher Narration",
    "round off",
    "r/o dr cr",
  ];

  private static escapeTallyCsvCell(val: unknown, isNumeric = false): string {
    if (val === null || val === undefined) return "";
    let str = String(val);
    if (!isNumeric && /^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  private static buildTallySalesRowValues(
    order: any,
    voucherNumber: number,
    warehouseStateMap: Map<string, string>,
    defaultOriginState: string
  ): (string | number | null)[] {
    const formatIstDate = (dateVal: any): string => {
      if (!dateVal) return "";
      const d = new Date(dateVal);
      if (Number.isNaN(d.getTime())) return "";
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).formatToParts(d);
      const day = parts.find((p) => p.type === "day")?.value || "01";
      const month = parts.find((p) => p.type === "month")?.value || "01";
      const year = parts.find((p) => p.type === "year")?.value || "2026";
      return `${day}/${month}/${year}`;
    };

    const resolvePartyName = (ord: any): string => {
      const method = String(ord.paymentMethod || "").toLowerCase();
      if (method === "cod") {
        const partialPaid = Number(ord.pricing?.codPartialPaymentAmount || 0);
        return partialPaid > 0 ? "Partial-COD-Sales" : "COD-Sales";
      }
      if (method === "payu") return "PayU-Sales";
      if (method === "snapmint") return "Snapmint-Sales";
      if (method === "ccavenue") return "CCAvenue-Sales";
      if (method === "upi") return "UPI-Sales";
      return "Online-Sales";
    };

    const addr = order.shippingAddress || {};
    const addressStr = [addr.addressLine1 || addr.street, addr.addressLine2, addr.city]
      .filter(Boolean)
      .join(", ");
    const buyerState = String(addr.state || "").trim();
    const originState =
      (order.warehouseId && warehouseStateMap.get(String(order.warehouseId))) ||
      defaultOriginState;
    const isInterState =
      Boolean(buyerState) &&
      normalizeIndianState(originState) !== normalizeIndianState(buyerState);

    const totalAmount = Number(order.pricing?.total ?? 0);
    const shippingFee = Number(order.pricing?.shipping ?? 0);
    const totalDiscount =
      Number(order.pricing?.discount ?? 0) + Number(order.pricing?.couponDiscount ?? 0);
    const totalTax = Number(order.pricing?.tax ?? 0);
    const grossAmount = Number(Math.max(0, totalAmount - shippingFee).toFixed(2));
    const ledgerAmount = Number(Math.max(0, grossAmount - totalTax).toFixed(2));

    let igst = 0;
    let cgst = 0;
    let sgst = 0;
    if (totalTax > 0) {
      if (isInterState) {
        igst = Number(totalTax.toFixed(2));
      } else {
        cgst = Number((totalTax / 2).toFixed(2));
        sgst = Number((totalTax - cgst).toFixed(2));
      }
    }

    const computedSum = Number((ledgerAmount + igst + cgst + sgst + shippingFee).toFixed(2));
    const roundDiff = Number((totalAmount - computedSum).toFixed(2));
    const hasRoundDiff = Math.abs(roundDiff) >= 0.01;
    const roundOffVal = hasRoundDiff ? Number(Math.abs(roundDiff).toFixed(2)) : null;
    const roundDrCr = hasRoundDiff ? (roundDiff > 0 ? "Cr" : "Dr") : "";

    const gstin = String(order.customerGstin || "").trim();
    const gstRegType = gstin ? "Regular" : "Unregistered/Consumer";
    const orderNum = String(order.orderNumber || order._id || voucherNumber);
    const method = String(order.paymentMethod || "").toLowerCase();
    const partialPaid = Number(order.pricing?.codPartialPaymentAmount || 0);
    const codBalance = Number(order.pricing?.codAmountToCollect ?? Math.max(0, totalAmount - partialPaid));
    const narration =
      method === "cod" && partialPaid > 0
        ? `Order No.${orderNum} (Partial COD: Adv Rs.${partialPaid}, COD Rs.${codBalance})`
        : `Order No.${orderNum}`;

    return [
      formatIstDate(order.createdAt),
      "Sales",
      voucherNumber,
      addressStr,
      String(addr.pincode || ""),
      "Cash Sales",
      ledgerAmount,
      resolvePartyName(order),
      buyerState,
      gstRegType,
      gstin,
      buyerState || originState,
      "New Ref",
      orderNum,
      grossAmount,
      shippingFee > 0 ? shippingFee : null,
      totalDiscount > 0 ? totalDiscount : null,
      totalAmount,
      igst,
      cgst,
      sgst,
      narration,
      roundOffVal,
      roundDrCr,
    ];
  }

  private static formatTallySalesRow(
    order: any,
    voucherNumber: number,
    warehouseStateMap: Map<string, string>,
    defaultOriginState: string
  ): string {
    const values = this.buildTallySalesRowValues(
      order,
      voucherNumber,
      warehouseStateMap,
      defaultOriginState
    );
    const numericIndices = new Set([2, 6, 14, 15, 16, 17, 18, 19, 20, 22]);
    const twoDecimalIndices = new Set([6, 14, 15, 16, 17, 18, 19, 20, 22]);
    return values
      .map((val, idx) => {
        if (val === null || val === undefined || val === "") {
          return this.escapeTallyCsvCell("", numericIndices.has(idx));
        }
        if (twoDecimalIndices.has(idx) && typeof val === "number") {
          return this.escapeTallyCsvCell(val.toFixed(2), true);
        }
        return this.escapeTallyCsvCell(val, numericIndices.has(idx));
      })
      .join(",");
  }

  /**
   * Builds a Tally-compatible 24-column Sales Voucher CSV from order records.
   */
  static buildTallySalesCsv(
    orders: any[],
    warehouseStateMap: Map<string, string> = new Map(),
    defaultOriginState = "Maharashtra"
  ): string {
    const headerLine = this.TALLY_SALES_HEADERS.map((h) => this.escapeTallyCsvCell(h)).join(",");
    const rows = orders.map((order: any, idx: number) =>
      this.formatTallySalesRow(order, idx + 1, warehouseStateMap, defaultOriginState)
    );
    const bom = "\uFEFF";
    return `${bom}${headerLine}\r\n${rows.join("\r\n")}`;
  }

  private static buildExportSalesFilter(query: {
    fromDate?: string;
    toDate?: string;
    status?: "delivered" | "active_sales" | "all_placed";
    paymentMethod?: "prepaid" | "cod";
  }): any {
    const dbQuery: any = {};

    if (query.status === "active_sales") {
      dbQuery.status = { $in: ["confirmed", "processing", "packed", "shipped", "delivered"] };
    } else if (query.status === "all_placed") {
      dbQuery.status = { $nin: ["failed", "pending_payment"] };
    } else {
      dbQuery.status = "delivered";
    }

    if (query.paymentMethod === "prepaid") {
      dbQuery.paymentMethod = { $ne: "cod" };
    } else if (query.paymentMethod === "cod") {
      dbQuery.paymentMethod = "cod";
    }

    if (query.fromDate || query.toDate) {
      dbQuery.createdAt = {};
      if (query.fromDate) {
        const isYmd = /^\d{4}-\d{2}-\d{2}$/.test(query.fromDate.trim());
        const start = isYmd
          ? new Date(`${query.fromDate.trim()}T00:00:00.000+05:30`)
          : new Date(query.fromDate);
        if (!Number.isNaN(start.getTime())) {
          if (!isYmd) start.setHours(0, 0, 0, 0);
          dbQuery.createdAt.$gte = start;
        }
      }
      if (query.toDate) {
        const isYmd = /^\d{4}-\d{2}-\d{2}$/.test(query.toDate.trim());
        const end = isYmd
          ? new Date(`${query.toDate.trim()}T23:59:59.999+05:30`)
          : new Date(query.toDate);
        if (!Number.isNaN(end.getTime())) {
          if (!isYmd) end.setHours(23, 59, 59, 999);
          dbQuery.createdAt.$lte = end;
        }
      }
      if (
        dbQuery.createdAt.$gte &&
        dbQuery.createdAt.$lte &&
        dbQuery.createdAt.$gte > dbQuery.createdAt.$lte
      ) {
        throw new ValidationError("From date cannot be later than To date");
      }
      if (Object.keys(dbQuery.createdAt).length === 0) {
        delete dbQuery.createdAt;
      }
    }

    return dbQuery;
  }

  /**
   * Builds a styled Excel (.xlsx) buffer matching the client's colored, wrapped Tally Sales format.
   */
  static async buildTallySalesXlsxBuffer(
    orders: AsyncIterable<any> | any[],
    warehouseStateMap: Map<string, string> = new Map(),
    defaultOriginState = "Maharashtra"
  ): Promise<Buffer> {
    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Sales");

    const yellowCols = new Set([1, 7, 8, 9, 15, 16, 17, 18]);
    const orangeCols = new Set([2, 3, 4, 5, 6, 10, 11, 12, 13, 14]);
    const colWidths = [13, 14, 10, 24, 13, 12, 13, 16, 16, 18, 18, 16, 12, 16, 13, 14, 11, 13, 14, 14, 14, 28, 10, 10];
    const thinBorder = {
      top: { style: "thin" as const, color: { argb: "FF000000" } },
      left: { style: "thin" as const, color: { argb: "FF000000" } },
      bottom: { style: "thin" as const, color: { argb: "FF000000" } },
      right: { style: "thin" as const, color: { argb: "FF000000" } },
    };

    const headerRow = sheet.addRow(this.TALLY_SALES_HEADERS);
    headerRow.height = 46;
    headerRow.eachCell((cell, colNumber) => {
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF000000" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = thinBorder;
      if (yellowCols.has(colNumber)) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } };
      } else if (orangeCols.has(colNumber)) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFC000" } };
      }
    });

    colWidths.forEach((w, idx) => {
      sheet.getColumn(idx + 1).width = w;
    });

    const twoDecimalCols = new Set([7, 15, 16, 17, 18, 19, 20, 21, 23]);
    let voucherNum = 0;
    for await (const order of orders as any) {
      voucherNum += 1;
      const values = this.buildTallySalesRowValues(
        order,
        voucherNum,
        warehouseStateMap,
        defaultOriginState
      );
      const dataRow = sheet.addRow(values);
      dataRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: "Calibri", size: 10 };
        cell.border = thinBorder;
        if (colNumber === 3 && typeof cell.value === "number") {
          cell.numFmt = "0";
        } else if (twoDecimalCols.has(colNumber) && typeof cell.value === "number") {
          cell.numFmt = "0.00";
        }
      });
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Exports placed/delivered sales invoices as a styled Excel (.xlsx) workbook.
   */
  static async exportSalesXlsx(query: {
    fromDate?: string;
    toDate?: string;
    status?: "delivered" | "active_sales" | "all_placed";
    paymentMethod?: "prepaid" | "cod";
  }): Promise<{ buffer: Buffer; filename: string }> {
    const dbQuery = this.buildExportSalesFilter(query);
    const { OrderModel } = await import("./order.model");
    const { WarehouseModel } = await import("../warehouse/warehouse.model");

    const warehouses = await WarehouseModel.find({}).select("_id state isDefault").lean().exec();
    const warehouseStateMap = new Map<string, string>();
    let defaultOriginState = "Maharashtra";
    for (const wh of warehouses as any[]) {
      if (wh?._id && wh?.state) {
        warehouseStateMap.set(String(wh._id), String(wh.state));
      }
      if (wh?.isDefault && wh?.state) {
        defaultOriginState = String(wh.state);
      }
    }

    const cursor = OrderModel.find(dbQuery)
      .sort({ createdAt: 1 })
      .select(
        "orderNumber createdAt status paymentMethod pricing shippingAddress customerGstin warehouseId"
      )
      .lean()
      .cursor({ batchSize: 250 });

    const buffer = await this.buildTallySalesXlsxBuffer(
      cursor,
      warehouseStateMap,
      defaultOriginState
    );
    const today = new Date().toISOString().slice(0, 10);
    return {
      buffer,
      filename: `sales-invoices-tally-${today}.xlsx`,
    };
  }

  /**
   * Streams placed/delivered sales invoices in Tally-compatible CSV format using a MongoDB cursor
   * so arbitrarily large date ranges (1 Year / All Time) export without row truncation or RAM spikes.
   */
  static async exportSalesCsvStream(query: {
    fromDate?: string;
    toDate?: string;
    status?: "delivered" | "active_sales" | "all_placed";
    paymentMethod?: "prepaid" | "cod";
  }): Promise<{ stream: ReadableStream<Uint8Array>; filename: string }> {
    const dbQuery = this.buildExportSalesFilter(query);

    const { OrderModel } = await import("./order.model");
    const { WarehouseModel } = await import("../warehouse/warehouse.model");

    const warehouses = await WarehouseModel.find({}).select("_id state isDefault").lean().exec();
    const warehouseStateMap = new Map<string, string>();
    let defaultOriginState = "Maharashtra";
    for (const wh of warehouses as any[]) {
      if (wh?._id && wh?.state) {
        warehouseStateMap.set(String(wh._id), String(wh.state));
      }
      if (wh?.isDefault && wh?.state) {
        defaultOriginState = String(wh.state);
      }
    }

    const cursor = OrderModel.find(dbQuery)
      .sort({ createdAt: 1 })
      .select(
        "orderNumber createdAt status paymentMethod pricing shippingAddress customerGstin warehouseId"
      )
      .lean()
      .cursor({ batchSize: 250 });

    const encoder = new TextEncoder();
    const headerLine = this.TALLY_SALES_HEADERS.map((h) => this.escapeTallyCsvCell(h)).join(",");

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          controller.enqueue(encoder.encode(`\uFEFF${headerLine}`));
          let voucherNum = 0;
          for await (const order of cursor) {
            voucherNum += 1;
            const row = OrderService.formatTallySalesRow(
              order,
              voucherNum,
              warehouseStateMap,
              defaultOriginState
            );
            controller.enqueue(encoder.encode(`\r\n${row}`));
          }
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
      async cancel() {
        await cursor.close().catch(() => {});
      },
    });

    const today = new Date().toISOString().slice(0, 10);
    return {
      stream,
      filename: `sales-invoices-tally-${today}.csv`,
    };
  }

  private static readonly CANCELLED_ONLY_CSV_HEADERS = [
    "Order Number",
    "Status",
    "Order Date (IST)",
    "Cancelled Date (IST)",
    "Customer Name",
    "Phone",
    "Email",
    "City",
    "State",
    "Pincode",
    "Payment Method",
    "Amount (INR)",
    "Items",
    "Cancel Reason",
    "Cancelled By",
    "Payment Ref",
  ];

  private static readonly FAILED_ONLY_CSV_HEADERS = [
    "Order Number",
    "Status",
    "Order Date (IST)",
    "Customer Name",
    "Phone",
    "Email",
    "City",
    "State",
    "Pincode",
    "Payment Method",
    "Amount (INR)",
    "Items",
    "Failure Reason",
    "Payment Ref",
  ];

  private static readonly CANCELLED_FAILED_CSV_HEADERS = [
    "Order Number",
    "Status",
    "Order Date (IST)",
    "Cancelled Date (IST)",
    "Customer Name",
    "Phone",
    "Email",
    "City",
    "State",
    "Pincode",
    "Payment Method",
    "Amount (INR)",
    "Items",
    "Reason",
    "Cancelled By",
    "Payment Ref",
  ];

  private static buildCancelledFailedCsvQuery(query: {
    status?: "cancelled" | "failed" | "both";
    fromDate?: string;
    toDate?: string;
    paymentMethod?: "prepaid" | "cod";
    search?: string;
  }): any {
    const dbQuery: any = {};
    const statusMode = query.status || "both";
    if (statusMode === "cancelled") {
      dbQuery.status = "cancelled";
    } else if (statusMode === "failed") {
      dbQuery.status = { $in: ["failed", "pending_payment"] };
    } else {
      dbQuery.status = { $in: ["cancelled", "failed", "pending_payment"] };
    }

    if (query.paymentMethod === "prepaid") {
      dbQuery.paymentMethod = { $ne: "cod" };
    } else if (query.paymentMethod === "cod") {
      dbQuery.paymentMethod = "cod";
    }

    const andConditions: any[] = [];

    if (query.fromDate || query.toDate) {
      const dateRange: any = {};
      if (query.fromDate) {
        const isYmd = /^\d{4}-\d{2}-\d{2}$/.test(query.fromDate.trim());
        const start = isYmd
          ? new Date(`${query.fromDate.trim()}T00:00:00.000+05:30`)
          : new Date(query.fromDate);
        if (!Number.isNaN(start.getTime())) {
          if (!isYmd) start.setHours(0, 0, 0, 0);
          dateRange.$gte = start;
        }
      }
      if (query.toDate) {
        const isYmd = /^\d{4}-\d{2}-\d{2}$/.test(query.toDate.trim());
        const end = isYmd
          ? new Date(`${query.toDate.trim()}T23:59:59.999+05:30`)
          : new Date(query.toDate);
        if (!Number.isNaN(end.getTime())) {
          if (!isYmd) end.setHours(23, 59, 59, 999);
          dateRange.$lte = end;
        }
      }
      if (dateRange.$gte && dateRange.$lte && dateRange.$gte > dateRange.$lte) {
        throw new ValidationError("From date cannot be later than To date");
      }
      if (Object.keys(dateRange).length > 0) {
        if (statusMode === "cancelled") {
          andConditions.push({
            $or: [
              { cancelledAt: dateRange },
              { "cancellationRequest.reviewedAt": dateRange },
              { createdAt: dateRange },
            ],
          });
        } else {
          dbQuery.createdAt = dateRange;
        }
      }
    }

    if (query.search && query.search.trim()) {
      const cleanSearch = query.search.trim();
      const strippedOrder = cleanSearch.replace(/^(order|ord|#|\s)+/i, "").trim();
      const escaped = cleanSearch.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      const escapedOrder = strippedOrder.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      const orConds: any[] = [
        { orderNumber: { $regex: escaped, $options: "i" } },
        { "shippingAddress.fullName": { $regex: escaped, $options: "i" } },
        { "shippingAddress.phone": { $regex: escaped, $options: "i" } },
        { guestEmail: { $regex: escaped, $options: "i" } },
        { "items.name": { $regex: escaped, $options: "i" } },
        { "items.sku": { $regex: escaped, $options: "i" } },
      ];
      if (strippedOrder && strippedOrder !== cleanSearch) {
        orConds.push({ orderNumber: { $regex: escapedOrder, $options: "i" } });
      }
      andConditions.push({ $or: orConds });
    }

    if (andConditions.length > 0) {
      dbQuery.$and = andConditions;
    }

    return dbQuery;
  }

  static formatCancelledFailedCsvRow(
    order: any,
    mode: "cancelled" | "failed" | "both" = "both"
  ): string {
    const formatIstDateTime = (dateVal: any): string => {
      if (!dateVal) return "";
      const d = new Date(dateVal);
      if (Number.isNaN(d.getTime())) return "";
      return new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      })
        .format(d)
        .replace(",", "");
    };

    const status = String(order?.status || "");
    const addr = order?.shippingAddress || {};
    const email = order?.guestEmail || addr?.email || order?.userId?.email || "";
    const itemsSummary = Array.isArray(order?.items)
      ? order.items
          .map((item: any) => `${item?.name || "Item"} x ${Number(item?.quantity || 1)}`)
          .join("; ")
      : "";
    const cancelReason =
      order?.cancelReason ||
      order?.cancellationRequest?.reason ||
      order?.cancellationRequest?.adminNote ||
      "";
    const reason =
      status === "cancelled" ? cancelReason : order?.failureReason || "";
    const cancelledAtValue =
      order?.cancelledAt || order?.cancellationRequest?.reviewedAt || "";
    const amount = Number(order?.pricing?.total ?? 0);

    const cells: { val: unknown; isNumeric?: boolean }[] =
      mode === "failed"
        ? [
            { val: order?.orderNumber || "" },
            { val: status },
            { val: formatIstDateTime(order?.createdAt) },
            { val: addr?.fullName || "" },
            { val: addr?.phone || "" },
            { val: email },
            { val: addr?.city || "" },
            { val: addr?.state || "" },
            { val: addr?.pincode || "" },
            { val: String(order?.paymentMethod || "").toUpperCase() },
            { val: Number.isFinite(amount) ? amount.toFixed(2) : "0.00", isNumeric: true },
            { val: itemsSummary },
            { val: order?.failureReason || "" },
            { val: order?.paymentId || "" },
          ]
        : [
            { val: order?.orderNumber || "" },
            { val: status },
            { val: formatIstDateTime(order?.createdAt) },
            { val: status === "cancelled" ? formatIstDateTime(cancelledAtValue) : "" },
            { val: addr?.fullName || "" },
            { val: addr?.phone || "" },
            { val: email },
            { val: addr?.city || "" },
            { val: addr?.state || "" },
            { val: addr?.pincode || "" },
            { val: String(order?.paymentMethod || "").toUpperCase() },
            { val: Number.isFinite(amount) ? amount.toFixed(2) : "0.00", isNumeric: true },
            { val: itemsSummary },
            { val: reason },
            { val: status === "cancelled" ? order?.cancelledBy || "" : "" },
            { val: order?.paymentId || "" },
          ];

    return cells
      .map((cell) => this.escapeTallyCsvCell(cell.val, Boolean(cell.isNumeric)))
      .join(",");
  }

  /**
   * Streams Cancelled and/or Failed payment orders in a simple, Excel-friendly UTF-8 CSV.
   */
  static async exportCancelledFailedCsvStream(query: {
    status?: "cancelled" | "failed" | "both";
    fromDate?: string;
    toDate?: string;
    paymentMethod?: "prepaid" | "cod";
    search?: string;
  }): Promise<{ stream: ReadableStream<Uint8Array>; filename: string }> {
    const mode = query.status || "both";
    const dbQuery = this.buildCancelledFailedCsvQuery(query);
    const { OrderModel } = await import("./order.model");

    const orders = await OrderModel.find(dbQuery)
      .sort({ createdAt: -1 })
      .select(
        "orderNumber status createdAt cancelledAt cancelReason cancelledBy cancellationRequest failureReason guestEmail shippingAddress paymentMethod pricing items paymentId userId"
      )
      .lean()
      .exec();

    const userIds = Array.from(
      new Set(
        orders
          .filter((o: any) => !o?.guestEmail && !o?.shippingAddress?.email && o?.userId)
          .map((o: any) => String(o.userId))
      )
    );
    const userEmailMap = new Map<string, string>();
    if (userIds.length > 0) {
      try {
        const { UserModel } = await import("../user/user.model");
        const users = await UserModel.find({ _id: { $in: userIds } })
          .select("_id email")
          .lean()
          .exec();
        for (const u of users as any[]) {
          if (u?._id && u?.email) {
            userEmailMap.set(String(u._id), String(u.email));
          }
        }
      } catch (err) {
        logger.warn("[OrderService] Failed to resolve user emails for CSV export:", err);
      }
    }

    const encoder = new TextEncoder();
    const headers =
      mode === "cancelled"
        ? this.CANCELLED_ONLY_CSV_HEADERS
        : mode === "failed"
        ? this.FAILED_ONLY_CSV_HEADERS
        : this.CANCELLED_FAILED_CSV_HEADERS;
    const headerLine = headers.map((h) => this.escapeTallyCsvCell(h)).join(",");
    const lines = [headerLine];
    for (const order of orders as any[]) {
      const uid = order?.userId ? String(order.userId) : "";
      const enriched =
        uid && !order?.guestEmail && !order?.shippingAddress?.email && userEmailMap.has(uid)
          ? { ...order, guestEmail: userEmailMap.get(uid) }
          : order;
      lines.push(OrderService.formatCancelledFailedCsvRow(enriched, mode));
    }
    const csvBytes = encoder.encode(`\uFEFF${lines.join("\r\n")}`);

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(csvBytes);
        controller.close();
      },
    });

    const today = new Date().toISOString().slice(0, 10);
    return {
      stream,
      filename: `orders-${mode}-${today}.csv`,
    };
  }

  /**
   * Imports pre-authorized/successful Snapmint orders from Snapmint's portal export (CSV/XLSX)
   * directly into the standard confirmed order flow (orderNumber, stock, payment, email, WhatsApp, invoice).
   */
  /**
   * Finds an existing customer by email or auto-registers a verified customer account
   * with an unguessable random password so Snapmint-imported buyers can set their own
   * password via Forgot Password OTP and view their orders.
   */
  private static async findOrCreateSnapmintCustomerUser(
    primaryRow: import("../../core/utils/snapmintCsvParser").ParsedSnapmintOrderRow,
    session?: mongoose.ClientSession
  ): Promise<string | undefined> {
    const rawEmail = String(primaryRow.email || "").trim();
    const normalizedEmail = rawEmail.toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return undefined;
    }

    const { UserModel } = await import("../user/user.model");
    const escapedEmail = normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const existingUser: any = await UserModel.findOne({
      $or: [{ email: normalizedEmail }, { email: new RegExp(`^${escapedEmail}$`, "i") }],
    })
      .select("_id")
      .session(session || null)
      .lean()
      .exec();

    if (existingUser?._id) {
      return String(existingUser._id);
    }

    const nameParts = String(primaryRow.customerName || "").trim().split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || "Rider";
    const lastName = nameParts.slice(1).join(" ");
    const bcrypt = (await import("bcryptjs")).default;
    const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);

    try {
      const createdUsers = await UserModel.create(
        [
          {
            email: normalizedEmail,
            firstName,
            lastName,
            phone: primaryRow.phone || "",
            role: "customer",
            isActive: true,
            isEmailVerified: true,
            emailVerifiedAt: new Date(),
            password: randomPasswordHash,
            addresses: primaryRow.address
              ? [
                  {
                    street: primaryRow.address,
                    city: primaryRow.city || "",
                    state: formatIndianStateName(primaryRow.state),
                    pincode: primaryRow.pincode || "",
                    country: "India",
                    isDefault: true,
                  },
                ]
              : [],
          },
        ],
        session ? { session } : undefined
      );
      return createdUsers[0]?._id ? String(createdUsers[0]._id) : undefined;
    } catch (err: any) {
      if (err?.code === 11000) {
        const dupUser: any = await UserModel.findOne({ email: normalizedEmail })
          .select("_id")
          .session(session || null)
          .lean()
          .exec();
        if (dupUser?._id) return String(dupUser._id);
      }
      throw err;
    }
  }

  static async adminImportSnapmintOrders(
    rows: import("../../core/utils/snapmintCsvParser").ParsedSnapmintOrderRow[]
  ): Promise<{ importedCount: number; orderNumbers: string[] }> {
    const { OrderModel } = await import("./order.model");
    const { ProductModel } = await import("../product/product.model");
    const { PaymentModel } = await import("../payment/payment.model");

    // Group rows by Loan App Id so multi-item cart orders combine into a single Order
    const groupedByLoanId = new Map<string, typeof rows>();
    for (const row of rows) {
      const group = groupedByLoanId.get(row.loanAppId) || [];
      group.push(row);
      groupedByLoanId.set(row.loanAppId, group);
    }

    const orderNumbers: string[] = [];

    for (const [loanAppId, groupRows] of groupedByLoanId.entries()) {
      const primaryRow = groupRows[0]!;
      const idempotencyKey = `snapmint_import_${loanAppId}`;
      const existing: any = await OrderModel.findOne({
        $or: [{ orderNumber: loanAppId }, { idempotencyKey }, { paymentId: loanAppId }],
      })
        .select("_id orderNumber userId")
        .lean()
        .exec();

      if (existing) {
        if (primaryRow.parsedAuthorizedDate) {
          await OrderModel.updateOne(
            { _id: existing._id, idempotencyKey },
            { $set: { createdAt: primaryRow.parsedAuthorizedDate } },
            { timestamps: false }
          ).exec();
          await PaymentModel.updateOne(
            { orderId: String(existing._id), idempotencyKey: `snapmint_import_pay_${loanAppId}` },
            { $set: { createdAt: primaryRow.parsedAuthorizedDate } },
            { timestamps: false }
          ).exec();
        }
        if (!existing.userId && primaryRow.email) {
          const customerUserId = await this.findOrCreateSnapmintCustomerUser(primaryRow);
          if (customerUserId) {
            await OrderModel.updateOne(
              { _id: existing._id, idempotencyKey },
              { $set: { userId: customerUserId } },
              { timestamps: false }
            ).exec();
          }
        }
        continue;
      }

      const orderNumber = loanAppId;

      const resolvedItems: Array<{
        productId: string;
        variantId?: string;
        variantName?: string;
        name: string;
        sku: string;
        slug?: string;
        hsnCode?: string;
        taxRate: number;
        dbPrice: number;
        image?: string;
        weight?: number;
        weightUnit?: string;
        length?: number;
        breadth?: number;
        height?: number;
        dimensionUnit?: string;
      }> = [];

      for (const row of groupRows) {
        const escapedSku = row.sku.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const skuRegex = new RegExp(`^${escapedSku}$`, "i");
        const product: any = await ProductModel.findOne({
          $or: [{ sku: skuRegex }, { "variants.sku": skuRegex }],
        })
          .lean()
          .exec();

        if (!product) {
          throw new ValidationError(`Product not found for SKU Code "${row.sku}" (Loan App Id: ${loanAppId})`);
        }

        const matchedVariant = Array.isArray(product.variants)
          ? product.variants.find((v: any) => skuRegex.test(String(v?.sku || "").trim()))
          : undefined;

        const firstVariantImg = matchedVariant?.images?.[0];
        const firstProductImg = product.images?.[0];
        const rawImg = firstVariantImg || firstProductImg;
        const itemImage =
          typeof rawImg === "string"
            ? rawImg
            : rawImg && typeof rawImg === "object" && typeof rawImg.url === "string"
            ? rawImg.url
            : undefined;

        const gstRate = getTaxRateFromClass(product.taxClassName || product.taxClass) || 18;
        const dbPrice = Number(
          matchedVariant?.price || resolveActiveSpecialPrice(product) || product.basePrice || row.orderValue
        );

        resolvedItems.push({
          productId: String(product._id),
          variantId: matchedVariant?.id ? String(matchedVariant.id) : undefined,
          variantName: matchedVariant
            ? Object.values(matchedVariant.attributes || {}).filter(Boolean).join(" / ") || matchedVariant.sku
            : undefined,
          name: product.name,
          sku: matchedVariant?.sku || product.sku || row.sku,
          slug: product.slug,
          hsnCode: matchedVariant?.hsnCode || product.hsnCode,
          taxRate: gstRate,
          dbPrice: dbPrice > 0 ? dbPrice : 1,
          image: itemImage,
          weight: matchedVariant?.weight ?? product.weight,
          weightUnit: matchedVariant?.weightUnit ?? product.weightUnit,
          length: matchedVariant?.length ?? product.length,
          breadth: matchedVariant?.breadth ?? product.breadth,
          height: matchedVariant?.height ?? product.height,
          dimensionUnit: matchedVariant?.dimensionUnit ?? product.dimensionUnit,
        });
      }

      const total = Math.round(primaryRow.orderValue);
      const dbPriceSum = resolvedItems.reduce((sum, itm) => sum + itm.dbPrice, 0) || resolvedItems.length;

      let remainingTotal = total;
      const orderItems = resolvedItems.map((itm, idx) => {
        const allocatedPrice =
          idx === resolvedItems.length - 1
            ? Math.max(0, remainingTotal)
            : Math.round((total * itm.dbPrice) / dbPriceSum);
        remainingTotal -= allocatedPrice;
        const itemTax = calculateInclusiveTax(allocatedPrice, itm.taxRate);
        return {
          productId: itm.productId,
          variantId: itm.variantId,
          variantName: itm.variantName,
          name: itm.name,
          sku: itm.sku,
          slug: itm.slug,
          hsnCode: itm.hsnCode,
          taxRate: itm.taxRate,
          taxAmount: Number(itemTax.taxAmount.toFixed(2)),
          unitPrice: allocatedPrice,
          quantity: 1,
          image: itm.image,
          weight: itm.weight,
          weightUnit: itm.weightUnit,
          length: itm.length,
          breadth: itm.breadth,
          height: itm.height,
          dimensionUnit: itm.dimensionUnit,
        };
      });

      const totalTax = Number(orderItems.reduce((s, i) => s + i.taxAmount, 0).toFixed(2));
      const subtotal = Number((total - totalTax).toFixed(2));
      const primaryTaxRate = orderItems[0]?.taxRate || 18;
      const orderDate = primaryRow.parsedAuthorizedDate;

      let createdOrder: any = null;
      await withTransactionSafe(async (session) => {
        let zeroStockCount = 0;
        for (const itm of orderItems) {
          const decremented = await ProductRepository.decrementStock(itm.productId, itm.variantId, 1, session);
          if (!decremented) zeroStockCount += 1;
          await ProductRepository.incrementSalesCount(itm.productId, 1, session);
        }

        const stockNote =
          zeroStockCount > 0
            ? ` | Note: DB stock was 0 for ${zeroStockCount} item(s) at import time — verify physical inventory.`
            : "";

        const customerUserId = await this.findOrCreateSnapmintCustomerUser(primaryRow, session);

        const orderDocs = await OrderModel.create(
          [
            {
              orderNumber,
              ...(customerUserId ? { userId: customerUserId } : {}),
              guestEmail: primaryRow.email || undefined,
              customerEmail: primaryRow.email || undefined,
              status: "confirmed",
              paymentMethod: "snapmint",
              paymentId: loanAppId,
              gatewayOrderId: orderNumber,
              idempotencyKey,
              items: orderItems,
              pricing: {
                subtotal,
                tax: totalTax,
                taxRate: primaryTaxRate,
                shipping: 0,
                discount: 0,
                couponDiscount: 0,
                codHandlingFee: 0,
                total,
                codAmountToCollect: 0,
                codPartialPaymentAmount: 0,
              },
              shippingAddress: {
                fullName: primaryRow.customerName,
                phone: primaryRow.phone,
                street: primaryRow.address,
                addressLine1: primaryRow.address,
                city: primaryRow.city,
                state: formatIndianStateName(primaryRow.state),
                pincode: primaryRow.pincode,
                country: "India",
                email: primaryRow.email || undefined,
              },
              notes: [
                {
                  text: `Imported from Snapmint portal (Loan App Id: ${loanAppId})${stockNote}`,
                  author: "admin",
                  timestamp: new Date(),
                },
              ],
              ...(orderDate ? { createdAt: orderDate } : {}),
            },
          ],
          session ? { session } : undefined
        );

        createdOrder = orderDocs[0];

        await PaymentModel.create(
          [
            {
              orderId: String(createdOrder._id),
              status: "captured",
              amount: total,
              gatewayOrderId: orderNumber,
              gatewayPaymentId: loanAppId,
              method: "snapmint",
              gateway: "snapmint",
              paymentPurpose: "order",
              idempotencyKey: `snapmint_import_pay_${loanAppId}`,
              ...(orderDate ? { createdAt: orderDate } : {}),
            },
          ],
          session ? { session } : undefined
        );
      });

      if (createdOrder) {
        orderNumbers.push(orderNumber);
        const plainOrder = typeof createdOrder.toObject === "function" ? createdOrder.toObject() : createdOrder;
        void this.dispatchOrderConfirmationEmail(plainOrder, null).catch(() => {});
        void sendOrderConfirmedWhatsApp(plainOrder, null).catch(() => {});
        this.triggerEdgistifyAutoPush(String(createdOrder._id));
        try {
          const { adminEventHub } = await import("../../core/events/adminEventHub");
          adminEventHub.publish("ORDER_UPDATED", { orderId: String(createdOrder._id) });
        } catch {}
      }
    }

    return {
      importedCount: orderNumbers.length,
      orderNumbers,
    };
  }

  /**
   * Admin-triggered WhatsApp order verification check (with Quick Reply buttons).
   */
  static async adminSendWhatsAppConfirmation(orderId: string): Promise<{ sent: boolean; reason?: string }> {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    const { sendOrderVerificationWhatsApp } = await import("../../core/notifications/whatsapp");
    const resolvedUser = order.userId ? await UserRepository.findById(order.userId) : null;
    const res = await sendOrderVerificationWhatsApp(order, resolvedUser);

    if (!res.sent) {
      void recordOrderNotificationIssue(
        String((order as any)._id || order.id || orderId),
        "confirmed_wa",
        res.skipped ? "skipped" : "failed",
        res.reason || "WhatsApp verification message could not be sent",
        order.orderNumber
      );
      throw new ValidationError(res.reason || "WhatsApp verification message could not be sent");
    }

    const dbOrderId = String((order as any)._id || order.id || orderId);
    void clearOrderNotificationIssue(dbOrderId, "confirmed_wa");
    const { OrderModel } = await import("./order.model");
    const currentWaStatus = (order as any).whatsappVerificationStatus;
    const nextWaStatus =
      currentWaStatus === "confirmed" || currentWaStatus === "cancelled" ? currentWaStatus : "sent";

    const updateSet: Record<string, any> = {
      whatsappVerificationStatus: nextWaStatus,
    };
    if (!(order as any).confirmedWaSentAt) {
      updateSet.confirmedWaSentAt = new Date();
    }

    await OrderModel.findByIdAndUpdate(dbOrderId, {
      $set: updateSet,
      $push: {
        whatsappMessages: {
          direction: "outbound",
          text: `Order verification check sent for #${order.orderNumber}`,
          sender: "admin",
          timestamp: new Date(),
        },
        notes: {
          text: `[WhatsApp Sent] Order confirmation check sent to ${order.shippingAddress?.phone || "customer"}`,
          author: "admin",
          timestamp: new Date(),
        },
      },
    });

    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("ORDER_UPDATED", { orderId: dbOrderId, orderNumber: order.orderNumber });
    } catch {}

    return { sent: true };
  }

  /**
   * Generates/retrieves the public S3 invoice PDF and sends it directly to the customer via WhatsApp.
   */
  static async adminSendInvoiceWhatsApp(orderId: string): Promise<{ sent: boolean; invoiceUrl: string }> {
    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }
    if (order.status === "failed" || order.status === "pending_payment") {
      throw new ValidationError("Invoices cannot be sent for unpaid or failed orders");
    }

    const { InvoiceGenerator } = require("../../core/utils/invoiceGenerator");
    const invoiceUrl = await InvoiceGenerator.generateAndSaveInvoice(order);

    const { sendInvoicePdfWhatsApp } = await import("../../core/notifications/whatsapp");
    const resolvedUser = order.userId ? await UserRepository.findById(order.userId) : null;
    const res = await sendInvoicePdfWhatsApp(order, invoiceUrl, resolvedUser);

    if (!res.sent) {
      void recordOrderNotificationIssue(
        String((order as any)._id || order.id || orderId),
        "invoice_wa",
        res.skipped ? "skipped" : "failed",
        res.reason || "Failed to send invoice PDF on WhatsApp",
        order.orderNumber
      );
      throw new ValidationError(res.reason || "Failed to send invoice PDF on WhatsApp");
    }

    const dbOrderId = String((order as any)._id || order.id || orderId);
    void clearOrderNotificationIssue(dbOrderId, "invoice_wa");
    const { OrderModel } = await import("./order.model");
    await OrderModel.findByIdAndUpdate(dbOrderId, {
      $push: {
        whatsappMessages: {
          direction: "outbound",
          text: `Invoice PDF sent on WhatsApp (#${order.orderNumber})`,
          sender: "admin",
          timestamp: new Date(),
        },
        notes: {
          text: `[WhatsApp Invoice] Invoice PDF sent to ${order.shippingAddress?.phone || "customer"}`,
          author: "admin",
          timestamp: new Date(),
        },
      },
    });

    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("ORDER_UPDATED", { orderId: dbOrderId, orderNumber: order.orderNumber });
    } catch {}

    return { sent: true, invoiceUrl };
  }

  /**
   * Sends a free-form WhatsApp reply from Admin Order Detail and records it in whatsappMessages.
   */
  static async adminReplyWhatsAppMessage(orderId: string, messageText: string): Promise<{ sent: boolean }> {
    const cleanText = String(messageText || "").trim();
    if (!cleanText) {
      throw new ValidationError("Reply message cannot be empty");
    }

    const order = await OrderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order");
    }

    const phone = order.shippingAddress?.phone;
    if (!phone) {
      throw new ValidationError("Customer phone number is missing on this order");
    }

    const { sendWhatsAppTextReply } = await import("../../core/notifications/whatsapp");
    const res = await sendWhatsAppTextReply(phone, cleanText, order.shippingAddress?.fullName || "Rider");
    if (!res.sent) {
      throw new ValidationError(res.reason || "Failed to send WhatsApp reply");
    }

    const dbOrderId = String((order as any)._id || order.id || orderId);
    const { OrderModel } = await import("./order.model");
    await OrderModel.findByIdAndUpdate(dbOrderId, {
      $push: {
        whatsappMessages: {
          direction: "outbound",
          text: cleanText,
          sender: "admin",
          timestamp: new Date(),
        },
        notes: {
          text: `[WhatsApp Admin Reply] "${cleanText}"`,
          author: "admin",
          timestamp: new Date(),
        },
      },
    });

    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("ORDER_UPDATED", { orderId: dbOrderId, orderNumber: order.orderNumber });
    } catch {}

    return { sent: true };
  }

  /**
   * Processes incoming WhatsApp message/button-reply webhooks from AiSensy
   * and logs the customer's reply + verification status onto their latest matching Order.
   */
  static async handleAiSensyIncomingWebhook(payload: any): Promise<{ matched: boolean; orderId?: string }> {
    const data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
    const msgObj = data?.message && typeof data.message === "object" ? data.message : {};
    const customerObj = data?.customer && typeof data.customer === "object" ? data.customer : {};

    const rawPhone = String(
      customerObj?.phone_number ||
        customerObj?.phoneNumber ||
        msgObj?.from ||
        data?.phone ||
        data?.mobile ||
        payload?.phone ||
        ""
    ).replace(/\D/g, "");
    const last10 = rawPhone.slice(-10);

    const replyText = String(
      msgObj?.button?.text ||
        msgObj?.interactive?.button_reply?.title ||
        msgObj?.text?.body ||
        (typeof msgObj?.text === "string" ? msgObj.text : "") ||
        msgObj?.message ||
        data?.text ||
        data?.message_text ||
        payload?.text ||
        ""
    ).trim();

    if (!last10 || last10.length !== 10 || !replyText) {
      return { matched: false };
    }

    const { OrderModel } = await import("./order.model");
    const phoneSuffixRegex = `${last10}\\s*$`;
    // 1. If the reply explicitly mentions an order number (e.g. #OD-S4R-123), match that exact order first.
    const orderNumMatch = replyText.match(/\b(OD[-A-Z0-9]+)\b/i);
    let matchingOrder: any = null;
    if (orderNumMatch?.[1]) {
      matchingOrder = await OrderModel.findOne({
        orderNumber: orderNumMatch[1].toUpperCase(),
        "shippingAddress.phone": { $regex: phoneSuffixRegex },
      })
        .select("_id orderNumber status whatsappVerificationStatus")
        .lean()
        .exec();
    }

    // 2. Otherwise prefer the latest active (non-terminal) order awaiting verification ("sent").
    if (!matchingOrder) {
      matchingOrder = await OrderModel.findOne({
        "shippingAddress.phone": { $regex: phoneSuffixRegex },
        whatsappVerificationStatus: "sent",
        status: { $nin: ["cancelled", "failed", "refunded", "delivered"] },
      })
        .sort({ createdAt: -1 })
        .select("_id orderNumber status whatsappVerificationStatus")
        .lean()
        .exec();
    }

    // 3. Fallback to the latest order for that phone number.
    if (!matchingOrder) {
      matchingOrder = await OrderModel.findOne({
        "shippingAddress.phone": { $regex: phoneSuffixRegex },
      })
        .sort({ createdAt: -1 })
        .select("_id orderNumber status whatsappVerificationStatus")
        .lean()
        .exec();
    }

    if (!matchingOrder) {
      logger.info("[AiSensyWebhook] Received reply for unmatched phone", { phoneSuffix: last10.slice(-4) });
      return { matched: false };
    }

    const lowerReply = replyText.toLowerCase();
    const isNegatedCancel = /\b(don'?t|dont|do\s+not|not\s+going\s+to|never)\s+(want\s+to\s+)?cancel\b/i.test(lowerReply);
    const isNegatedConfirm = /\b(don'?t|dont|do\s+not|not|never|no)\s+(want\s+to\s+)?confirm(ed)?\b/i.test(lowerReply);
    let nextWaStatus = matchingOrder.whatsappVerificationStatus || "replied";
    if (
      !isNegatedConfirm &&
      (lowerReply.includes("yes, confirm") ||
        lowerReply.includes("yes. confirm") ||
        lowerReply.includes("yes confirm") ||
        lowerReply.includes("yes. order confirm") ||
        lowerReply.includes("order confirmed") ||
        lowerReply.includes("confirm order") ||
        lowerReply.includes("confirm my order") ||
        lowerReply === "confirm" ||
        lowerReply === "confirmed" ||
        lowerReply === "yes")
    ) {
      nextWaStatus = "confirmed";
    } else if (!isNegatedCancel && lowerReply.includes("cancel")) {
      nextWaStatus = "cancelled";
    } else if (!matchingOrder.whatsappVerificationStatus || matchingOrder.whatsappVerificationStatus === "sent") {
      nextWaStatus = "replied";
    }

    const orderIdStr = String(matchingOrder._id);
    await OrderModel.findByIdAndUpdate(orderIdStr, {
      $set: { whatsappVerificationStatus: nextWaStatus },
      $push: {
        whatsappMessages: {
          direction: "inbound",
          text: replyText,
          sender: last10,
          timestamp: new Date(),
        },
        notes: {
          text: `[WhatsApp Reply] "${replyText}" (from ${last10})`,
          author: "customer",
          timestamp: new Date(),
        },
      },
    });

    try {
      const { adminEventHub } = await import("../../core/events/adminEventHub");
      adminEventHub.publish("ORDER_UPDATED", { orderId: orderIdStr, orderNumber: matchingOrder.orderNumber });
    } catch {}

    return { matched: true, orderId: orderIdStr };
  }
}
