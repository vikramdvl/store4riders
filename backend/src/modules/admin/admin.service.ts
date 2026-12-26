import mongoose from "mongoose";
import { OrderModel } from "../order/order.model";
import { UserModel } from "../user/user.model";
import { ProductModel } from "../product/product.model";
import { ShipmentModel } from "../shipping/shipment.model";
import { ShippingTrackingEventModel } from "../shipping/models/shipping-tracking-event.model";
import { PaymentModel } from "../payment/payment.model";
import { indexProduct, removeProductFromIndex } from "../../core/search/meilisearch";
import { getCache, setCache } from "../../core/cache/redis";

const UNSETTLED_ORDER_STATUSES = ["failed", "pending_payment", "cancelled", "refunded", "returned"] as const;
const REVENUE_ELIGIBLE_ORDER_STATUSES = [
  "confirmed",
  "processing",
  "packed",
  "shipped",
  "delivered",
  "return_requested",
] as const;

export class AdminService {
  private static async getUnsettledPaymentIssueMap(
    orderIds: string[]
  ): Promise<Map<string, "pending" | "failed" | "refunded">> {
    const issueMap = new Map<string, "pending" | "failed" | "refunded">();
    if (orderIds.length === 0) return issueMap;

    const payments = await PaymentModel.find({
      orderId: { $in: orderIds },
      paymentPurpose: { $ne: "exchange_fee" },
    })
      .select("orderId status")
      .lean()
      .exec();

    const byOrder = new Map<string, string[]>();
    for (const p of payments) {
      const oid = String((p as any).orderId);
      const list = byOrder.get(oid) || [];
      list.push(String((p as any).status || "").toLowerCase());
      byOrder.set(oid, list);
    }

    for (const [oid, statuses] of byOrder.entries()) {
      if (statuses.some((s) => s === "captured" || s === "partially_refunded")) {
        continue;
      }
      if (statuses.some((s) => s === "refunded")) {
        issueMap.set(oid, "refunded");
      } else if (statuses.some((s) => s === "failed")) {
        issueMap.set(oid, "failed");
      } else if (statuses.some((s) => s === "created" || s === "pending")) {
        issueMap.set(oid, "pending");
      }
    }

    return issueMap;
  }

  /**
   * Builds a map of orderId -> primary forward shipment, always preferring an active
   * forward shipment over CANCELLED/FAILED/reverse/exchange-replacement shipments.
   */
  private static buildPreferredForwardShipmentMap(shipments: any[]): Map<string, any> {
    const shipmentMap = new Map<string, any>();
    for (const sh of shipments || []) {
      if (!sh || !sh.orderId) continue;
      if (sh.shipmentType === "reverse") continue;
      if (String(sh.idempotencyKey || "").startsWith("exchange_fwd_")) continue;

      const oid = String(sh.orderId);
      const existing = shipmentMap.get(oid);
      if (!existing) {
        shipmentMap.set(oid, sh);
        continue;
      }

      const existingTerminalBad = ["CANCELLED", "FAILED"].includes(String(existing.status || "").toUpperCase());
      const candidateTerminalBad = ["CANCELLED", "FAILED"].includes(String(sh.status || "").toUpperCase());

      if (existingTerminalBad && !candidateTerminalBad) {
        shipmentMap.set(oid, sh);
      } else if (existingTerminalBad === candidateTerminalBad) {
        const existingMs = existing.createdAt ? new Date(existing.createdAt).getTime() : 0;
        const candidateMs = sh.createdAt ? new Date(sh.createdAt).getTime() : 0;
        if (candidateMs >= existingMs) {
          shipmentMap.set(oid, sh);
        }
      }
    }
    return shipmentMap;
  }

  private static resolveLogisticsFulfillmentStatus(
    order: any,
    shipment: any,
    paymentIssue?: "pending" | "failed" | "refunded"
  ): "NEW" | "PACKED" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "DELIVERED" | "ISSUE" {
    const ordStatus = (order?.status || "").toLowerCase();
    if (UNSETTLED_ORDER_STATUSES.includes(ordStatus as any) || paymentIssue) {
      return "ISSUE";
    }

    if (shipment) {
      const shStatus = (shipment.status || "").toUpperCase();
      if (shStatus === "DELIVERED") return "DELIVERED";
      if (shStatus === "OUT_FOR_DELIVERY") return "OUT_FOR_DELIVERY";
      if (["PICKED_UP", "IN_TRANSIT"].includes(shStatus)) return "IN_TRANSIT";
      if (["READY_TO_SHIP", "AWB_ASSIGNED", "SHIPMENT_CREATED"].includes(shStatus)) return "PACKED";
      if (["NDR", "RTO_INITIATED", "RTO_IN_TRANSIT", "RTO_DELIVERED", "FAILED", "LOST", "DAMAGED"].includes(shStatus)) {
        return "ISSUE";
      }
      if (shStatus === "CANCELLED") {
        // Active shipment was cancelled (e.g. warehouse stockout) — order is ready to be re-packed
        return "NEW";
      }
    }

    if (ordStatus === "delivered") return "DELIVERED";
    if (ordStatus === "shipped") return "IN_TRANSIT";
    if (ordStatus === "packed") return "PACKED";
    if (["confirmed", "processing"].includes(ordStatus)) return "NEW";
    return "ISSUE";
  }

  private static async getNonNewConfirmedOrderIds(): Promise<any[]> {
    const candidateOrders = await OrderModel.find({
      status: { $in: ["confirmed", "processing"] },
    })
      .select("_id status")
      .lean()
      .exec();

    if (!candidateOrders || candidateOrders.length === 0) {
      return [];
    }

    const candidateIds = candidateOrders.map((o) => String(o._id));
    const [candidateShipments, candidatePaymentIssueMap] = await Promise.all([
      ShipmentModel.find({ orderId: { $in: candidateIds } })
        .select("orderId status shipmentType idempotencyKey createdAt")
        .sort({ createdAt: 1 })
        .lean()
        .exec(),
      this.getUnsettledPaymentIssueMap(candidateIds),
    ]);

    const candidateShipmentMap = this.buildPreferredForwardShipmentMap(candidateShipments);

    return candidateOrders
      .filter((ord) => {
        const oid = String(ord._id);
        const sh = candidateShipmentMap.get(oid);
        const payIssue = candidatePaymentIssueMap.get(oid);
        return this.resolveLogisticsFulfillmentStatus(ord, sh, payIssue) !== "NEW";
      })
      .map((ord) => ord._id);
  }
  private static async getPartialRefundTotalsByOrderIds(
    orderIds: string[]
  ): Promise<Map<string, number>> {
    const refundMap = new Map<string, number>();
    if (orderIds.length === 0) return refundMap;

    const partialPayments = await PaymentModel.find({
      orderId: { $in: orderIds },
      paymentPurpose: { $ne: "exchange_fee" },
      status: "partially_refunded",
    })
      .select("orderId refunds")
      .lean()
      .exec();

    for (const p of partialPayments) {
      const oid = String((p as any).orderId);
      const refunded = Array.isArray((p as any).refunds)
        ? (p as any).refunds.reduce((sum: number, r: any) => sum + (Number(r?.amount) || 0), 0)
        : 0;
      if (refunded > 0) {
        refundMap.set(oid, (refundMap.get(oid) || 0) + refunded);
      }
    }
    return refundMap;
  }

  private static async getUnsettledPaymentOrderIds(
    extraMatch: Record<string, any> = {}
  ): Promise<{ unsettledOrderIds: any[]; eligibleOrderDates: Map<string, string>; eligibleOrderIds: string[] }> {
    const candidateOrders = await OrderModel.find({
      status: { $in: [...REVENUE_ELIGIBLE_ORDER_STATUSES] },
      ...extraMatch,
    })
      .select("_id createdAt")
      .lean()
      .exec();

    if (!candidateOrders || candidateOrders.length === 0) {
      return { unsettledOrderIds: [], eligibleOrderDates: new Map(), eligibleOrderIds: [] };
    }

    const candidateIds = candidateOrders.map((o) => String(o._id));
    const paymentIssueMap = await this.getUnsettledPaymentIssueMap(candidateIds);
    const unsettledOrderIds: any[] = [];
    const eligibleOrderIds: string[] = [];
    const eligibleOrderDates = new Map<string, string>();

    for (const o of candidateOrders) {
      const oid = String(o._id);
      if (paymentIssueMap.has(oid)) {
        unsettledOrderIds.push(o._id);
      } else {
        eligibleOrderIds.push(oid);
        if ((o as any).createdAt) {
          eligibleOrderDates.set(oid, new Date((o as any).createdAt).toISOString().slice(0, 10));
        }
      }
    }

    return { unsettledOrderIds, eligibleOrderDates, eligibleOrderIds };
  }

  static async getDashboardStats(userRole?: string) {
    const isLogisticRole = userRole === "logistic";
    const cacheKey = `admin_dashboard_stats_${isLogisticRole ? "logistic" : "all"}`;
    const cachedStats = await getCache(cacheKey);
    if (cachedStats) {
      return cachedStats;
    }

    const { unsettledOrderIds: unsettledPaymentOrderIds, eligibleOrderIds } =
      await this.getUnsettledPaymentOrderIds();
    const unsettledIdExclusion =
      unsettledPaymentOrderIds.length > 0 ? { _id: { $nin: unsettledPaymentOrderIds } } : {};

    const { ProductValidator } = await import("../product/product.validator");
    const parentOnlyFilter = ProductValidator.buildAdminParentOnlyFilter();
    const outOfStockFilter = {
      $and: [parentOnlyFilter, ProductValidator.buildAdminOutOfStockFilter()],
    };

    const [totalOrders, customers, products, lowStockCount, pendingFulfillments, activeShipments, revenueResult, partialRefundMap] = await Promise.all([
      OrderModel.countDocuments({
        status: { $nin: ["failed", "pending_payment", "pending"] },
        ...unsettledIdExclusion,
      }),
      isLogisticRole ? Promise.resolve(0) : UserModel.countDocuments({ role: "customer" }),
      ProductModel.countDocuments(),
      ProductModel.countDocuments(outOfStockFilter),
      OrderModel.countDocuments({
        status: { $in: ["confirmed", "processing", "packed"] },
        ...unsettledIdExclusion,
      }),
      ShipmentModel.countDocuments({ status: { $in: ["IN_TRANSIT", "OUT_FOR_DELIVERY", "PICKED_UP"] } }),
      isLogisticRole 
        ? Promise.resolve([])
        : OrderModel.aggregate([
            {
              $match: {
                status: { $in: [...REVENUE_ELIGIBLE_ORDER_STATUSES] },
                ...unsettledIdExclusion,
              },
            },
            {
              $group: {
                _id: null,
                totalRevenue: {
                  $sum: {
                    $cond: {
                      if: { $ne: ["$paymentMethod", "cod"] },
                      then: "$pricing.total",
                      else: {
                        $cond: {
                          if: { $eq: ["$status", "delivered"] },
                          then: "$pricing.total",
                          else: { $ifNull: ["$pricing.codPartialPaymentAmount", 0] }
                        }
                      }
                    }
                  }
                }
              }
            }
          ]),
      isLogisticRole
        ? Promise.resolve(new Map<string, number>())
        : this.getPartialRefundTotalsByOrderIds(eligibleOrderIds),
    ]);

    let partialRefundTotal = 0;
    for (const amount of partialRefundMap.values()) {
      partialRefundTotal += amount;
    }

    const grossRevenue = isLogisticRole ? 0 : (revenueResult[0]?.totalRevenue || 0);
    const totalRevenue = isLogisticRole ? 0 : Math.max(0, grossRevenue - partialRefundTotal);

    const result = {
      totalOrders,
      totalRevenue,
      customers,
      products,
      lowStockCount,
      outOfStockCount: lowStockCount,
      pendingFulfillments,
      activeShipments,
    };

    await setCache(cacheKey, result, 45); // 45s TTL for snappy sub-millisecond dashboard loads
    return result;
  }

  private static parseIstDateBoundary(raw: string | undefined, boundary: "start" | "end"): Date | null {
    if (!raw || !raw.trim()) return null;
    const trimmed = raw.trim();
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
    const normalized = isDateOnly
      ? `${trimmed}T${boundary === "start" ? "00:00:00.000" : "23:59:59.999"}+05:30`
      : trimmed;
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  static async getLogisticsDashboardStats(options: {
    page?: number;
    limit?: number;
    status?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
  } = {}) {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(options.limit) || 10));
    const skip = (page - 1) * limit;
    const now = Date.now();
    const twentyFourHoursMs = 24 * 60 * 60 * 1000;
    const startOfToday = this.parseIstDateBoundary(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()),
      "start"
    )!;

    let parsedFrom = this.parseIstDateBoundary(options.fromDate, "start");
    let parsedTo = this.parseIstDateBoundary(options.toDate, "end");
    if (parsedFrom && parsedTo && parsedFrom.getTime() > parsedTo.getTime()) {
      const tmp = parsedFrom;
      parsedFrom = this.parseIstDateBoundary(options.toDate, "start") || tmp;
      parsedTo = this.parseIstDateBoundary(options.fromDate, "end") || parsedTo;
    }

    const createdAtRange: Record<string, Date> | null =
      parsedFrom || parsedTo
        ? {
            ...(parsedFrom ? { $gte: parsedFrom } : {}),
            ...(parsedTo ? { $lte: parsedTo } : {}),
          }
        : null;
    const deliveredDateClause = createdAtRange
      ? {
          $or: [
            { deliveredAt: createdAtRange },
            { deliveredAt: null, updatedAt: createdAtRange },
          ],
        }
      : null;
    const filterStNormalized = options.status ? options.status.toUpperCase() : "ALL";
    const appliedFromKey = parsedFrom ? parsedFrom.toISOString() : "all";
    const appliedToKey = parsedTo ? parsedTo.toISOString() : "all";

    // 1. Fetch the last 24 intake orders to compute live 24-order funnel metrics (lightweight projection)
    // Exclude abandoned checkouts, failed, or pending payment orders from fulfillment intake metrics
    const last24Orders = await OrderModel.find({ status: { $nin: [...UNSETTLED_ORDER_STATUSES] } })
      .sort({ createdAt: -1 })
      .limit(24)
      .select("_id createdAt status paymentMethod")
      .lean()
      .exec();

    const last24OrderIds = last24Orders.map((o) => String(o._id));
    const [last24Shipments, last24PaymentIssueMap] = await Promise.all([
      last24OrderIds.length > 0
        ? ShipmentModel.find({ orderId: { $in: last24OrderIds } })
            .select("orderId provider courierName status shipmentType idempotencyKey createdAt")
            .sort({ createdAt: 1 })
            .lean()
            .exec()
        : Promise.resolve([]),
      this.getUnsettledPaymentIssueMap(last24OrderIds),
    ]);

    const last24ShipmentMap = this.buildPreferredForwardShipmentMap(last24Shipments);

    let last24New = 0;
    let last24Packed = 0;
    let last24InTransit = 0;
    let last24OutForDelivery = 0;
    let last24Delivered = 0;
    let last24Issues = 0;
    let last24SlaBreached = 0;
    let last24Cod = 0;
    let last24Prepaid = 0;
    const carrierBreakdown: Record<string, number> = {};

    for (const order of last24Orders) {
      const shipment = last24ShipmentMap.get(String(order._id));
      const paymentIssue = last24PaymentIssueMap.get(String(order._id));
      const orderCreatedAt = order.createdAt ? new Date(order.createdAt).getTime() : now;
      const isOlderThan24h = (now - orderCreatedAt) > twentyFourHoursMs;

      const fulfillmentStatus = this.resolveLogisticsFulfillmentStatus(order, shipment, paymentIssue);

      const slaBreached = (fulfillmentStatus === "NEW" || fulfillmentStatus === "PACKED") && isOlderThan24h;

      if (fulfillmentStatus === "NEW") last24New++;
      else if (fulfillmentStatus === "PACKED") last24Packed++;
      else if (fulfillmentStatus === "IN_TRANSIT") last24InTransit++;
      else if (fulfillmentStatus === "OUT_FOR_DELIVERY") last24OutForDelivery++;
      else if (fulfillmentStatus === "DELIVERED") last24Delivered++;
      else if (fulfillmentStatus === "ISSUE") last24Issues++;

      if (slaBreached) last24SlaBreached++;

      const isCod = order.paymentMethod?.toLowerCase() === "cod";
      if (isCod) last24Cod++;
      else last24Prepaid++;

      const carrierName = shipment?.provider || shipment?.courierName || (fulfillmentStatus === "NEW" ? "Unassigned" : "Standard Courier");
      carrierBreakdown[carrierName] = (carrierBreakdown[carrierName] || 0) + 1;
    }

    // 2. Build filtered and paginated query for the Orders table
    const andConditions: any[] = [];
    const usesOrderCreatedAtForDateFilter =
      !["PACKED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "ISSUE"].includes(filterStNormalized);

    if (createdAtRange && usesOrderCreatedAtForDateFilter) {
      andConditions.push({ createdAt: createdAtRange });
    }

    // Search filter across Order Number, Customer details, AWB, Items, and Users
    if (options.search && options.search.trim()) {
      const cleanTerm = options.search.trim();
      const strippedOrderNum = cleanTerm.replace(/^#/, "").trim();
      const escapedTerm = cleanTerm.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      const escapedOrderNum = strippedOrderNum.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      const digitsOnly = cleanTerm.replace(/[^0-9]/g, "");

      // Match shipments (AWB, Courier Name)
      const matchingShipments = await ShipmentModel.find({
        $or: [
          { awb: { $regex: escapedTerm, $options: "i" } },
          { courierName: { $regex: escapedTerm, $options: "i" } }
        ]
      }).select("orderId").lean().exec();

      const shipmentOrderIds = matchingShipments.map((s) => s.orderId).filter(Boolean);

      // Match registered users (firstName, lastName, full name, email, phone)
      let userOrderIds: string[] = [];
      try {
        const { UserModel } = await import("../user/user.model");
        const userOrConditions: any[] = [
          { email: { $regex: escapedTerm, $options: "i" } },
          { firstName: { $regex: escapedTerm, $options: "i" } },
          { lastName: { $regex: escapedTerm, $options: "i" } },
          {
            $expr: {
              $regexMatch: {
                input: { $concat: ["$firstName", " ", "$lastName"] },
                regex: escapedTerm,
                options: "i"
              }
            }
          }
        ];
        if (digitsOnly.length >= 4) {
          userOrConditions.push({ phone: { $regex: digitsOnly, $options: "i" } });
        }
        const matchingUsers = await UserModel.find({ $or: userOrConditions }).select("_id").lean().exec();
        userOrderIds = matchingUsers.map((u) => String(u._id));
      } catch {
        // Continue if user model lookup fails
      }

      const searchOr: any[] = [
        { orderNumber: { $regex: escapedOrderNum, $options: "i" } },
        { "shippingAddress.fullName": { $regex: escapedTerm, $options: "i" } },
        { "shippingAddress.phone": { $regex: escapedTerm, $options: "i" } },
        { "shippingAddress.city": { $regex: escapedTerm, $options: "i" } },
        { "shippingAddress.state": { $regex: escapedTerm, $options: "i" } },
        { "shippingAddress.pincode": { $regex: escapedTerm, $options: "i" } },
        { guestEmail: { $regex: escapedTerm, $options: "i" } },
        { "items.name": { $regex: escapedTerm, $options: "i" } },
        { "items.sku": { $regex: escapedTerm, $options: "i" } },
      ];

      // Multi-word full name matching across words
      const words = cleanTerm.split(/\s+/).filter(Boolean);
      if (words.length > 1) {
        const wordRegexes = words.map(w => w.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&"));
        searchOr.push({
          $and: wordRegexes.map(w => ({ "shippingAddress.fullName": { $regex: w, $options: "i" } }))
        });
      }

      if (digitsOnly.length >= 4) {
        searchOr.push({ "shippingAddress.phone": { $regex: digitsOnly, $options: "i" } });
      }

      if (shipmentOrderIds.length > 0) {
        searchOr.push({ _id: { $in: shipmentOrderIds } });
        searchOr.push({ orderNumber: { $in: shipmentOrderIds } });
      }

      if (userOrderIds.length > 0) {
        searchOr.push({ userId: { $in: userOrderIds } });
      }

      andConditions.push({ $or: searchOr });
    }

    let cachedExcludedNonNewIds: any[] | null = null;
    const getExcludedNonNewIds = async () => {
      if (cachedExcludedNonNewIds === null) {
        cachedExcludedNonNewIds = await this.getNonNewConfirmedOrderIds();
      }
      return cachedExcludedNonNewIds;
    };

    const isDateInRange = (value: Date | string | null | undefined, range: Record<string, Date>) => {
      if (!value) return false;
      const ms = new Date(value).getTime();
      if (Number.isNaN(ms)) return false;
      if (range.$gte && ms < range.$gte.getTime()) return false;
      if (range.$lte && ms > range.$lte.getTime()) return false;
      return true;
    };

    const resolveShipmentOrderIdsForRange = async (
      shipments: any[],
      eventStates: string[],
      primaryDateField: "pickupDate" | "firstAttemptDate" | null,
      range: Record<string, Date> | null
    ): Promise<any[]> => {
      if (shipments.length === 0) return [];
      if (!range) {
        return shipments.map((s) => s.orderId).filter(Boolean);
      }

      const matchedOrderIds = new Set<string>();
      const shipmentsNeedingEventLookup: any[] = [];

      for (const sh of shipments) {
        const oid = sh?.orderId ? String(sh.orderId) : "";
        if (!oid) continue;
        const primaryDate = primaryDateField ? sh[primaryDateField] : undefined;
        if (primaryDate) {
          if (isDateInRange(primaryDate, range)) {
            matchedOrderIds.add(oid);
          }
        } else {
          shipmentsNeedingEventLookup.push(sh);
        }
      }

      if (shipmentsNeedingEventLookup.length > 0) {
        const lookupIds = shipmentsNeedingEventLookup.map((s) => String(s._id));
        const eventDocs = await ShippingTrackingEventModel.find({
          shipmentId: { $in: lookupIds },
          internalState: { $in: eventStates },
        })
          .select("shipmentId eventTimestamp")
          .lean()
          .exec();

        const eventsByShipment = new Map<string, Date[]>();
        for (const ev of eventDocs as any[]) {
          const sid = String(ev.shipmentId);
          if (!ev.eventTimestamp) continue;
          const list = eventsByShipment.get(sid) || [];
          list.push(new Date(ev.eventTimestamp));
          eventsByShipment.set(sid, list);
        }

        for (const sh of shipmentsNeedingEventLookup) {
          const sid = String(sh._id);
          const oid = String(sh.orderId);
          const evDates = eventsByShipment.get(sid);
          if (evDates && evDates.length > 0) {
            if (evDates.some((d) => isDateInRange(d, range))) {
              matchedOrderIds.add(oid);
            }
          } else if (isDateInRange(sh.updatedAt, range)) {
            // Last-resort fallback only when neither explicit date nor tracking event exists
            matchedOrderIds.add(oid);
          }
        }
      }

      return Array.from(matchedOrderIds);
    };

    let cachedPackedState: { allOrderIds: any[]; matchedOrderIds: any[] } | null = null;
    const getPackedState = async () => {
      if (cachedPackedState === null) {
        const packedShipments = await ShipmentModel.find({
          status: { $in: ["READY_TO_SHIP", "AWB_ASSIGNED", "SHIPMENT_CREATED"] },
        })
          .select("orderId createdAt updatedAt")
          .lean()
          .exec();
        const allOrderIds = packedShipments.map((s) => s.orderId).filter(Boolean);
        const matchedOrderIds = createdAtRange
          ? packedShipments
              .filter((s) => isDateInRange((s as any).createdAt, createdAtRange))
              .map((s) => s.orderId)
              .filter(Boolean)
          : allOrderIds;
        cachedPackedState = { allOrderIds, matchedOrderIds };
      }
      return cachedPackedState;
    };

    let cachedTransitState: { allOrderIds: any[]; matchedOrderIds: any[] } | null = null;
    const getTransitState = async () => {
      if (cachedTransitState === null) {
        const transitShipments = await ShipmentModel.find({
          status: { $in: ["PICKED_UP", "IN_TRANSIT"] },
        })
          .select("orderId pickupDate updatedAt")
          .lean()
          .exec();
        const allOrderIds = transitShipments.map((s) => s.orderId).filter(Boolean);
        const matchedOrderIds = await resolveShipmentOrderIdsForRange(
          transitShipments,
          ["PICKED_UP", "IN_TRANSIT"],
          "pickupDate",
          createdAtRange
        );
        cachedTransitState = { allOrderIds, matchedOrderIds };
      }
      return cachedTransitState;
    };

    let cachedOfdOrderIds: any[] | null = null;
    const getOfdOrderIds = async () => {
      if (cachedOfdOrderIds === null) {
        const ofdShipments = await ShipmentModel.find({
          status: "OUT_FOR_DELIVERY",
        })
          .select("orderId updatedAt")
          .lean()
          .exec();
        cachedOfdOrderIds = await resolveShipmentOrderIdsForRange(
          ofdShipments,
          ["OUT_FOR_DELIVERY"],
          null,
          createdAtRange
        );
      }
      return cachedOfdOrderIds;
    };

    const ISSUE_STATES = [
      "NDR",
      "RTO_INITIATED",
      "RTO_IN_TRANSIT",
      "RTO_DELIVERED",
      "FAILED",
      "LOST",
      "DAMAGED",
    ];
    let cachedIssueOrderIds: any[] | null = null;
    const getIssueOrderIds = async () => {
      if (cachedIssueOrderIds === null) {
        const issueShipments = await ShipmentModel.find({
          status: { $in: ISSUE_STATES },
        })
          .select("orderId firstAttemptDate updatedAt")
          .lean()
          .exec();
        cachedIssueOrderIds = await resolveShipmentOrderIdsForRange(
          issueShipments,
          ISSUE_STATES,
          "firstAttemptDate",
          createdAtRange
        );
      }
      return cachedIssueOrderIds;
    };

    const buildPackedOrderCondition = async () => {
      const { allOrderIds, matchedOrderIds } = await getPackedState();
      if (createdAtRange) {
        return {
          $or: [
            {
              status: "packed",
              updatedAt: createdAtRange,
              ...(allOrderIds.length > 0 ? { _id: { $nin: allOrderIds } } : {}),
            },
            ...(matchedOrderIds.length > 0 ? [{ _id: { $in: matchedOrderIds } }] : []),
          ],
        };
      }
      return {
        $or: [
          { status: "packed" },
          ...(matchedOrderIds.length > 0 ? [{ _id: { $in: matchedOrderIds } }] : []),
        ],
      };
    };

    const buildTransitOrderCondition = async () => {
      const { allOrderIds, matchedOrderIds } = await getTransitState();
      if (createdAtRange) {
        return {
          $or: [
            {
              status: "shipped",
              updatedAt: createdAtRange,
              ...(allOrderIds.length > 0 ? { _id: { $nin: allOrderIds } } : {}),
            },
            ...(matchedOrderIds.length > 0 ? [{ _id: { $in: matchedOrderIds } }] : []),
          ],
        };
      }
      return {
        $or: [
          { status: "shipped" },
          ...(matchedOrderIds.length > 0 ? [{ _id: { $in: matchedOrderIds } }] : []),
        ],
      };
    };

    // Status filter mapping (combined with search using $and)
    if (options.status && options.status !== "ALL") {
      const filterSt = options.status.toUpperCase();
      if (filterSt === "NEW") {
        const excludedNonNewIds = await getExcludedNonNewIds();
        andConditions.push({
          status: { $in: ["confirmed", "processing"] },
          "edgistify.fulfillmentMode": { $ne: "edgistify" },
        });
        if (excludedNonNewIds.length > 0) {
          andConditions.push({ _id: { $nin: excludedNonNewIds } });
        }
      } else if (filterSt === "EDGISTIFY") {
        andConditions.push({ "edgistify.fulfillmentMode": { $in: ["edgistify", "mixed"] } });
      } else if (filterSt === "PACKED") {
        andConditions.push(await buildPackedOrderCondition());
      } else if (filterSt === "IN_TRANSIT") {
        andConditions.push(await buildTransitOrderCondition());
      } else if (filterSt === "OUT_FOR_DELIVERY") {
        const ofdIds = await getOfdOrderIds();
        andConditions.push({ _id: { $in: ofdIds } });
      } else if (filterSt === "DELIVERED") {
        andConditions.push({ status: "delivered", ...(deliveredDateClause || {}) });
      } else if (filterSt === "SNAPMINT_PORTAL") {
        andConditions.push({ idempotencyKey: { $regex: /^snapmint_import_/ } });
      } else if (filterSt === "ISSUE") {
        const issueIds = await getIssueOrderIds();
        andConditions.push({
          _id: { $in: issueIds },
          status: { $nin: [...UNSETTLED_ORDER_STATUSES] },
        });
      }
    } else {
      // Default ALL view in logistics: exclude unpaid abandoned checkouts & failed orders from the active dispatch queue
      if (!options.search || !options.search.trim()) {
        andConditions.push({ status: { $nin: [...UNSETTLED_ORDER_STATUSES] } });
      }
    }

    const orderQuery = andConditions.length === 1 
      ? andConditions[0] 
      : andConditions.length > 1 
      ? { $and: andConditions } 
      : {};

    // Execute paginated order query with lightweight projection
    const tableSort: Record<string, 1 | -1> =
      filterStNormalized === "DELIVERED" ? { deliveredAt: -1, createdAt: -1 } : { createdAt: -1 };
    const [paginatedOrders, totalMatchingOrders] = await Promise.all([
      OrderModel.find(orderQuery)
        .sort(tableSort)
        .skip(skip)
        .limit(limit)
        .select("orderNumber createdAt deliveredAt status shippingAddress paymentMethod pricing items whatsappVerificationStatus edgistify userId guestEmail")
        .populate("userId", "email")
        .lean()
        .exec(),
      OrderModel.countDocuments(orderQuery)
    ]);

    const pageOrderIds = paginatedOrders.map((o) => String(o._id));
    const [pageShipments, pagePaymentIssueMap] = await Promise.all([
      pageOrderIds.length > 0
        ? ShipmentModel.find({ orderId: { $in: pageOrderIds } })
            .select("orderId awb provider courierName status providerStatus shipmentType idempotencyKey trackingUrl labelUrl pickupScheduledDate createdAt updatedAt")
            .sort({ createdAt: 1 })
            .lean()
            .exec()
        : Promise.resolve([]),
      this.getUnsettledPaymentIssueMap(pageOrderIds),
    ]);

    const pageShipmentMap = this.buildPreferredForwardShipmentMap(pageShipments);

    // Auto-sync up to 5 SHIPMENT_CREATED courier shipments on this page that don't have an AWB yet
    // (throttled per-shipment in Redis for 20s and bounded by 2.5s timeout so the table never stalls).
    const pendingShiprocketSyncs = Array.from(pageShipmentMap.values())
      .filter(
        (sh: any) =>
          sh &&
          sh._id &&
          ["shiprocket", "delhivery", "xpressbees"].includes(String(sh.provider || "").toLowerCase()) &&
          !sh.awb &&
          String(sh.status || "").toUpperCase() === "SHIPMENT_CREATED"
      )
      .slice(0, 5);

    if (pendingShiprocketSyncs.length > 0) {
      try {
        const { ShipmentService } = await import("../shipping/shipment.service");
        const syncTask = Promise.allSettled(
          pendingShiprocketSyncs.map(async (sh: any) => {
            const shId = String(sh._id);
            const throttleKey = `sr_autosync:${shId}`;
            const recentlySynced = await getCache(throttleKey).catch(() => null);
            if (recentlySynced) return;
            await setCache(throttleKey, "1", 20).catch(() => {});

            const synced = await ShipmentService.syncTracking(shId).catch(() => null);
            if (synced && (synced.awb || String(synced.status || "").toUpperCase() === "CANCELLED")) {
              const syncedPlain = typeof synced.toObject === "function" ? synced.toObject() : synced;
              pageShipmentMap.set(String(sh.orderId), {
                ...sh,
                awb: syncedPlain.awb ?? sh.awb,
                courierName: syncedPlain.courierName ?? sh.courierName,
                status: syncedPlain.status ?? sh.status,
                trackingUrl: syncedPlain.trackingUrl ?? sh.trackingUrl,
                labelUrl: syncedPlain.labelUrl ?? sh.labelUrl,
              });
            }
          })
        );
        await Promise.race([
          syncTask,
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      } catch {
        // Non-fatal: manual Sync button remains available as fallback
      }
    }

    const ISSUE_SHIPMENT_STATES = ["NDR", "RTO_INITIATED", "RTO_IN_TRANSIT", "RTO_DELIVERED", "FAILED", "LOST", "DAMAGED"];
    const issueShipmentIds = Array.from(pageShipmentMap.values())
      .filter((s: any) => ISSUE_SHIPMENT_STATES.includes(String(s.status || "").toUpperCase()))
      .map((s: any) => String(s._id));

    const issueEventMap = new Map<string, { message?: string; providerState?: string; location?: string; timestamp?: string }>();
    if (issueShipmentIds.length > 0) {
      const issueEvents = await ShippingTrackingEventModel.find({
        shipmentId: { $in: issueShipmentIds },
      })
        .select("shipmentId internalState providerState location message eventTimestamp")
        .sort({ eventTimestamp: -1 })
        .lean()
        .exec();

      for (const ev of issueEvents as any[]) {
        const sid = String(ev.shipmentId);
        const msg = typeof ev.message === "string" ? ev.message.trim() : "";
        const existing = issueEventMap.get(sid);
        // Prefer the latest event that has a non-empty descriptive message
        if (!existing || (!existing.message && msg)) {
          issueEventMap.set(sid, {
            message: msg || undefined,
            providerState: typeof ev.providerState === "string" && ev.providerState.trim() ? ev.providerState.trim() : undefined,
            location: typeof ev.location === "string" && ev.location.trim() ? ev.location.trim() : undefined,
            timestamp: ev.eventTimestamp ? new Date(ev.eventTimestamp).toISOString() : undefined,
          });
        }
      }
    }

    const formattedOrders = paginatedOrders.map((order: any) => {
      const shipment = pageShipmentMap.get(String(order._id));
      const paymentIssue = pagePaymentIssueMap.get(String(order._id));
      const orderCreatedAt = order.createdAt ? new Date(order.createdAt).getTime() : now;
      const isOlderThan24h = (now - orderCreatedAt) > twentyFourHoursMs;

      const fulfillmentStatus = this.resolveLogisticsFulfillmentStatus(order, shipment, paymentIssue);

      const slaBreached = (fulfillmentStatus === "NEW" || fulfillmentStatus === "PACKED") && isOlderThan24h;
      const isCod = order.paymentMethod?.toLowerCase() === "cod";
      const itemsCount = (order.items || []).reduce((acc: number, item: any) => acc + (item.quantity || 1), 0);

      const ordStatusLower = String(order.status || "").toLowerCase();
      const resolvedPaymentStatus =
        ordStatusLower === "pending_payment"
          ? "pending"
          : ordStatusLower === "failed"
          ? "failed"
          : ordStatusLower === "cancelled"
          ? "cancelled"
          : ordStatusLower === "refunded" || ordStatusLower === "returned"
          ? "refunded"
          : paymentIssue
          ? paymentIssue
          : isCod
          ? "cod"
          : "paid";

      return {
        id: String(order._id),
        orderNumber: order.orderNumber,
        createdAt: order.createdAt,
        deliveredAt: order.deliveredAt || undefined,
        customer: {
          fullName: order.shippingAddress?.fullName || "Valued Rider",
          phone: order.shippingAddress?.phone || "",
          email: (order.userId as any)?.email || order.guestEmail || (order.shippingAddress as any)?.email || "",
          addressLine1: order.shippingAddress?.addressLine1 || (order.shippingAddress as any)?.street || "",
          addressLine2: order.shippingAddress?.addressLine2 || "",
          city: order.shippingAddress?.city || "",
          state: order.shippingAddress?.state || "",
          pincode: order.shippingAddress?.pincode || "",
          country: order.shippingAddress?.country || "India",
        },
        paymentMethod: isCod ? "cod" : "prepaid",
        paymentStatus: resolvedPaymentStatus,
        codAmountToCollect: isCod ? (order.pricing?.codAmountToCollect || order.pricing?.total || 0) : 0,
        totalAmount: order.pricing?.total || 0,
        pricing: order.pricing ? {
          subtotal: order.pricing.subtotal || 0,
          discount: order.pricing.discount || 0,
          couponCode: order.pricing.couponCode || undefined,
          couponDiscount: order.pricing.couponDiscount || 0,
          shipping: order.pricing.shipping || 0,
          tax: order.pricing.tax || 0,
          taxRate: order.pricing.taxRate || 0,
          total: order.pricing.total || 0,
          codAmountToCollect: order.pricing.codAmountToCollect || 0,
        } : {
          subtotal: 0,
          discount: 0,
          couponDiscount: 0,
          shipping: 0,
          tax: 0,
          taxRate: 0,
          total: 0,
          codAmountToCollect: 0,
        },
        orderStatus: order.status,
        whatsappVerificationStatus: (order as any).whatsappVerificationStatus || undefined,
        ...(order.edgistify ? { edgistify: order.edgistify } : {}),
        fulfillmentStatus,
        slaBreached,
        itemsCount,
        items: (order.items || []).map((i: any) => ({
          name: i.name,
          sku: i.sku,
          quantity: i.quantity,
          unitPrice: typeof i.unitPrice === "number" ? i.unitPrice : (typeof i.price === "number" ? i.price : 0),
          taxRate: i.taxRate || 0,
          taxAmount: i.taxAmount || 0,
          image: i.image || "",
          variantId: i.variantId || "",
          productId: i.productId || "",
          slug: i.slug || "",
        })),
        shipment: shipment ? {
          id: String(shipment._id),
          awb: shipment.awb,
          provider: shipment.provider,
          courierName: shipment.courierName,
          status: shipment.status,
          providerStatus: shipment.providerStatus || undefined,
          issueDetail: issueEventMap.get(String(shipment._id)),
          trackingUrl: shipment.trackingUrl,
          labelUrl: shipment.labelUrl,
          pickupScheduledDate: shipment.pickupScheduledDate,
          createdAt: (shipment as any).createdAt ? new Date((shipment as any).createdAt).toISOString() : undefined,
          updatedAt: (shipment as any).updatedAt ? new Date((shipment as any).updatedAt).toISOString() : undefined,
        } : null,
      };
    });

    // 3. Global Warehouse Operational Counts (scoped to fromDate/toDate when provided; cached with 20s TTL)
    const pipelineCacheKey = `admin_logistics_pipeline_totals_v3:${appliedFromKey}:${appliedToKey}`;
    let pipelineCounts = await getCache(pipelineCacheKey);

    if (!pipelineCounts) {
      const [
        excludedNonNewIds,
        packedCondition,
        transitCondition,
        ofdIds,
        issueIds,
      ] = await Promise.all([
        getExcludedNonNewIds(),
        buildPackedOrderCondition(),
        buildTransitOrderCondition(),
        getOfdOrderIds(),
        getIssueOrderIds(),
      ]);
      const orderCreatedDateQuery = createdAtRange ? { createdAt: createdAtRange } : {};
      const [
        pendingPackingTotal,
        packedReadyTotal,
        inTransitTotal,
        outForDeliveryTotal,
        deliveredTotal,
        deliveredTodayTotal,
        exceptionsTotal,
        edgistifyTotal,
        edgistifySyncedTotal,
        edgistifyFailedTotal,
        edgistifyCancelledReturnedTotal,
      ] = await Promise.all([
        OrderModel.countDocuments({
          status: { $in: ["confirmed", "processing"] },
          "edgistify.fulfillmentMode": { $ne: "edgistify" },
          ...(excludedNonNewIds.length > 0 ? { _id: { $nin: excludedNonNewIds } } : {}),
          ...orderCreatedDateQuery,
        }),
        OrderModel.countDocuments(packedCondition),
        OrderModel.countDocuments(transitCondition),
        ofdIds.length > 0
          ? OrderModel.countDocuments({ _id: { $in: ofdIds } })
          : Promise.resolve(0),
        OrderModel.countDocuments({
          status: "delivered",
          ...(deliveredDateClause || {}),
        }),
        OrderModel.countDocuments({
          status: "delivered",
          $or: [
            { deliveredAt: { $gte: startOfToday } },
            { deliveredAt: null, updatedAt: { $gte: startOfToday } },
          ],
        }),
        issueIds.length > 0
          ? OrderModel.countDocuments({
              _id: { $in: issueIds },
              status: { $nin: [...UNSETTLED_ORDER_STATUSES] },
            })
          : Promise.resolve(0),
        OrderModel.countDocuments({
          "edgistify.fulfillmentMode": { $in: ["edgistify", "mixed"] },
          ...orderCreatedDateQuery,
        }),
        OrderModel.countDocuments({
          "edgistify.fulfillmentMode": { $in: ["edgistify", "mixed"] },
          "edgistify.syncStatus": "synced",
          ...orderCreatedDateQuery,
        }),
        OrderModel.countDocuments({
          "edgistify.fulfillmentMode": { $in: ["edgistify", "mixed"] },
          "edgistify.syncStatus": "failed",
          ...orderCreatedDateQuery,
        }),
        OrderModel.countDocuments({
          "edgistify.fulfillmentMode": { $in: ["edgistify", "mixed"] },
          "edgistify.syncStatus": { $in: ["cancelled", "partially_cancelled", "returned", "partially_returned"] },
          ...orderCreatedDateQuery,
        }),
      ]);

      pipelineCounts = {
        pendingPackingTotal,
        packedReadyTotal,
        inTransitTotal,
        outForDeliveryTotal,
        deliveredTotal,
        deliveredTodayTotal,
        exceptionsTotal,
        edgistifyTotal,
        edgistifySyncedTotal,
        edgistifyFailedTotal,
        edgistifyCancelledReturnedTotal,
      };
      await setCache(pipelineCacheKey, pipelineCounts, 20); // 20s TTL
    }

    // Earliest order date so the UI date picker only lists years that actually have orders
    const earliestCacheKey = "admin_logistics_earliest_order_date";
    let earliestOrderDate: string | null = await getCache(earliestCacheKey);
    if (earliestOrderDate === null || earliestOrderDate === undefined) {
      const earliestOrder =
        typeof (OrderModel as any).findOne === "function"
          ? await OrderModel.findOne()
              .sort({ createdAt: 1 })
              .select("createdAt")
              .lean()
              .exec()
          : null;
      earliestOrderDate = earliestOrder?.createdAt
        ? new Date(earliestOrder.createdAt).toISOString()
        : "";
      await setCache(earliestCacheKey, earliestOrderDate, 300); // 5m TTL
    }

    return {
      earliestOrderDate: earliestOrderDate || null,
      appliedDateRange: {
        fromDate: options.fromDate || null,
        toDate: options.toDate || null,
      },
      last24Summary: {
        totalOrders: last24Orders.length,
        newOrders: last24New,
        packedOrders: last24Packed,
        inTransit: last24InTransit,
        outForDelivery: last24OutForDelivery,
        delivered: last24Delivered,
        issues: last24Issues,
        slaBreached: last24SlaBreached,
        paymentSplit: {
          cod: last24Cod,
          prepaid: last24Prepaid
        },
        carrierBreakdown
      },
      overallPipeline: pipelineCounts,
      pagination: {
        totalCount: totalMatchingOrders,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(totalMatchingOrders / limit))
      },
      orders: formattedOrders
    };
  }

  static async getRecentOrders() {
    return await OrderModel.find()
      .sort({ createdAt: -1 })
      .limit(10)
      .select("orderNumber createdAt status shippingAddress paymentMethod pricing items")
      .lean()
      .exec();
  }

  static async getRevenueChart() {
    const cacheKey = "admin_revenue_chart_30d";
    const cachedChart = await getCache(cacheKey);
    if (cachedChart) {
      return cachedChart;
    }

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const {
      unsettledOrderIds: unsettledPaymentOrderIds,
      eligibleOrderDates,
      eligibleOrderIds,
    } = await this.getUnsettledPaymentOrderIds({
      createdAt: { $gte: thirtyDaysAgo },
    });

    const [data, partialRefundMap] = await Promise.all([
      OrderModel.aggregate([
        {
          $match: {
            createdAt: { $gte: thirtyDaysAgo },
            status: { $in: [...REVENUE_ELIGIBLE_ORDER_STATUSES] },
            ...(unsettledPaymentOrderIds.length > 0
              ? { _id: { $nin: unsettledPaymentOrderIds } }
              : {}),
          }
        },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            revenue: {
              $sum: {
                $cond: {
                  if: { $ne: ["$paymentMethod", "cod"] },
                  then: "$pricing.total",
                  else: {
                    $cond: {
                      if: { $eq: ["$status", "delivered"] },
                      then: "$pricing.total",
                      else: { $ifNull: ["$pricing.codPartialPaymentAmount", 0] }
                    }
                  }
                }
              }
            }
          }
        },
        {
          $sort: { _id: 1 }
        }
      ]),
      this.getPartialRefundTotalsByOrderIds(eligibleOrderIds),
    ]);

    const partialRefundByDate = new Map<string, number>();
    for (const [oid, refundedAmount] of partialRefundMap.entries()) {
      const dateStr = eligibleOrderDates.get(oid);
      if (dateStr) {
        partialRefundByDate.set(dateStr, (partialRefundByDate.get(dateStr) || 0) + refundedAmount);
      }
    }

    const result = data.map(item => ({
      date: item._id,
      revenue: Math.max(0, item.revenue - (partialRefundByDate.get(item._id) || 0))
    }));

    await setCache(cacheKey, result, 300); // 5 min TTL
    return result;
  }

  static async getTestProduct() {
    const product = await ProductModel.findOne({ sku: "TEST-SANDBOX-001" }).lean().exec();
    return { exists: !!product, product };
  }

  static async createTestProduct() {
    const testData = {
      name: "Store4Riders Sandbox Test Item (₹1)",
      slug: "store4riders-test-product",
      sku: "TEST-SANDBOX-001",
      basePrice: 1,
      specialPrice: 1,
      stockStatus: 1,
      productType: "simple",
      description: "<p>This is a temporary sandbox product created for testing payment gateways (PayU, CCAvenue, Snapmint) and order checkout flows. You can safely purchase this for ₹1 in test mode and delete it from the Admin panel anytime.</p>",
      shortDescription: "Temporary sandbox test product for payment and checkout verification.",
      images: [
        {
          id: "test-img-1",
          url: "https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=600&q=80",
          altText: "Store4Riders Test Product"
        }
      ],
      variants: [
        {
          id: "var-test-1",
          sku: "TEST-SANDBOX-001-STD",
          price: 1,
          stock: 999,
          attributes: new Map([["size", "Standard"], ["color", "Red"]])
        }
      ],
      status: "published",
      isFeatured: false,
      salesCount: 0
    };

    const product = await ProductModel.findOneAndUpdate(
      { sku: "TEST-SANDBOX-001" },
      { $set: testData },
      { new: true, upsert: true }
    ).lean().exec();

    if (product) {
      await indexProduct(product);
    }

    return product;
  }

  static async deleteTestProduct() {
    const product = await ProductModel.findOne({ sku: "TEST-SANDBOX-001" }).lean().exec();
    if (product) {
      await removeProductFromIndex((product as any)._id.toString());
    }

    await ProductModel.deleteMany({
      $or: [{ sku: "TEST-SANDBOX-001" }, { slug: "store4riders-test-product" }]
    }).exec();
    return { success: true };
  }

  /**
   * Real-time diagnostics for Database, Redis, Meilisearch, API runtime,
   * Payment Gateways (config + 24h transaction health), and Shipping Providers.
   */
  static async getSystemHealth() {
    const { ENV } = await import("../../core/config/env");
    const { redisClient, isRedisConnected } = await import("../../core/cache/redis");
    const { PaymentModel } = await import("../payment/payment.model");
    const { SettingService } = await import("../settings/setting.service");
    const { AuditLogModel } = await import("../audit-log/audit-log.model");

    // 1. MongoDB Ping
    let dbStatus: "healthy" | "degraded" | "down" = "down";
    let dbLatencyMs: number | null = null;
    try {
      const start = Date.now();
      if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
        await mongoose.connection.db.admin().ping();
        dbLatencyMs = Date.now() - start;
        dbStatus = dbLatencyMs > 1500 ? "degraded" : "healthy";
      }
    } catch {
      dbStatus = "down";
    }

    // 2. Redis Ping
    const redisConfigured = Boolean(process.env.REDIS_URL);
    let redisStatus: "healthy" | "fallback_memory" | "down" = redisConfigured ? "down" : "fallback_memory";
    let redisLatencyMs: number | null = null;
    if (redisClient && isRedisConnected) {
      try {
        const start = Date.now();
        await redisClient.ping();
        redisLatencyMs = Date.now() - start;
        redisStatus = "healthy";
      } catch {
        redisStatus = "fallback_memory";
      }
    } else if (redisConfigured) {
      redisStatus = "fallback_memory";
    }

    // 3. Meilisearch Ping
    const meiliHost = (process.env.MEILISEARCH_HOST || "").trim();
    let meiliStatus: "healthy" | "degraded" | "down" | "not_configured" = meiliHost ? "down" : "not_configured";
    let meiliLatencyMs: number | null = null;
    if (meiliHost) {
      try {
        const start = Date.now();
        const res = await fetch(`${meiliHost.replace(/\/+$/, "")}/health`, {
          signal: AbortSignal.timeout(1500),
        });
        meiliLatencyMs = Date.now() - start;
        meiliStatus = res.ok ? "healthy" : "degraded";
      } catch {
        meiliStatus = "down";
      }
    }

    // 4. Payment Gateways (Configuration + 24h Transaction Health)
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [settings, paymentAgg, recentSystemErrors24h] = await Promise.all([
      SettingService.getSettings().catch(() => null),
      PaymentModel.aggregate([
        { $match: { createdAt: { $gte: since24h } } },
        {
          $group: {
            _id: { gateway: "$gateway", status: "$status" },
            count: { $sum: 1 },
            lastEventAt: { $max: "$createdAt" },
          },
        },
      ]).catch(() => []),
      AuditLogModel.countDocuments({
        createdAt: { $gte: since24h },
        category: "SYSTEM",
        status: "failure",
      }).catch(() => 0),
    ]);

    const enabledSet = new Set<string>(
      Array.isArray(settings?.enabledGateways) ? settings.enabledGateways : []
    );

    const gatewayDefinitions: Array<{
      gateway: "payu" | "ccavenue" | "snapmint" | "upi";
      label: string;
      configured: boolean;
      mode: string | null;
    }> = [
      {
        gateway: "payu",
        label: "PayU",
        configured: Boolean(ENV.PAYU_MERCHANT_KEY && ENV.PAYU_SALT),
        mode: ENV.PAYU_MODE || (ENV.NODE_ENV === "production" ? "live" : "test"),
      },
      {
        gateway: "ccavenue",
        label: "CCAvenue",
        configured: Boolean(ENV.CCAVENUE_MERCHANT_ID && ENV.CCAVENUE_ACCESS_CODE && ENV.CCAVENUE_WORKING_KEY),
        mode: ENV.CCAVENUE_MODE || (ENV.NODE_ENV === "production" ? "live" : "test"),
      },
      {
        gateway: "snapmint",
        label: "Snapmint EMI",
        configured: Boolean((ENV.SNAPMINT_MID || ENV.SNAPMINT_MERCHANT_ID) && ENV.SNAPMINT_SECRET),
        mode: ENV.SNAPMINT_MODE || (ENV.NODE_ENV === "production" ? "live" : "test"),
      },
      {
        gateway: "upi",
        label: "Direct UPI / GPay",
        configured: Boolean(settings?.upiMerchantVpa || ENV.GOOGLE_PAY_MERCHANT_VPA),
        mode: settings?.googlePayEnvironment || ENV.GOOGLE_PAY_ENVIRONMENT || null,
      },
    ];

    const paymentGateways = gatewayDefinitions.map((def) => {
      const enabled = enabledSet.has(def.gateway);
      let captured = 0;
      let failed = 0;
      let pending = 0;
      let total = 0;
      let lastEventAt: string | null = null;

      for (const row of paymentAgg as any[]) {
        if (row?._id?.gateway !== def.gateway) continue;
        const count = Number(row.count || 0);
        total += count;
        const st = row?._id?.status;
        if (st === "captured") captured += count;
        else if (st === "failed") failed += count;
        else pending += count;

        if (row.lastEventAt) {
          const iso = new Date(row.lastEventAt).toISOString();
          if (!lastEventAt || iso > lastEventAt) lastEventAt = iso;
        }
      }

      let health: "operational" | "degraded" | "misconfigured" | "disabled" = "disabled";
      if (!enabled) {
        health = "disabled";
      } else if (!def.configured) {
        health = "misconfigured";
      } else if (failed >= 3 && captured === 0) {
        health = "degraded";
      } else {
        health = "operational";
      }

      return {
        gateway: def.gateway,
        label: def.label,
        enabled,
        configured: def.configured,
        mode: def.mode,
        health,
        last24h: { total, captured, failed, pending },
        lastEventAt,
      };
    });

    const shippingProviders = [
      {
        provider: "shiprocket" as const,
        label: "Shiprocket",
        configured: Boolean(ENV.SHIPROCKET_EMAIL && ENV.SHIPROCKET_PASSWORD),
      },
      {
        provider: "delhivery" as const,
        label: "Delhivery",
        configured: Boolean(ENV.DELHIVERY_API_KEY),
      },
      {
        provider: "xpressbees" as const,
        label: "Xpressbees",
        configured: Boolean(ENV.XPRESSBEES_API_KEY),
      },
    ];

    const hasMisconfiguredGateway = paymentGateways.some(
      (g) => g.health === "misconfigured" || g.health === "degraded"
    );

    // 5. Runtime Traffic, Host Disk, Event Loop, & BullMQ Queues (all non-blocking, zero DB writes)
    const { runtimeMetrics } = await import("../../core/utils/runtimeMetrics");
    const runtimeSnap = await runtimeMetrics.getClusterMergedSnapshot();
    const mem = process.memoryUsage();

    let diskTotalGb: number | null = null;
    let diskUsedGb: number | null = null;
    let diskFreeGb: number | null = null;
    let diskUsedPct: number | null = null;
    try {
      const fs = await import("node:fs");
      if (typeof fs.statfsSync === "function") {
        const stat = fs.statfsSync(process.cwd());
        const totalBytes = Number(stat.blocks) * Number(stat.bsize);
        const freeBytes = Number(stat.bavail) * Number(stat.bsize);
        if (totalBytes > 0) {
          const usedBytes = Math.max(0, totalBytes - freeBytes);
          diskTotalGb = Math.round((totalBytes / 1024 ** 3) * 10) / 10;
          diskFreeGb = Math.round((freeBytes / 1024 ** 3) * 10) / 10;
          diskUsedGb = Math.round((usedBytes / 1024 ** 3) * 10) / 10;
          diskUsedPct = Math.round((usedBytes / totalBytes) * 100);
        }
      }
    } catch {
      // Ignore if statfsSync is unsupported
    }

    const readQueueCounts = async (getQueue: () => Promise<any>) => {
      if (!isRedisConnected) {
        return { waiting: 0, active: 0, failed: 0, status: "unavailable" as const };
      }
      try {
        const q = await getQueue();
        const counts: any = await Promise.race([
          q.getJobCounts("waiting", "active", "failed"),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1200)),
        ]);
        const failed = Number(counts?.failed || 0);
        return {
          waiting: Number(counts?.waiting || 0),
          active: Number(counts?.active || 0),
          failed,
          status: (failed > 5 ? "degraded" : "operational") as "operational" | "degraded",
        };
      } catch {
        return { waiting: 0, active: 0, failed: 0, status: "unavailable" as const };
      }
    };

    const [emailQueueStats, snapmintQueueStats] = await Promise.all([
      readQueueCounts(async () => (await import("../../core/queue/email.queue")).emailQueue),
      readQueueCounts(async () => (await import("../../core/queue/snapmint-webhook.queue")).getSnapmintWebhookQueue()),
    ]);

    const highDiskPressure = diskUsedPct !== null && diskUsedPct >= 90;
    const highErrorRate = runtimeSnap.requestsLast15m >= 10 && runtimeSnap.error5xxRatePct >= 5;

    const overallStatus: "healthy" | "degraded" | "critical" =
      dbStatus === "down"
        ? "critical"
        : dbStatus === "degraded" ||
            meiliStatus === "down" ||
            hasMisconfiguredGateway ||
            recentSystemErrors24h > 0 ||
            highDiskPressure ||
            highErrorRate
          ? "degraded"
          : "healthy";

    return {
      checkedAt: new Date().toISOString(),
      overallStatus,
      api: {
        status: "healthy" as const,
        uptimeSeconds: Math.round(process.uptime()),
        memoryUsedMb: Math.round(mem.rss / 1024 / 1024),
        nodeVersion: process.version,
        environment: ENV.NODE_ENV,
      },
      database: {
        status: dbStatus,
        readyState: mongoose.connection.readyState,
        latencyMs: dbLatencyMs,
      },
      redis: {
        status: redisStatus,
        configured: redisConfigured,
        latencyMs: redisLatencyMs,
      },
      meilisearch: {
        status: meiliStatus,
        latencyMs: meiliLatencyMs,
      },
      paymentGateways,
      shippingProviders,
      recentSystemErrors24h,
      host: {
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
        eventLoopLagMs: runtimeSnap.eventLoopLagMs,
        diskTotalGb,
        diskUsedGb,
        diskFreeGb,
        diskUsedPct,
      },
      traffic: {
        inFlightRequests: runtimeSnap.inFlightRequests,
        requestsLast15m: runtimeSnap.requestsLast15m,
        rpm15m: runtimeSnap.rpm15m,
        error4xxLast15m: runtimeSnap.error4xxLast15m,
        error5xxLast15m: runtimeSnap.error5xxLast15m,
        rateLimited429Last15m: runtimeSnap.rateLimited429Last15m,
        error5xxRatePct: runtimeSnap.error5xxRatePct,
        p50Ms: runtimeSnap.p50Ms,
        p95Ms: runtimeSnap.p95Ms,
        slowRequestsLast1h: runtimeSnap.slowRequestsLast1h,
        slowestRoutes: runtimeSnap.slowestRoutes,
        topHitRoutes: runtimeSnap.topHitRoutes,
      },
      queues: {
        email: emailQueueStats,
        snapmintWebhook: snapmintQueueStats,
        crons: runtimeSnap.crons,
      },
      dbQueries: {
        slowQueriesLast1h: runtimeSnap.slowDbQueriesLast1h,
        slowestQueries: runtimeSnap.slowestDbQueries,
        activeTables: runtimeSnap.activeDbTables,
      },
    };
  }

  /**
   * Live end-to-end user flow health (Shopping/Payment funnel + Login/Register flow).
   * Combines zero-overhead RAM route metrics with lightweight 24h indexed DB aggregates.
   */
  static async getLiveFlows() {
    const { runtimeMetrics } = await import("../../core/utils/runtimeMetrics");
    const { OrderModel } = await import("../order/order.model");
    const { PaymentModel } = await import("../payment/payment.model");
    const { AuditLogModel } = await import("../audit-log/audit-log.model");

    const snap = runtimeMetrics.getSnapshot();
    const flows = snap.flows || {};
    const guestSync = snap.guestSync;
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [orderAgg, guestOrderAgg, paymentAgg, auditAgg, recentIssues] = await Promise.all([
      OrderModel.aggregate([
        { $match: { createdAt: { $gte: since24h } } },
        {
          $group: {
            _id: {
              status: "$status",
              isExpired: {
                $cond: [
                  { $regexMatch: { input: { $ifNull: ["$failureReason", ""] }, regex: "expired \\(30m\\)", options: "i" } },
                  true,
                  false,
                ],
              },
            },
            count: { $sum: 1 },
            lastAt: { $max: "$createdAt" },
          },
        },
      ]).catch(() => []),
      OrderModel.aggregate([
        {
          $match: {
            createdAt: { $gte: since24h },
            guestEmail: { $exists: true, $nin: ["", null] },
          },
        },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]).catch(() => []),
      PaymentModel.aggregate([
        { $match: { createdAt: { $gte: since24h } } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            lastAt: { $max: "$createdAt" },
          },
        },
      ]).catch(() => []),
      AuditLogModel.aggregate([
        {
          $match: {
            createdAt: { $gte: since24h },
            $or: [{ category: "PAYMENT" }, { category: "AUTH" }],
          },
        },
        {
          $group: {
            _id: { action: "$action", status: "$status" },
            count: { $sum: 1 },
            lastAt: { $max: "$createdAt" },
          },
        },
      ]).catch(() => []),
      AuditLogModel.find({
        createdAt: { $gte: since24h },
        status: "failure",
        category: { $in: ["PAYMENT", "AUTH", "SYSTEM"] },
      })
        .sort({ createdAt: -1 })
        .limit(8)
        .select("action message severity createdAt")
        .lean()
        .exec()
        .catch(() => []),
    ]);

    const getFlow = (key: string) => flows[key];
    const getAuditCount = (action: string, status?: "success" | "failure") => {
      let sum = 0;
      for (const row of auditAgg as any[]) {
        if (row?._id?.action === action && (!status || row?._id?.status === status)) {
          sum += Number(row.count || 0);
        }
      }
      return sum;
    };

    let ordersConfirmed24h = 0;
    let ordersPending24h = 0;
    let ordersExpired24h = 0;
    let ordersDeclined24h = 0;
    for (const row of orderAgg as any[]) {
      const c = Number(row.count || 0);
      const st = row?._id?.status;
      if (st === "confirmed" || st === "processing" || st === "packed" || st === "shipped" || st === "delivered") {
        ordersConfirmed24h += c;
      } else if (st === "pending_payment") {
        ordersPending24h += c;
      } else if (st === "failed") {
        if (row?._id?.isExpired) ordersExpired24h += c;
        else ordersDeclined24h += c;
      }
    }

    let guestConfirmed24h = 0;
    let guestPending24h = 0;
    let guestFailed24h = 0;
    for (const row of guestOrderAgg as any[]) {
      const c = Number(row.count || 0);
      const st = row?._id;
      if (st === "confirmed" || st === "processing" || st === "packed" || st === "shipped" || st === "delivered") {
        guestConfirmed24h += c;
      } else if (st === "pending_payment") {
        guestPending24h += c;
      } else if (st === "failed") {
        guestFailed24h += c;
      }
    }
    const guestTotal24h = guestConfirmed24h + guestPending24h + guestFailed24h;

    let paymentsCreated24h = 0;
    let paymentsCaptured24h = 0;
    let paymentsFailed24h = 0;
    for (const row of paymentAgg as any[]) {
      const c = Number(row.count || 0);
      if (row._id === "captured") paymentsCaptured24h += c;
      else if (row._id === "failed") paymentsFailed24h += c;
      else paymentsCreated24h += c;
    }

    const sessionInitFailed24h = getAuditCount("PAYMENT_SESSION_INIT_FAILED", "failure");
    const checkoutClientErrors24h = getAuditCount("CHECKOUT_CLIENT_ERROR", "failure");
    const webhookErrors24h = getAuditCount("PAYMENT_WEBHOOK_ERROR", "failure");
    const adminLoginSuccess24h = getAuditCount("ADMIN_LOGIN_SUCCESS", "success");
    const loginFailAudit24h = getAuditCount("LOGIN_FAILED", "failure");
    const registerSuccessAudit24h = getAuditCount("USER_REGISTER", "success");
    const registerFailAudit24h = getAuditCount("REGISTER_FAILED", "failure");
    const otpRateLimited24h = getAuditCount("REGISTER_OTP_RATE_LIMITED", "failure");
    const passwordResetAudit24h =
      getAuditCount("PASSWORD_RESET", "success") + getAuditCount("ADMIN_PASSWORD_RESET", "success");

    const buildApiStep = (
      id: string,
      label: string,
      endpoint: string,
      flowKey: string,
      extra?: {
        dbSuccess?: number;
        dbClientErr?: number;
        dbServerErr?: number;
        customSummary?: string;
        customIssue?: string;
        forceHealthy?: boolean;
      }
    ) => {
      const f = getFlow(flowKey);
      const successCount = (f?.successCount || 0) + (extra?.dbSuccess || 0);
      const clientErrorCount = (f?.clientErrorCount || 0) + (extra?.dbClientErr || 0);
      const serverErrorCount = (f?.serverErrorCount || 0) + (extra?.dbServerErr || 0);
      const avgDurationMs = f && f.totalCount > 0 ? Math.round(f.totalDurationMs / f.totalCount) : null;

      let status: "healthy" | "warning" | "broken" | "idle" = "idle";
      if (serverErrorCount > 0) {
        status = "broken";
      } else if (extra?.customIssue || (clientErrorCount > 0 && successCount === 0 && clientErrorCount > 2)) {
        status = "warning";
      } else if (successCount > 0 || clientErrorCount > 0 || extra?.forceHealthy) {
        status = "healthy";
      }

      return {
        id,
        label,
        endpoint,
        status,
        successCount,
        clientErrorCount,
        serverErrorCount,
        avgDurationMs,
        lastSuccessAt: f?.lastSuccessAt || null,
        lastFailureAt: f?.lastFailureAt || null,
        summary:
          extra?.customSummary ||
          (successCount === 0 && clientErrorCount === 0 && serverErrorCount === 0
            ? "Waiting for customer activity"
            : `${successCount} succeeded · ${clientErrorCount} user errors · ${serverErrorCount} server errors`),
        ...(extra?.customIssue ? { issueDetail: extra.customIssue } : {}),
      };
    };

    const totalOrders24h = ordersConfirmed24h + ordersPending24h + ordersExpired24h + ordersDeclined24h;
    const totalPaymentAttempts24h = paymentsCreated24h + paymentsCaptured24h + paymentsFailed24h;

    const commerceSteps = [
      buildApiStep("cart_add", "1. Add to Cart", "POST /api/v1/cart/items", "cart_add"),
      buildApiStep("order_create", "2. Checkout & Place Order", "POST /api/v1/orders", "order_create", {
        dbSuccess: totalOrders24h,
        dbClientErr: checkoutClientErrors24h,
        customSummary: `${totalOrders24h} orders (24h) · ${checkoutClientErrors24h} browser errors`,
        customIssue:
          checkoutClientErrors24h > 0
            ? `${checkoutClientErrors24h} customer browser checkout error(s) in last 24h (check Audit Logs)`
            : undefined,
      }),
      buildApiStep("gateway_init", "3. Gateway Session Init", "PayU / CCAvenue / Snapmint", "order_create", {
        dbSuccess: totalPaymentAttempts24h,
        dbServerErr: sessionInitFailed24h,
        customSummary: `${totalPaymentAttempts24h} payment sessions (24h) · ${sessionInitFailed24h} init failures`,
        customIssue:
          sessionInitFailed24h > 0
            ? `${sessionInitFailed24h} payment gateway session init failure(s) in last 24h`
            : undefined,
      }),
      buildApiStep("payment_capture", "4. Webhook & Capture", "POST /api/v1/orders/webhook/*", "payment_webhook", {
        dbSuccess: paymentsCaptured24h,
        dbClientErr: ordersDeclined24h + ordersExpired24h,
        dbServerErr: webhookErrors24h,
        customSummary: `${paymentsCaptured24h} captured · ${ordersDeclined24h} gateway failed · ${ordersExpired24h} expired (30m)`,
        customIssue:
          webhookErrors24h > 0
            ? `${webhookErrors24h} webhook processing/signature error(s) in last 24h`
            : undefined,
      }),
    ];

    const guestSteps = [
      buildApiStep("guest_checkout", "1. Guest Checkout (No Login)", "Guest Orders (24h)", "order_create", {
        dbSuccess: guestConfirmed24h,
        dbClientErr: guestFailed24h,
        customSummary:
          guestTotal24h === 0
            ? "No guest orders in last 24h"
            : `${guestTotal24h} guest orders: ${guestConfirmed24h} confirmed · ${guestPending24h} pending · ${guestFailed24h} failed`,
      }),
      {
        id: "guest_sync",
        label: "2. Guest Orders Linked on Register/Login",
        endpoint: "Auto-sync by verified email",
        status: (guestSync.failedRuns > 0
          ? "broken"
          : guestSync.successRuns > 0
          ? "healthy"
          : "idle") as "healthy" | "warning" | "broken" | "idle",
        successCount: guestSync.successRuns,
        clientErrorCount: 0,
        serverErrorCount: guestSync.failedRuns,
        avgDurationMs: null,
        lastSuccessAt: guestSync.lastRunAt,
        lastFailureAt: guestSync.failedRuns > 0 ? guestSync.lastRunAt : null,
        summary:
          guestSync.successRuns === 0 && guestSync.failedRuns === 0
            ? "Waiting for next register/login sync"
            : `${guestSync.successRuns} sync runs · ${guestSync.ordersLinkedCount} guest order(s) linked · ${guestSync.failedRuns} failed`,
        ...(guestSync.lastError ? { issueDetail: guestSync.lastError } : {}),
      },
    ];

    const loginOkTotal = (getFlow("auth_login")?.successCount || 0) + adminLoginSuccess24h;
    const loginFailTotal = Math.max(getFlow("auth_login")?.clientErrorCount || 0, loginFailAudit24h);
    const registerOkTotal = Math.max(getFlow("auth_register")?.successCount || 0, registerSuccessAudit24h);
    const registerFailTotal = Math.max(getFlow("auth_register")?.clientErrorCount || 0, registerFailAudit24h);
    const resetOkTotal = Math.max(getFlow("auth_password_reset")?.successCount || 0, passwordResetAudit24h);

    const authSteps = [
      buildApiStep("auth_login", "1. Customer & Admin Login", "POST /api/v1/auth/login", "auth_login", {
        dbSuccess: adminLoginSuccess24h,
        customSummary: `${loginOkTotal} successful logins · ${loginFailTotal} wrong password / blocked (24h)`,
      }),
      buildApiStep("auth_otp", "2. Registration Email OTP", "POST /api/v1/auth/send-register-otp", "auth_register_otp", {
        dbClientErr: otpRateLimited24h,
        customSummary: `${getFlow("auth_register_otp")?.successCount || 0} OTPs sent · ${otpRateLimited24h} cooldown/rate-limited`,
      }),
      buildApiStep("auth_register", "3. New Account Registration", "POST /api/v1/auth/register", "auth_register", {
        dbSuccess: registerSuccessAudit24h,
        dbClientErr: registerFailAudit24h,
        customSummary: `${registerOkTotal} accounts created (24h) · ${registerFailTotal} failed`,
      }),
      buildApiStep("auth_reset", "4. Forgot & Reset Password", "POST /api/v1/auth/forgot-password", "auth_password_reset", {
        dbSuccess: passwordResetAudit24h,
        customSummary: `${resetOkTotal} password resets completed (24h)`,
      }),
    ];

    const computeOverall = (steps: Array<{ status: "healthy" | "warning" | "broken" | "idle" }>) => {
      if (steps.some((s) => s.status === "broken")) return "broken" as const;
      if (steps.some((s) => s.status === "warning")) return "warning" as const;
      if (steps.some((s) => s.status === "healthy")) return "healthy" as const;
      return "idle" as const;
    };

    const commerceStatus = computeOverall(commerceSteps);
    const guestStatus = computeOverall(guestSteps);
    const authStatus = computeOverall(authSteps);

    const allSteps = [...commerceSteps, ...guestSteps, ...authSteps];
    const brokenCount = allSteps.filter((s) => s.status === "broken").length;
    const warningCount = allSteps.filter((s) => s.status === "warning").length;

    const overallVerdict =
      brokenCount > 0
        ? `${brokenCount} flow step(s) reported server/gateway failures — inspect the red step(s) below.`
        : warningCount > 0
        ? `${warningCount} flow step(s) have customer/browser warnings — core server flows are working.`
        : "All tracked customer flows (Cart → Checkout → Payment, Guest Sync, Login & Register) are working properly.";

    return {
      checkedAt: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      overallVerdict,
      pipelines: [
        {
          id: "commerce" as const,
          title: "Shopping, Checkout & Payment Flow",
          subtitle: "Live 24h database outcomes + real-time API step telemetry",
          overallStatus: commerceStatus,
          steps: commerceSteps,
        },
        {
          id: "guest" as const,
          title: "Guest Checkout & Order Sync Flow",
          subtitle: "Guest orders placed without login + auto-linking when customer registers or logs in",
          overallStatus: guestStatus,
          steps: guestSteps,
        },
        {
          id: "auth" as const,
          title: "Login, Register & Password Reset Flow",
          subtitle: "Customer login, email OTP, account creation, and forgot/reset password health",
          overallStatus: authStatus,
          steps: authSteps,
        },
      ],
      recentIssues: (recentIssues as any[]).map((r) => ({
        action: String(r.action || ""),
        message: String(r.message || ""),
        severity: String(r.severity || "warning"),
        createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
      })),
    };
  }
}
