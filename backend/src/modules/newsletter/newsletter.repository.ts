import crypto from "crypto";
import mongoose from "mongoose";
import {
  SubscriberModel,
  NewsletterGroupModel,
  NewsletterTemplateModel,
  NewsletterCampaignModel,
  NewsletterCampaignRecipientModel,
} from "./subscriber.model";
import { OrderModel } from "../order/order.model";
import { ProductModel } from "../product/product.model";
import { CategoryModel } from "../category/category.model";
import { UserModel } from "../user/user.model";
import { CATEGORY_ALIAS_MAP } from "../product/product.category-constants";
import type {
  INewsletterSegmentRules,
  NewsletterAudienceType,
  NewsletterGroupType,
} from "@store4riders/shared-types";
import type { NewsletterTemplateInput } from "@store4riders/shared-validation";

const DEFAULT_PAID_ORDER_STATUSES = [
  "confirmed",
  "packed",
  "processing",
  "shipped",
  "delivered",
];

const CHUNK_SIZE = 1000;

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function getUnsubscribeSigningSecret(): string | null {
  const secret = (
    process.env.NEWSLETTER_UNSUBSCRIBE_SECRET ||
    process.env.CSRF_SECRET ||
    process.env.JWT_ACCESS_SECRET ||
    ""
  ).trim();
  return secret || null;
}

/**
 * Generates a deterministic HMAC-SHA256 unsubscribe token for non-subscribed
 * order buyers so they receive a working 1-click unsubscribe link & RFC 8058
 * header without creating fake Subscriber documents upfront.
 */
export function createSignedUnsubscribeToken(email: string): string | undefined {
  const secret = getUnsubscribeSigningSecret();
  if (!secret) return undefined;
  const normalized = email.toLowerCase().trim();
  if (!normalized) return undefined;
  const mac = crypto
    .createHmac("sha256", secret)
    .update(`newsletter_unsub:${normalized}`)
    .digest("hex");
  return `s1.${mac}`;
}

export function verifySignedUnsubscribeToken(email: string, token: string): boolean {
  if (!token || !token.startsWith("s1.")) return false;
  const expected = createSignedUnsubscribeToken(email);
  if (!expected) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface RecipientCandidate {
  email: string;
  subscriberId?: string;
  unsubscribeToken?: string;
}

export class NewsletterRepository {
  static async findByEmail(email: string): Promise<any | null> {
    return SubscriberModel.findOne({ email: email.toLowerCase().trim() }).lean().exec();
  }

  static async upsertSubscriber(
    email: string,
    source: string = "footer",
    name?: string
  ): Promise<{ subscriber: any; isNew: boolean }> {
    const normalizedEmail = email.toLowerCase().trim();
    const existing = await SubscriberModel.findOne({ email: normalizedEmail });

    if (existing) {
      const wasActive = existing.isActive;
      existing.isActive = true;
      existing.unsubscribedAt = undefined;
      existing.suppressedAt = undefined;
      existing.suppressionReason = undefined;
      if (!existing.unsubscribeToken) {
        existing.unsubscribeToken = crypto.randomBytes(24).toString("hex");
      }
      if (source) existing.source = source;
      if (name) existing.name = name;
      await existing.save();
      return { subscriber: existing.toObject(), isNew: !wasActive };
    }

    const created = await SubscriberModel.create({
      email: normalizedEmail,
      source: source || "footer",
      name,
      isActive: true,
      groupIds: [],
      unsubscribeToken: crypto.randomBytes(24).toString("hex"),
      subscribedAt: new Date(),
    });

    return { subscriber: created.toObject(), isNew: true };
  }

  static async unsubscribe(email: string, token?: string): Promise<any | null> {
    const normalizedEmail = email.toLowerCase().trim();
    const cleanToken = (token || "").trim();
    const filter: Record<string, any> = { email: normalizedEmail };

    if (cleanToken) {
      // Signed stateless token for non-subscribed order buyers -> verify HMAC and upsert opt-out
      if (cleanToken.startsWith("s1.")) {
        if (!verifySignedUnsubscribeToken(normalizedEmail, cleanToken)) {
          return null;
        }
        return SubscriberModel.findOneAndUpdate(
          filter,
          {
            $set: { isActive: false, unsubscribedAt: new Date() },
            $setOnInsert: {
              email: normalizedEmail,
              source: "order_opt_out",
              groupIds: [],
              subscribedAt: new Date(),
            },
          },
          { new: true, upsert: true }
        )
          .lean()
          .exec();
      }

      // Legacy DB-stored unsubscribeToken for existing subscribers
      filter.unsubscribeToken = cleanToken;
      return SubscriberModel.findOneAndUpdate(
        filter,
        { $set: { isActive: false, unsubscribedAt: new Date() } },
        { new: true }
      )
        .lean()
        .exec();
    }

    // Tokenless opt-out upserts so non-subscribed order buyers ("By Orders") are permanently suppressed
    return SubscriberModel.findOneAndUpdate(
      filter,
      {
        $set: { isActive: false, unsubscribedAt: new Date() },
        $setOnInsert: {
          email: normalizedEmail,
          source: "order_opt_out",
          groupIds: [],
          subscribedAt: new Date(),
        },
      },
      { new: true, upsert: true }
    )
      .lean()
      .exec();
  }

  static async getSubscribers(
    page: number = 1,
    limit: number = 20,
    filters?: { groupId?: string; source?: string; search?: string }
  ) {
    const skip = (page - 1) * limit;
    const query: Record<string, any> = { isActive: true };
    if (filters?.groupId) {
      query.groupIds = filters.groupId;
    }
    if (filters?.source) {
      query.source = filters.source;
    }
    if (filters?.search && filters.search.trim()) {
      const rx = new RegExp(escapeRegex(filters.search.trim()), "i");
      query.$or = [{ email: rx }, { name: rx }];
    }

    const [subscribers, total] = await Promise.all([
      SubscriberModel.find(query)
        .select("-unsubscribeToken")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      SubscriberModel.countDocuments(query).exec(),
    ]);

    return { subscribers, total, page, limit };
  }

  /**
   * Ensures unsubscribeTokens exist using a single bulkWrite (eliminating the legacy serial N+1 loop).
   */
  private static async backfillMissingTokens(
    docs: Array<{ _id: any; email: string; unsubscribeToken?: string }>
  ): Promise<Array<{ _id: any; email: string; unsubscribeToken: string }>> {
    const bulkOps: any[] = [];
    const results: Array<{ _id: any; email: string; unsubscribeToken: string }> = [];

    for (const doc of docs) {
      let token = doc.unsubscribeToken;
      if (!token) {
        token = crypto.randomBytes(24).toString("hex");
        bulkOps.push({
          updateOne: {
            filter: { _id: doc._id, unsubscribeToken: { $in: [null, undefined, ""] } },
            update: { $set: { unsubscribeToken: token } },
          },
        });
      }
      results.push({ _id: doc._id, email: doc.email, unsubscribeToken: token });
    }

    if (bulkOps.length > 0) {
      await SubscriberModel.bulkWrite(bulkOps, { ordered: false }).catch(() => {});
    }

    return results;
  }

  static async getAllActiveSubscribers(source?: string): Promise<
    Array<{ _id: any; email: string; unsubscribeToken?: string }>
  > {
    const filter: Record<string, any> = {
      isActive: true,
      $or: [{ suppressedAt: { $exists: false } }, { suppressedAt: null }],
    };
    if (source) {
      filter.source = source;
    }
    const docs = await SubscriberModel.find(filter)
      .select("email unsubscribeToken")
      .lean()
      .exec();

    return this.backfillMissingTokens(docs);
  }

  // --- Groups ---
  static async listGroups(): Promise<any[]> {
    const [groups, counts] = await Promise.all([
      NewsletterGroupModel.find().sort({ createdAt: -1 }).lean().exec(),
      SubscriberModel.aggregate([
        { $match: { isActive: true, groupIds: { $exists: true, $ne: [] } } },
        { $unwind: "$groupIds" },
        { $group: { _id: "$groupIds", count: { $sum: 1 } } },
      ]).exec(),
    ]);

    const countMap = new Map<string, number>();
    for (const row of counts) {
      countMap.set(String(row._id), Number(row.count || 0));
    }

    return groups.map((g: any) => ({
      ...g,
      memberCount: g.type === "manual" ? countMap.get(String(g._id)) || 0 : undefined,
    }));
  }

  static async findGroupById(id: string): Promise<any | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return NewsletterGroupModel.findById(id).lean().exec();
  }

  static async findGroupsByIds(ids: string[]): Promise<any[]> {
    const validIds = ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (validIds.length === 0) return [];
    return NewsletterGroupModel.find({ _id: { $in: validIds } }).lean().exec();
  }

  static async createGroup(data: {
    name: string;
    description?: string;
    type?: NewsletterGroupType;
    segmentRules?: INewsletterSegmentRules;
    isActive?: boolean;
  }): Promise<any> {
    const baseSlug = generateSlug(data.name) || "group";
    let slug = baseSlug;
    let suffix = 1;
    while (await NewsletterGroupModel.exists({ slug }).exec()) {
      suffix += 1;
      slug = `${baseSlug}-${suffix}`;
    }
    const created = await NewsletterGroupModel.create({
      name: data.name,
      slug,
      description: data.description || "",
      type: data.type || "manual",
      segmentRules: data.type === "segment" ? data.segmentRules : undefined,
      isActive: data.isActive !== false,
    });
    return { ...created.toObject(), memberCount: 0 };
  }

  static async updateGroup(
    id: string,
    data: {
      name?: string;
      description?: string;
      type?: NewsletterGroupType;
      segmentRules?: INewsletterSegmentRules;
      isActive?: boolean;
    }
  ): Promise<any | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return NewsletterGroupModel.findByIdAndUpdate(
      id,
      { $set: data },
      { new: true }
    )
      .lean()
      .exec();
  }

  static async deleteGroup(id: string): Promise<any | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const deleted = await NewsletterGroupModel.findByIdAndDelete(id).lean().exec();
    if (deleted) {
      await SubscriberModel.updateMany(
        { groupIds: id },
        { $pull: { groupIds: id } }
      ).exec();
    }
    return deleted;
  }

  static async addMembersToGroup(
    groupId: string,
    input: {
      emails?: string[];
      subscriberIds?: string[];
      createMissing?: boolean;
      source?: string;
    }
  ): Promise<{ added: number; created: number }> {
    const emails = Array.from(
      new Set((input.emails || []).map((e) => e.toLowerCase().trim()).filter(Boolean))
    );
    const validIds = (input.subscriberIds || []).filter((id) =>
      mongoose.Types.ObjectId.isValid(id)
    );

    let added = 0;
    let created = 0;

    if (validIds.length > 0) {
      const res = await SubscriberModel.updateMany(
        { _id: { $in: validIds } },
        { $addToSet: { groupIds: groupId } }
      ).exec();
      added += res.modifiedCount || 0;
    }

    if (emails.length > 0) {
      if (input.createMissing) {
        const bulkOps: any[] = emails.map((email) => ({
          updateOne: {
            filter: { email },
            update: {
              $addToSet: { groupIds: groupId },
              $setOnInsert: {
                email,
                isActive: true,
                source: input.source || "admin_group_import",
                unsubscribeToken: crypto.randomBytes(24).toString("hex"),
                subscribedAt: new Date(),
              },
            },
            upsert: true,
          },
        }));
        const res = await SubscriberModel.bulkWrite(bulkOps, { ordered: false });
        created += res.upsertedCount || 0;
        added += res.modifiedCount || 0;
      } else {
        const res = await SubscriberModel.updateMany(
          { email: { $in: emails } },
          { $addToSet: { groupIds: groupId } }
        ).exec();
        added += res.modifiedCount || 0;
      }
    }

    return { added, created };
  }

  static async removeMembersFromGroup(
    groupId: string,
    input: { emails?: string[]; subscriberIds?: string[] }
  ): Promise<{ removed: number }> {
    const emails = Array.from(
      new Set((input.emails || []).map((e) => e.toLowerCase().trim()).filter(Boolean))
    );
    const validIds = (input.subscriberIds || []).filter((id) =>
      mongoose.Types.ObjectId.isValid(id)
    );
    const orClauses: any[] = [];
    if (emails.length > 0) orClauses.push({ email: { $in: emails } });
    if (validIds.length > 0) orClauses.push({ _id: { $in: validIds } });
    if (orClauses.length === 0) return { removed: 0 };

    const res = await SubscriberModel.updateMany(
      { $or: orClauses },
      { $pull: { groupIds: groupId } }
    ).exec();

    return { removed: res.modifiedCount || 0 };
  }

  // --- Segment Resolution ---
  static hasOrderRules(rules?: INewsletterSegmentRules): boolean {
    if (!rules) return false;
    return Boolean(
      (rules.purchasedProductIds && rules.purchasedProductIds.length > 0) ||
        (rules.purchasedCategorySlugs && rules.purchasedCategorySlugs.length > 0) ||
        (rules.purchasedBrands && rules.purchasedBrands.length > 0) ||
        (rules.purchasedSkus && rules.purchasedSkus.length > 0) ||
        (rules.orderStatuses && rules.orderStatuses.length > 0) ||
        rules.orderedMinDaysAgo !== undefined ||
        rules.orderedMaxDaysAgo !== undefined ||
        (rules.city && rules.city.trim()) ||
        (rules.state && rules.state.trim()) ||
        rules.minOrderValue !== undefined ||
        rules.minOrdersCount !== undefined
    );
  }

  static hasSubscriberRules(rules?: INewsletterSegmentRules): boolean {
    if (!rules) return false;
    return Boolean(
      (rules.sources && rules.sources.length > 0) ||
        (rules.subscribedAfter && rules.subscribedAfter.trim()) ||
        (rules.subscribedBefore && rules.subscribedBefore.trim())
    );
  }

  static async resolveOrderSegmentEmails(rules: INewsletterSegmentRules): Promise<string[]> {
    const orderQuery: Record<string, any> = {};
    const statuses =
      rules.orderStatuses && rules.orderStatuses.length > 0
        ? rules.orderStatuses
        : DEFAULT_PAID_ORDER_STATUSES;
    orderQuery.status = { $in: statuses };

    // Resolve product filters (category slugs / brands / productIds / skus)
    const productIds = new Set<string>(rules.purchasedProductIds || []);
    const skus = new Set<string>(rules.purchasedSkus || []);
    const needsProductLookup =
      (rules.purchasedCategorySlugs && rules.purchasedCategorySlugs.length > 0) ||
      (rules.purchasedBrands && rules.purchasedBrands.length > 0);

    if (needsProductLookup) {
      const productOr: any[] = [];
      if (rules.purchasedCategorySlugs && rules.purchasedCategorySlugs.length > 0) {
        // 1. Expand selected slugs with bidirectional aliases from the single source of truth
        const expandedSlugs = new Set<string>();
        for (const raw of rules.purchasedCategorySlugs) {
          const clean = raw.toLowerCase().trim();
          if (!clean) continue;
          expandedSlugs.add(clean);
          const direct = CATEGORY_ALIAS_MAP[clean] || [];
          for (const a of direct) expandedSlugs.add(a.toLowerCase().trim());
          for (const [key, list] of Object.entries(CATEGORY_ALIAS_MAP)) {
            if (list.includes(clean)) {
              expandedSlugs.add(key.toLowerCase().trim());
              for (const a of list) expandedSlugs.add(a.toLowerCase().trim());
            }
          }
        }

        // 2. Expand descendant categories so selecting a parent (e.g., "motorcycle-helmets")
        //    also matches riders who bought products tagged only under child categories.
        const allCats = (await CategoryModel.find({ isDeleted: { $ne: true } })
          .select("_id slug parentId")
          .lean()
          .exec()) as any[];

        const catIds = new Set<string>();
        const slugList = new Set<string>(expandedSlugs);
        for (const c of allCats) {
          const cs = String(c.slug || "").toLowerCase().trim();
          if (cs && expandedSlugs.has(cs)) {
            if (c._id) catIds.add(String(c._id));
          }
        }

        // BFS over children using both ObjectId and slug parentId conventions
        let added = true;
        while (added) {
          added = false;
          for (const c of allCats) {
            const cid = c._id ? String(c._id) : "";
            const cs = String(c.slug || "").toLowerCase().trim();
            const pid = c.parentId ? String(c.parentId).trim() : "";
            if (!pid) continue;
            if (catIds.has(pid) || slugList.has(pid.toLowerCase())) {
              if (cid && !catIds.has(cid)) {
                catIds.add(cid);
                added = true;
              }
              if (cs && !slugList.has(cs)) {
                slugList.add(cs);
                added = true;
              }
            }
          }
        }

        const finalSlugs = Array.from(slugList);
        const finalCatIds = Array.from(catIds);
        if (finalSlugs.length > 0) {
          productOr.push({ categorySlugs: { $in: finalSlugs } });
          productOr.push({ categoryId: { $in: finalSlugs } });
        }
        if (finalCatIds.length > 0) {
          productOr.push({ categoryIds: { $in: finalCatIds } });
          productOr.push({ categoryId: { $in: finalCatIds } });
        }
      }
      if (rules.purchasedBrands && rules.purchasedBrands.length > 0) {
        productOr.push({
          brand: {
            $in: rules.purchasedBrands.map((b) => new RegExp(`^${escapeRegex(b)}$`, "i")),
          },
        });
      }
      const matchedProducts = await ProductModel.find({ $or: productOr })
        .select("_id sku previousSkus variants.sku variants.previousSkus")
        .lean()
        .exec();

      if (matchedProducts.length === 0 && productIds.size === 0 && skus.size === 0) {
        return [];
      }

      for (const p of matchedProducts as any[]) {
        if (p._id) productIds.add(String(p._id));
        if (p.sku) skus.add(String(p.sku));
        if (Array.isArray(p.previousSkus)) {
          for (const ps of p.previousSkus) if (ps) skus.add(String(ps));
        }
        if (Array.isArray(p.variants)) {
          for (const v of p.variants) {
            if (v?.sku) skus.add(String(v.sku));
            if (Array.isArray(v?.previousSkus)) {
              for (const vps of v.previousSkus) if (vps) skus.add(String(vps));
            }
          }
        }
      }
    }

    const itemOr: any[] = [];
    if (productIds.size > 0) {
      itemOr.push({ "items.productId": { $in: Array.from(productIds) } });
    }
    if (skus.size > 0) {
      itemOr.push({ "items.sku": { $in: Array.from(skus) } });
    }
    if (itemOr.length > 0) {
      orderQuery.$or = itemOr;
    }

    // Days-ago window on order creation time
    const nowMs = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;
    if (rules.orderedMinDaysAgo !== undefined || rules.orderedMaxDaysAgo !== undefined) {
      const createdFilter: Record<string, Date> = {};
      if (rules.orderedMinDaysAgo !== undefined) {
        createdFilter.$lte = new Date(nowMs - rules.orderedMinDaysAgo * DAY_MS);
      }
      if (rules.orderedMaxDaysAgo !== undefined) {
        createdFilter.$gte = new Date(nowMs - rules.orderedMaxDaysAgo * DAY_MS);
      }
      orderQuery.createdAt = createdFilter;
    }

    if (rules.city && rules.city.trim()) {
      orderQuery["shippingAddress.city"] = new RegExp(`^${escapeRegex(rules.city.trim())}$`, "i");
    }
    if (rules.state && rules.state.trim()) {
      orderQuery["shippingAddress.state"] = new RegExp(`^${escapeRegex(rules.state.trim())}$`, "i");
    }
    if (rules.minOrderValue !== undefined) {
      orderQuery["pricing.total"] = { $gte: rules.minOrderValue };
    }

    const orders = await OrderModel.find(orderQuery)
      .select("userId customerEmail guestEmail shippingAddress.email")
      .lean()
      .exec();

    if (orders.length === 0) return [];

    // Collect userIds lacking inline email for a single batched User lookup
    const missingUserIds = new Set<string>();
    for (const o of orders as any[]) {
      const direct = o.customerEmail || o.guestEmail || o.shippingAddress?.email;
      if (!direct && o.userId && mongoose.Types.ObjectId.isValid(String(o.userId))) {
        missingUserIds.add(String(o.userId));
      }
    }

    const userEmailMap = new Map<string, string>();
    if (missingUserIds.size > 0) {
      const users = await UserModel.find({ _id: { $in: Array.from(missingUserIds) } })
        .select("email")
        .lean()
        .exec();
      for (const u of users as any[]) {
        if (u.email) userEmailMap.set(String(u._id), String(u.email).toLowerCase().trim());
      }
    }

    const orderCountByEmail = new Map<string, number>();
    for (const o of orders as any[]) {
      const rawEmail =
        o.customerEmail ||
        o.guestEmail ||
        o.shippingAddress?.email ||
        (o.userId ? userEmailMap.get(String(o.userId)) : undefined);
      const email = String(rawEmail || "").toLowerCase().trim();
      if (!email || !email.includes("@")) continue;
      orderCountByEmail.set(email, (orderCountByEmail.get(email) || 0) + 1);
    }

    const minOrders = rules.minOrdersCount || 1;
    const result: string[] = [];
    for (const [email, count] of orderCountByEmail.entries()) {
      if (count >= minOrders) {
        result.push(email);
      }
    }
    return result;
  }

  static buildSubscriberRuleFilter(rules?: INewsletterSegmentRules): Record<string, any> {
    const filter: Record<string, any> = { isActive: true };
    if (!rules) return filter;
    if (rules.sources && rules.sources.length > 0) {
      filter.source = { $in: rules.sources };
    }
    if ((rules.subscribedAfter && rules.subscribedAfter.trim()) || (rules.subscribedBefore && rules.subscribedBefore.trim())) {
      const dateFilter: Record<string, Date> = {};
      if (rules.subscribedAfter && rules.subscribedAfter.trim()) {
        const d = new Date(rules.subscribedAfter);
        if (!Number.isNaN(d.getTime())) dateFilter.$gte = d;
      }
      if (rules.subscribedBefore && rules.subscribedBefore.trim()) {
        const d = new Date(rules.subscribedBefore);
        if (!Number.isNaN(d.getTime())) dateFilter.$lte = d;
      }
      if (Object.keys(dateFilter).length > 0) {
        filter.subscribedAt = dateFilter;
      }
    }
    return filter;
  }

  /**
   * Filters a list of arbitrary candidate emails (from order segments or manual email lists)
   * against subscriber suppression/unsubscribe records and optional cooldown window.
   */
  static async evaluateCandidateEmails(
    rawEmails: string[],
    cooldownHours: number = 0
  ): Promise<{
    totalMatched: number;
    suppressedCount: number;
    cooldownSkippedCount: number;
    eligible: RecipientCandidate[];
  }> {
    const uniqueEmails = Array.from(
      new Set(rawEmails.map((e) => e.toLowerCase().trim()).filter((e) => e.includes("@")))
    );
    if (uniqueEmails.length === 0) {
      return { totalMatched: 0, suppressedCount: 0, cooldownSkippedCount: 0, eligible: [] };
    }

    const subMap = new Map<string, any>();
    for (let i = 0; i < uniqueEmails.length; i += CHUNK_SIZE) {
      const chunk = uniqueEmails.slice(i, i + CHUNK_SIZE);
      const docs = await SubscriberModel.find({ email: { $in: chunk } })
        .select("email isActive suppressedAt lastCampaignSentAt unsubscribeToken")
        .lean()
        .exec();
      for (const d of docs as any[]) {
        subMap.set(d.email, d);
      }
    }

    const cooldownCutoffMs = cooldownHours > 0 ? Date.now() - cooldownHours * 60 * 60 * 1000 : 0;
    let suppressedCount = 0;
    let cooldownSkippedCount = 0;
    const eligible: RecipientCandidate[] = [];

    for (const email of uniqueEmails) {
      const sub = subMap.get(email);
      if (sub && (sub.isActive === false || sub.suppressedAt)) {
        suppressedCount += 1;
        continue;
      }
      if (
        cooldownCutoffMs > 0 &&
        sub?.lastCampaignSentAt &&
        new Date(sub.lastCampaignSentAt).getTime() >= cooldownCutoffMs
      ) {
        cooldownSkippedCount += 1;
        continue;
      }
      eligible.push({
        email,
        subscriberId: sub?._id ? String(sub._id) : undefined,
        unsubscribeToken: sub?.unsubscribeToken || undefined,
      });
    }

    return {
      totalMatched: uniqueEmails.length,
      suppressedCount,
      cooldownSkippedCount,
      eligible,
    };
  }

  static async previewSubscriberFilter(
    baseFilter: Record<string, any>,
    cooldownHours: number = 0
  ): Promise<{
    totalMatched: number;
    suppressedCount: number;
    cooldownSkippedCount: number;
    eligibleCount: number;
    sampleEmails: string[];
  }> {
    const activeBase: Record<string, any> = { ...baseFilter, isActive: true };
    const unsuppressedFilter: Record<string, any> = {
      ...activeBase,
      $and: [
        ...(Array.isArray(activeBase.$and) ? activeBase.$and : []),
        { $or: [{ suppressedAt: { $exists: false } }, { suppressedAt: null }] },
      ],
    };

    const [totalMatched, unsuppressedCount] = await Promise.all([
      SubscriberModel.countDocuments(activeBase).exec(),
      SubscriberModel.countDocuments(unsuppressedFilter).exec(),
    ]);

    const suppressedCount = Math.max(0, totalMatched - unsuppressedCount);
    let eligibleFilter: Record<string, any> = unsuppressedFilter;
    let cooldownSkippedCount = 0;

    if (cooldownHours > 0) {
      const cutoff = new Date(Date.now() - cooldownHours * 60 * 60 * 1000);
      eligibleFilter = {
        ...unsuppressedFilter,
        $and: [
          ...unsuppressedFilter.$and,
          {
            $or: [
              { lastCampaignSentAt: { $exists: false } },
              { lastCampaignSentAt: null },
              { lastCampaignSentAt: { $lt: cutoff } },
            ],
          },
        ],
      };
      const eligibleCount = await SubscriberModel.countDocuments(eligibleFilter).exec();
      cooldownSkippedCount = Math.max(0, unsuppressedCount - eligibleCount);
      const samples = await SubscriberModel.find(eligibleFilter)
        .select("email")
        .sort({ _id: 1 })
        .limit(5)
        .lean()
        .exec();
      return {
        totalMatched,
        suppressedCount,
        cooldownSkippedCount,
        eligibleCount,
        sampleEmails: samples.map((s: any) => s.email),
      };
    }

    const samples = await SubscriberModel.find(eligibleFilter)
      .select("email")
      .sort({ _id: 1 })
      .limit(5)
      .lean()
      .exec();

    return {
      totalMatched,
      suppressedCount,
      cooldownSkippedCount: 0,
      eligibleCount: unsuppressedCount,
      sampleEmails: samples.map((s: any) => s.email),
    };
  }

  static async getSegmentOptions() {
    const [allActiveCategories, publishedCategorySlugs, brands, sources] = await Promise.all([
      CategoryModel.find({ isDeleted: { $ne: true } })
        .select("_id name slug parentId includeInMenu")
        .lean()
        .exec(),
      ProductModel.distinct("categorySlugs", {
        status: "published",
        categorySlugs: { $nin: [null, ""] },
      }).exec(),
      ProductModel.distinct("brand", {
        status: "published",
        brand: { $nin: [null, ""] },
      }).exec(),
      SubscriberModel.distinct("source", { isActive: true, source: { $nin: [null, ""] } }).exec(),
    ]);

    const publishedSet = new Set(
      (publishedCategorySlugs as string[]).map((s) => String(s || "").toLowerCase().trim())
    );
    const JUNK_SLUGS = new Set(["default-category", "root-catalog", "root", "all-products"]);
    const byId = new Map<string, any>();
    const bySlug = new Map<string, any>();
    for (const c of allActiveCategories as any[]) {
      if (c._id) byId.set(String(c._id), c);
      if (c.slug) bySlug.set(String(c.slug).toLowerCase().trim(), c);
    }

    const resolveParent = (cat: any): any | undefined => {
      const parentRef = cat?.parentId ? String(cat.parentId).trim() : "";
      if (!parentRef) return undefined;
      return byId.get(parentRef) || bySlug.get(parentRef.toLowerCase());
    };

    // Walk ancestors to ensure a child isn't shown when any parent branch is hidden or deleted
    const isEffectivelyVisible = (cat: any): boolean => {
      let current: any = cat;
      const visited = new Set<string>();
      while (current) {
        const key = String(current._id || current.slug || "");
        if (!key || visited.has(key)) break;
        visited.add(key);

        const slug = String(current.slug || "").toLowerCase().trim();
        if (JUNK_SLUGS.has(slug)) break; // Stop at root wrapper nodes
        if (current.isDeleted === true || current.includeInMenu !== true) {
          return false;
        }
        current = resolveParent(current);
      }
      return true;
    };

    // Live MongoDB query: hidden categories are excluded automatically,
    // and newly unhidden categories (includeInMenu: true) appear automatically with zero code changes.
    const menuCats = (allActiveCategories as any[]).filter((c) => {
      const slug = String(c.slug || "").toLowerCase().trim();
      const name = String(c.name || "").trim();
      if (!slug || !name || JUNK_SLUGS.has(slug)) return false;
      return isEffectivelyVisible(c);
    });

    const sourceCats =
      menuCats.length > 0
        ? menuCats
        : (allActiveCategories as any[]).filter((c) => {
            const slug = String(c.slug || "").toLowerCase().trim();
            return slug && !JUNK_SLUGS.has(slug) && publishedSet.has(slug);
          });

    const seenSlugs = new Set<string>();
    const categories: Array<{ name: string; slug: string }> = [];
    for (const c of sourceCats) {
      const slug = String(c.slug || "").trim();
      const key = slug.toLowerCase();
      if (!slug || seenSlugs.has(key)) continue;
      seenSlugs.add(key);

      const rawName = String(c.name || slug).trim();
      const parent = resolveParent(c);
      const parentSlug = String(parent?.slug || "").toLowerCase().trim();
      const displayName =
        parent?.name && parentSlug && !JUNK_SLUGS.has(parentSlug) && String(parent.name).trim() !== rawName
          ? `${String(parent.name).trim()} › ${rawName}`
          : rawName;

      categories.push({ name: displayName, slug });
    }

    categories.sort((a, b) => a.name.localeCompare(b.name));

    return {
      categories,
      brands: (brands as string[])
        .map((b) => String(b || "").trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
      sources: (sources as string[])
        .map((s) => String(s || "").trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
      orderStatuses: [
        "confirmed",
        "packed",
        "processing",
        "shipped",
        "delivered",
        "cancelled",
        "return_requested",
        "returned",
      ],
    };
  }

  // --- Templates ---
  static async listTemplates(): Promise<any[]> {
    return NewsletterTemplateModel.find().sort({ isDefault: -1, updatedAt: -1 }).lean().exec();
  }

  static async countTemplates(): Promise<number> {
    return NewsletterTemplateModel.countDocuments().exec();
  }

  static async createTemplate(
    data: Partial<NewsletterTemplateInput> & {
      name: string;
      subject: string;
      headline: string;
      bodyHtml: string;
      isDefault?: boolean;
    }
  ): Promise<any> {
    const created = await NewsletterTemplateModel.create(data);
    return created.toObject();
  }

  static async updateTemplate(
    id: string,
    data: Partial<NewsletterTemplateInput>
  ): Promise<any | null> {
    return NewsletterTemplateModel.findByIdAndUpdate(
      id,
      { $set: data },
      { new: true }
    )
      .lean()
      .exec();
  }

  static async deleteTemplate(id: string): Promise<any | null> {
    return NewsletterTemplateModel.findByIdAndDelete(id).lean().exec();
  }

  // --- Campaigns & Recipients ---
  static async createCampaign(data: {
    subject: string;
    templateId?: string;
    category?: string;
    headline: string;
    bodyHtml: string;
    ctaText?: string;
    ctaUrl?: string;
    badgeText?: string;
    accentColor?: string;
    heroImageUrl?: string;
    promoCode?: string;
    audienceType?: NewsletterAudienceType;
    targetGroupIds?: string[];
    segmentRules?: INewsletterSegmentRules;
    targetEmails?: string[];
    batchSize?: number;
    batchIntervalMinutes?: number;
    cooldownHours?: number;
    sendWindowEnabled?: boolean;
    sendWindowStartHour?: number;
    sendWindowEndHour?: number;
    recipientCount: number;
    batchesTotal?: number;
    status?: "scheduled" | "queued" | "sending";
    scheduledAt?: Date;
    nextBatchAt?: Date;
    snapshotComplete?: boolean;
    sentBy?: string;
  }): Promise<any> {
    const status = data.status || "queued";
    const created = await NewsletterCampaignModel.create({
      ...data,
      queuedCount: 0,
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      batchesDispatched: 0,
      status,
      ...(status === "sending" ? { startedAt: new Date() } : {}),
    });
    return created.toObject();
  }

  static async findCampaignById(id: string): Promise<any | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return NewsletterCampaignModel.findById(id).lean().exec();
  }

  static async updateCampaignFields(
    id: string,
    fields: Record<string, any>
  ): Promise<any | null> {
    return NewsletterCampaignModel.findByIdAndUpdate(
      id,
      { $set: fields },
      { new: true }
    )
      .lean()
      .exec();
  }

  static async updateCampaignStats(
    id: string,
    stats: {
      recipientCount?: number;
      sentCount: number;
      failedCount: number;
      skippedCount?: number;
      status: "sending" | "completed" | "failed";
      sentAt?: Date;
      completedAt?: Date;
    }
  ): Promise<any | null> {
    return NewsletterCampaignModel.findByIdAndUpdate(
      id,
      { $set: stats },
      { new: true }
    )
      .lean()
      .exec();
  }

  static async bulkInsertRecipients(
    campaignId: string,
    candidates: RecipientCandidate[]
  ): Promise<number> {
    if (candidates.length === 0) return 0;
    let inserted = 0;

    for (let i = 0; i < candidates.length; i += CHUNK_SIZE) {
      const chunk = candidates.slice(i, i + CHUNK_SIZE).map((c) => ({
        campaignId,
        subscriberId: c.subscriberId,
        email: c.email.toLowerCase().trim(),
        unsubscribeToken: c.unsubscribeToken,
        status: "pending",
        attempts: 0,
      }));
      try {
        const res = await NewsletterCampaignRecipientModel.insertMany(chunk, {
          ordered: false,
        });
        inserted += Array.isArray(res) ? res.length : 0;
      } catch (err: any) {
        // Ignore duplicate key errors (code 11000) so re-materializing is strictly idempotent
        if (err?.insertedDocs && Array.isArray(err.insertedDocs)) {
          inserted += err.insertedDocs.length;
        } else if (typeof err?.result?.nInserted === "number") {
          inserted += err.result.nInserted;
        } else if (err?.code !== 11000 && !String(err?.message || "").includes("E11000")) {
          throw err;
        }
      }
    }
    return inserted;
  }

  /**
   * Streams subscribers in cursor-based chunks of 1,000 into NewsletterCampaignRecipientModel
   * so memory stays flat even for 100,000+ subscribers.
   */
  static async materializeSubscriberRecipients(
    campaignId: string,
    baseFilter: Record<string, any>,
    cooldownHours: number = 0
  ): Promise<number> {
    const query: Record<string, any> = {
      ...baseFilter,
      isActive: true,
      $and: [
        ...(Array.isArray(baseFilter.$and) ? baseFilter.$and : []),
        { $or: [{ suppressedAt: { $exists: false } }, { suppressedAt: null }] },
      ],
    };

    if (cooldownHours > 0) {
      const cutoff = new Date(Date.now() - cooldownHours * 60 * 60 * 1000);
      query.$and.push({
        $or: [
          { lastCampaignSentAt: { $exists: false } },
          { lastCampaignSentAt: null },
          { lastCampaignSentAt: { $lt: cutoff } },
        ],
      });
    }

    let lastId: any = null;
    let totalInserted = 0;

    while (true) {
      const chunkQuery = lastId ? { ...query, _id: { $gt: lastId } } : query;
      const docs = await SubscriberModel.find(chunkQuery)
        .select("email unsubscribeToken")
        .sort({ _id: 1 })
        .limit(CHUNK_SIZE)
        .lean()
        .exec();

      if (docs.length === 0) break;
      lastId = docs[docs.length - 1]._id;

      const withTokens = await this.backfillMissingTokens(docs as any[]);
      const inserted = await this.bulkInsertRecipients(
        campaignId,
        withTokens.map((d) => ({
          email: d.email,
          subscriberId: String(d._id),
          unsubscribeToken: d.unsubscribeToken,
        }))
      );
      totalInserted += inserted;

      if (docs.length < CHUNK_SIZE) break;
    }

    return totalInserted;
  }

  static async acquireDispatchLease(campaignId: string, leaseMs: number = 60_000): Promise<boolean> {
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    const res = await NewsletterCampaignModel.findOneAndUpdate(
      {
        _id: campaignId,
        status: { $in: ["queued", "sending"] },
        $or: [
          { dispatchingUntil: { $exists: false } },
          { dispatchingUntil: null },
          { dispatchingUntil: { $lte: now } },
        ],
      },
      { $set: { dispatchingUntil: leaseUntil } },
      { new: true }
    )
      .select("_id")
      .lean()
      .exec();
    return Boolean(res);
  }

  static async releaseDispatchLease(campaignId: string): Promise<void> {
    await NewsletterCampaignModel.updateOne(
      { _id: campaignId },
      { $unset: { dispatchingUntil: 1 } }
    )
      .exec()
      .catch(() => {});
  }

  static async claimNextPendingBatch(
    campaignId: string,
    batchSize: number
  ): Promise<Array<{ _id: any; email: string; unsubscribeToken?: string; claimSeq?: number }>> {
    const pending = await NewsletterCampaignRecipientModel.find({
      campaignId,
      status: "pending",
    })
      .select("_id")
      .sort({ _id: 1 })
      .limit(batchSize)
      .lean()
      .exec();

    if (pending.length === 0) return [];

    const ids = pending.map((p: any) => p._id);
    const batchLockId = crypto.randomBytes(12).toString("hex");
    await NewsletterCampaignRecipientModel.updateMany(
      { _id: { $in: ids }, status: "pending" },
      {
        $set: { status: "queued", queuedAt: new Date(), batchLockId },
        $inc: { claimSeq: 1 },
      }
    ).exec();

    // Re-read ONLY the docs this caller atomically won via batchLockId
    const claimed = await NewsletterCampaignRecipientModel.find({
      campaignId,
      batchLockId,
    })
      .select("email unsubscribeToken claimSeq")
      .sort({ _id: 1 })
      .lean()
      .exec();

    return claimed as unknown as Array<{
      _id: any;
      email: string;
      unsubscribeToken?: string;
      claimSeq?: number;
    }>;
  }

  static async getCampaignFailedRecipients(
    campaignId: string,
    limit: number = 50
  ): Promise<Array<{ email: string; error?: string; failedAt?: Date; attempts?: number }>> {
    return (await NewsletterCampaignRecipientModel.find({
      campaignId,
      status: "failed",
    })
      .select("email error failedAt attempts")
      .sort({ failedAt: -1 })
      .limit(limit)
      .lean()
      .exec()) as unknown as Array<{
      email: string;
      error?: string;
      failedAt?: Date;
      attempts?: number;
    }>;
  }

  static async revertQueuedRecipientsToPending(recipientIds: any[]): Promise<void> {
    if (recipientIds.length === 0) return;
    await NewsletterCampaignRecipientModel.updateMany(
      { _id: { $in: recipientIds }, status: "queued" },
      { $set: { status: "pending" }, $unset: { queuedAt: 1 } }
    ).exec();
  }

  static async countRecipientsByStatus(campaignId: string) {
    const rows = await NewsletterCampaignRecipientModel.aggregate([
      { $match: { campaignId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]).exec();
    const map: Record<string, number> = {
      pending: 0,
      queued: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
    };
    for (const r of rows) {
      map[String(r._id)] = Number(r.count || 0);
    }
    return map;
  }

  static async requeueFailedRecipients(campaignId: string): Promise<number> {
    const res = await NewsletterCampaignRecipientModel.updateMany(
      { campaignId, status: "failed" },
      {
        $set: { status: "pending" },
        $unset: { error: 1, failedAt: 1, queuedAt: 1 },
      }
    ).exec();
    return res.modifiedCount || 0;
  }

  static async cancelRemainingRecipients(campaignId: string): Promise<number> {
    const res = await NewsletterCampaignRecipientModel.updateMany(
      { campaignId, status: { $in: ["pending", "queued"] } },
      { $set: { status: "skipped", skipReason: "campaign_cancelled" } }
    ).exec();
    return res.modifiedCount || 0;
  }

  static async claimDueScheduledCampaigns(now: Date = new Date()): Promise<any[]> {
    const claimed: any[] = [];
    // Atomically claim one due campaign at a time so concurrent workers/cron never double-send
    while (true) {
      const next = await NewsletterCampaignModel.findOneAndUpdate(
        { status: "scheduled", scheduledAt: { $lte: now } },
        {
          $set: {
            status: "queued",
            startedAt: new Date(),
            nextBatchAt: now,
          },
        },
        { sort: { scheduledAt: 1 }, new: true }
      )
        .lean()
        .exec();
      if (!next) break;
      claimed.push(next);
    }
    return claimed;
  }

  static async findDueActiveCampaigns(now: Date = new Date(), limit: number = 10): Promise<any[]> {
    return NewsletterCampaignModel.find({
      status: { $in: ["queued", "sending"] },
      $or: [
        { nextBatchAt: { $exists: false } },
        { nextBatchAt: null },
        { nextBatchAt: { $lte: now } },
      ],
    })
      .sort({ nextBatchAt: 1, createdAt: 1 })
      .limit(limit)
      .lean()
      .exec();
  }

  static async pauseCampaign(id: string): Promise<any | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return NewsletterCampaignModel.findOneAndUpdate(
      { _id: id, status: { $in: ["queued", "sending"] } },
      { $set: { status: "paused", pausedAt: new Date() } },
      { new: true }
    )
      .lean()
      .exec();
  }

  static async resumeCampaign(id: string, nextBatchAt: Date = new Date()): Promise<any | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return NewsletterCampaignModel.findOneAndUpdate(
      { _id: id, status: "paused" },
      { $set: { status: "sending", nextBatchAt }, $unset: { pausedAt: 1 } },
      { new: true }
    )
      .lean()
      .exec();
  }

  static async cancelScheduledCampaign(id: string): Promise<any | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return NewsletterCampaignModel.findOneAndUpdate(
      { _id: id, status: { $in: ["scheduled", "queued", "sending", "paused"] } },
      { $set: { status: "cancelled", completedAt: new Date() }, $unset: { nextBatchAt: 1 } },
      { new: true }
    )
      .lean()
      .exec();
  }

  static async listCampaigns(page: number = 1, limit: number = 20) {
    const skip = (page - 1) * limit;
    const [campaigns, total] = await Promise.all([
      NewsletterCampaignModel.find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      NewsletterCampaignModel.countDocuments().exec(),
    ]);

    return { campaigns, total, page, limit };
  }
}
