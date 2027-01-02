import { NewsletterRepository } from "./newsletter.repository";
import { NotFoundError, ValidationError } from "../../core/errors/AppError";
import { addEmailJob } from "../../core/queue/email.queue";
import {
  addNewsletterBatchJobs,
  getNewsletterQueueStatus,
} from "../../core/queue/newsletter.queue";
import { invalidateNewsletterCampaignCache } from "../../core/queue/newsletter.worker";
import {
  renderNewsletterWelcomeEmail,
  renderNewsletterCampaignEmail,
  EmailSubjects,
} from "../../core/email/emailTemplates";
import { logger } from "../../core/utils/logger";
import { assertDeliverableEmail } from "../../core/utils/emailValidator";
import type {
  INewsletterAudiencePreview,
  INewsletterSegmentRules,
  NewsletterAudienceType,
} from "@store4riders/shared-types";
import type {
  NewsletterAudiencePreviewInput,
  NewsletterGroupInput,
  NewsletterGroupMembersInput,
  NewsletterTemplateInput,
  SendNewsletterCampaignInput,
} from "@store4riders/shared-validation";

const DEFAULT_STARTER_TEMPLATES: Array<
  Partial<NewsletterTemplateInput> & {
    name: string;
    subject: string;
    headline: string;
    bodyHtml: string;
    isDefault: boolean;
  }
> = [
  {
    name: "New Riding Gear Drop",
    subject: "New Arrivals: ECE 22.06 Helmets & CE-Certified Gear at Store4Riders",
    headline: "New Riding Gear Just Landed",
    bodyHtml: `
      <p>Hey Rider,</p>
      <p>Our latest shipment of <strong>100% genuine, safety-certified riding gear</strong> is now live and ready to ship across India.</p>
      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
        <p style="margin: 0 0 8px 0; font-weight: 700; color: #0f172a;">What's New This Week:</p>
        <ul style="margin: 0; padding-left: 18px; line-height: 1.8;">
          <li><strong>ECE 22.06 Helmets:</strong> Dual-visor touring &amp; track-ready shells with Pinlock support.</li>
          <li><strong>CE Level-2 Jackets:</strong> Abrasion-resistant mesh &amp; all-weather touring protection.</li>
          <li><strong>Touring Boots &amp; Gloves:</strong> Waterproof membranes and reinforced knuckle armour.</li>
        </ul>
      </div>
      <p>Every order includes <strong>COD &amp; EMI options</strong> and fast pan-India dispatch.</p>
    `.trim(),
    ctaText: "Shop New Arrivals",
    ctaUrl: "/products?sort=newest",
    category: "new_arrival",
    isDefault: true,
  },
  {
    name: "Weekend Flash Sale & Coupon",
    subject: "Weekend Rider Sale: Exclusive Savings on Helmets, Jackets & Luggage",
    headline: "Limited-Time Rider Deals Are Live",
    bodyHtml: `
      <p>Hey Rider,</p>
      <p>Upgrade your riding kit for less this weekend. Enjoy curated markdowns across helmets, jackets, gloves, boots, and motorcycle luggage.</p>
      <div style="background-color: #fef2f2; border: 1px dashed #AB1509; border-radius: 8px; padding: 16px; margin: 16px 0; text-align: center;">
        <p style="margin: 0 0 4px 0; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #991b1b; font-weight: 700;">Subscriber Exclusive Offer</p>
        <p style="margin: 0; font-size: 18px; font-weight: 800; color: #0f172a;">Use Code: <span style="color: #AB1509;">RIDE10</span> at Checkout</p>
        <p style="margin: 6px 0 0 0; font-size: 12px; color: #64748b;">Valid on select riding gear while stocks last.</p>
      </div>
      <p>Hurry — popular helmet and jacket sizes sell out fast.</p>
    `.trim(),
    ctaText: "Claim Weekend Deals",
    ctaUrl: "/products?onSale=true",
    category: "promo",
    isDefault: true,
  },
  {
    name: "Rider Safety & Gear Care Digest",
    subject: "Rider Guides: Helmet Sizing, Jacket Care & Touring Checklists",
    headline: "Pro Tips for Safer, Longer Rides",
    bodyHtml: `
      <p>Hey Rider,</p>
      <p>Great gear lasts longer and protects better when fitted and maintained properly. Here are three quick takeaways from our latest rider guides:</p>
      <div style="background-color: #f8fafc; border-left: 4px solid #AB1509; padding: 14px 16px; margin: 16px 0;">
        <p style="margin: 0 0 6px 0;"><strong>1. Helmet Fit Check:</strong> Cheek pads should feel snug with zero pressure points at the forehead.</p>
        <p style="margin: 0 0 6px 0;"><strong>2. Jacket Armour Alignment:</strong> Always adjust elbow &amp; shoulder protectors in your riding posture.</p>
        <p style="margin: 0;"><strong>3. Chain &amp; Luggage Prep:</strong> Clean and lube your chain every 500 km before long highway runs.</p>
      </div>
      <p>Explore detailed buying guides and gear comparisons on our blog.</p>
    `.trim(),
    ctaText: "Read Rider Guides",
    ctaUrl: "/guides",
    category: "guide",
    isDefault: true,
  },
  {
    name: "Touring & Monsoon Readiness",
    subject: "Gear Up for Any Weather: Waterproof Luggage, Fog Lights & Rain Gear",
    headline: "Built for Long Highways & Changing Weather",
    bodyHtml: `
      <p>Hey Rider,</p>
      <p>Don't let rain or night stretches cut your ride short. Equip your motorcycle with touring-tested essentials:</p>
      <ul>
        <li><strong>Waterproof Tail &amp; Tank Bags:</strong> 100% seam-sealed storage for multi-day trips.</li>
        <li><strong>Auxiliary Fog Lights:</strong> High-visibility beams for dark highways and mist.</li>
        <li><strong>Bluetooth Intercoms:</strong> Crystal-clear rider-to-pillion and group comms.</li>
      </ul>
      <p>Need help picking compatible luggage or mounts for your bike? Reply to this email and our riders will help.</p>
    `.trim(),
    ctaText: "Browse Touring Gear",
    ctaUrl: "/products?q=touring",
    category: "announcement",
    isDefault: true,
  },
  {
    name: "Back in Stock Alert",
    subject: "Back in Stock: Popular Helmets & Riding Jackets Restocked",
    headline: "Your Favourite Gear Is Back in Stock",
    bodyHtml: `
      <p>Hey Rider,</p>
      <p>Top-requested sizes and colourways in <strong>full-face helmets, riding gloves, and touring boots</strong> have just been restocked.</p>
      <p>Quantities are limited — grab your size before it sells out again.</p>
    `.trim(),
    ctaText: "Check Restocked Gear",
    ctaUrl: "/products",
    badgeText: "BACK IN STOCK",
    accentColor: "#1D4ED8",
    category: "new_arrival",
    isDefault: true,
  },
  {
    name: "Festival Mega Sale",
    subject: "Festival Mega Sale: Biggest Discounts on Riding Gear Across India",
    headline: "Festival Mega Sale Is Now Live",
    bodyHtml: `
      <p>Hey Rider,</p>
      <p>Celebrate the season with our biggest storewide deals on helmets, riding jackets, boots, luggage, and motorcycle accessories.</p>
      <p>Enjoy <strong>No-Cost EMI</strong>, <strong>Cash on Delivery</strong>, and fast pan-India shipping.</p>
    `.trim(),
    ctaText: "Shop Festival Sale",
    ctaUrl: "/products?onSale=true",
    badgeText: "FESTIVAL MEGA SALE",
    promoCode: "FEST15",
    accentColor: "#EA580C",
    category: "promo",
    isDefault: true,
  },
  {
    name: "Brand Spotlight & Protection",
    subject: "Brand Spotlight: Certified Protection Built for Indian Highways",
    headline: "Engineered for Safety, Built for the Highway",
    bodyHtml: `
      <p>Hey Rider,</p>
      <p>Explore 100% genuine riding gear from top global and Indian brands — every helmet, jacket, and boot is sourced directly from authorized distributors.</p>
      <ul>
        <li><strong>ECE 22.06 &amp; DOT Certified Helmets</strong></li>
        <li><strong>CE Level-2 Impact Armour</strong></li>
        <li><strong>Verified Fit &amp; Sizing Support</strong></li>
      </ul>
    `.trim(),
    ctaText: "Explore Top Brands",
    ctaUrl: "/brands",
    badgeText: "BRAND SPOTLIGHT",
    accentColor: "#0F172A",
    category: "announcement",
    isDefault: true,
  },
];

const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30 (India has no DST)
const INLINE_MATERIALIZE_LIMIT = 5000;
const DEFAULT_BATCH_SIZE = 500;
const DEFAULT_BATCH_INTERVAL_MINUTES = 15;

/**
 * Pure IST daytime send-window calculator.
 * If `now` is outside `[startHour, endHour)` IST, returns the exact UTC Date
 * for the next `startHour:00:00.000` IST.
 */
export function getNextAllowedSendTime(
  from: Date,
  sendWindowEnabled?: boolean,
  startHour: number = 9,
  endHour: number = 21
): Date {
  if (!sendWindowEnabled) return from;
  const safeStart = Math.max(0, Math.min(23, Math.floor(startHour)));
  const safeEnd = Math.max(safeStart + 1, Math.min(24, Math.floor(endHour)));

  const istMs = from.getTime() + IST_OFFSET_MS;
  const ist = new Date(istMs);
  const hour = ist.getUTCHours();

  if (hour >= safeStart && hour < safeEnd) {
    return from;
  }

  const target = new Date(istMs);
  target.setUTCHours(safeStart, 0, 0, 0);
  if (hour >= safeEnd) {
    target.setUTCDate(target.getUTCDate() + 1);
  }
  return new Date(target.getTime() - IST_OFFSET_MS);
}

function estimateBatchSchedule(
  eligibleCount: number,
  batchSize: number,
  batchIntervalMinutes: number
) {
  const safeBatchSize = Math.max(1, batchSize || DEFAULT_BATCH_SIZE);
  const safeInterval = Math.max(0, batchIntervalMinutes ?? DEFAULT_BATCH_INTERVAL_MINUTES);
  const estimatedBatches = eligibleCount === 0 ? 0 : Math.ceil(eligibleCount / safeBatchSize);
  const estimatedDurationMinutes =
    estimatedBatches <= 1 ? 0 : (estimatedBatches - 1) * safeInterval;
  return { estimatedBatches, estimatedDurationMinutes };
}

export class NewsletterService {
  // --- Public Subscribe / Unsubscribe ---
  static async subscribe(email: string, source: string = "footer", name?: string) {
    const trimmed = (email || "").trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!trimmed || !emailRegex.test(trimmed)) {
      throw new ValidationError("Please provide a valid email address.");
    }

    await assertDeliverableEmail(trimmed);

    const { subscriber, isNew } = await NewsletterRepository.upsertSubscriber(
      trimmed,
      source,
      name
    );

    if (isNew) {
      try {
        const welcomeSubject = EmailSubjects.newsletterWelcome();
        const welcomeHtml = renderNewsletterWelcomeEmail(trimmed, subscriber.unsubscribeToken);
        // Welcome email is single transactional-style confirmation -> stays on fast emailQueue
        await addEmailJob(trimmed, welcomeSubject, welcomeHtml);
        logger.info(`[NewsletterService] Welcome email enqueued for new subscriber: ${trimmed}`);
      } catch (err) {
        logger.warn(`[NewsletterService] Could not enqueue welcome email for ${trimmed}:`, err);
      }
    }

    return {
      email: subscriber.email,
      isActive: subscriber.isActive,
      message: isNew
        ? "Thank you for subscribing! Check your inbox for your welcome email."
        : "You are already subscribed to Store4Riders updates!",
    };
  }

  static async unsubscribe(email: string, token?: string) {
    const trimmed = (email || "").trim().toLowerCase();
    if (!trimmed) {
      throw new ValidationError("Email address is required to unsubscribe.");
    }

    const updated = await NewsletterRepository.unsubscribe(trimmed, token);
    if (token && !updated) {
      throw new ValidationError("Invalid or expired unsubscribe link.");
    }

    return {
      email: trimmed,
      unsubscribed: Boolean(updated),
      message: "You have been successfully unsubscribed from Store4Riders updates.",
    };
  }

  static async listSubscribers(
    page: number = 1,
    limit: number = 20,
    filters?: { groupId?: string; source?: string; search?: string }
  ) {
    return NewsletterRepository.getSubscribers(page, limit, filters);
  }

  // --- Queue Health ---
  static async getQueueStatus() {
    return getNewsletterQueueStatus();
  }

  // --- Groups ---
  static async listGroups() {
    return NewsletterRepository.listGroups();
  }

  static async createGroup(data: NewsletterGroupInput) {
    if (
      data.type === "segment" &&
      !NewsletterRepository.hasOrderRules(data.segmentRules) &&
      !NewsletterRepository.hasSubscriberRules(data.segmentRules)
    ) {
      throw new ValidationError(
        "Smart segment groups must specify at least one order or subscriber filter rule."
      );
    }
    return NewsletterRepository.createGroup(data);
  }

  static async updateGroup(id: string, data: Partial<NewsletterGroupInput>) {
    if (
      data.type === "segment" &&
      data.segmentRules &&
      !NewsletterRepository.hasOrderRules(data.segmentRules) &&
      !NewsletterRepository.hasSubscriberRules(data.segmentRules)
    ) {
      throw new ValidationError(
        "Smart segment groups must specify at least one order or subscriber filter rule."
      );
    }
    const updated = await NewsletterRepository.updateGroup(id, data);
    if (!updated) throw new NotFoundError("Subscriber group");
    return updated;
  }

  static async deleteGroup(id: string) {
    const deleted = await NewsletterRepository.deleteGroup(id);
    if (!deleted) throw new NotFoundError("Subscriber group");
    return { deleted: true, id };
  }

  static async addGroupMembers(groupId: string, input: NewsletterGroupMembersInput) {
    const group = await NewsletterRepository.findGroupById(groupId);
    if (!group) throw new NotFoundError("Subscriber group");
    if (group.type !== "manual") {
      throw new ValidationError("Members can only be manually added to manual groups.");
    }
    if (
      (!input.emails || input.emails.length === 0) &&
      (!input.subscriberIds || input.subscriberIds.length === 0)
    ) {
      throw new ValidationError("Provide at least one email address or subscriber ID.");
    }
    return NewsletterRepository.addMembersToGroup(groupId, input);
  }

  static async removeGroupMembers(groupId: string, input: NewsletterGroupMembersInput) {
    const group = await NewsletterRepository.findGroupById(groupId);
    if (!group) throw new NotFoundError("Subscriber group");
    return NewsletterRepository.removeMembersFromGroup(groupId, input);
  }

  // --- Segment Helpers & Audience Preview ---
  static async getSegmentOptions() {
    return NewsletterRepository.getSegmentOptions();
  }

  private static async resolveCombinedSegmentEmails(
    rules: INewsletterSegmentRules
  ): Promise<string[]> {
    const hasOrder = NewsletterRepository.hasOrderRules(rules);
    const hasSub = NewsletterRepository.hasSubscriberRules(rules);

    if (!hasOrder && !hasSub) {
      throw new ValidationError(
        "Please specify at least one segment filter (e.g., category, brand, days ago, city, or source)."
      );
    }

    if (hasOrder && !hasSub) {
      return NewsletterRepository.resolveOrderSegmentEmails(rules);
    }

    if (!hasOrder && hasSub) {
      const filter = NewsletterRepository.buildSubscriberRuleFilter(rules);
      const { SubscriberModel } = await import("./subscriber.model");
      const docs = await SubscriberModel.find(filter).select("email").lean().exec();
      return (docs as any[]).map((d) => String(d.email).toLowerCase().trim());
    }

    // Both order and subscriber rules: intersect results cleanly
    const [orderEmails, subDocs] = await Promise.all([
      NewsletterRepository.resolveOrderSegmentEmails(rules),
      (async () => {
        const filter = NewsletterRepository.buildSubscriberRuleFilter(rules);
        const { SubscriberModel } = await import("./subscriber.model");
        return SubscriberModel.find(filter).select("email").lean().exec();
      })(),
    ]);
    const subSet = new Set((subDocs as any[]).map((d) => String(d.email).toLowerCase().trim()));
    return orderEmails.filter((e) => subSet.has(e));
  }

  static async previewAudience(
    input: NewsletterAudiencePreviewInput
  ): Promise<INewsletterAudiencePreview> {
    const audienceType: NewsletterAudienceType = input.audienceType || "all";
    const batchSize = input.batchSize || DEFAULT_BATCH_SIZE;
    const batchIntervalMinutes = input.batchIntervalMinutes ?? DEFAULT_BATCH_INTERVAL_MINUTES;
    const cooldownHours = input.cooldownHours || 0;

    if (audienceType === "all") {
      const stats = await NewsletterRepository.previewSubscriberFilter({}, cooldownHours);
      const est = estimateBatchSchedule(stats.eligibleCount, batchSize, batchIntervalMinutes);
      return { ...stats, ...est };
    }

    if (audienceType === "groups") {
      const groupIds = (input.targetGroupIds || []).filter(Boolean);
      if (groupIds.length === 0) {
        throw new ValidationError("Select at least one subscriber group.");
      }
      const groups = await NewsletterRepository.findGroupsByIds(groupIds);
      if (groups.length === 0) {
        throw new ValidationError("Selected subscriber group(s) not found.");
      }

      const manualIds = groups.filter((g) => g.type === "manual").map((g) => String(g._id));
      const segmentGroups = groups.filter((g) => g.type === "segment" && g.segmentRules);

      // Fast path when targeting only manual groups (no need to load emails into RAM)
      if (segmentGroups.length === 0) {
        const stats = await NewsletterRepository.previewSubscriberFilter(
          { groupIds: { $in: manualIds } },
          cooldownHours
        );
        const est = estimateBatchSchedule(stats.eligibleCount, batchSize, batchIntervalMinutes);
        return { ...stats, ...est };
      }

      const emailSet = new Set<string>();
      if (manualIds.length > 0) {
        const { SubscriberModel } = await import("./subscriber.model");
        const manualSubs = await SubscriberModel.find({
          isActive: true,
          groupIds: { $in: manualIds },
        })
          .select("email")
          .lean()
          .exec();
        for (const s of manualSubs as any[]) emailSet.add(s.email);
      }
      for (const sg of segmentGroups) {
        const segEmails = await this.resolveCombinedSegmentEmails(sg.segmentRules);
        for (const e of segEmails) emailSet.add(e);
      }

      const evalRes = await NewsletterRepository.evaluateCandidateEmails(
        Array.from(emailSet),
        cooldownHours
      );
      const est = estimateBatchSchedule(
        evalRes.eligible.length,
        batchSize,
        batchIntervalMinutes
      );
      return {
        totalMatched: evalRes.totalMatched,
        suppressedCount: evalRes.suppressedCount,
        cooldownSkippedCount: evalRes.cooldownSkippedCount,
        eligibleCount: evalRes.eligible.length,
        sampleEmails: evalRes.eligible.slice(0, 5).map((r) => r.email),
        ...est,
      };
    }

    if (audienceType === "segment") {
      const rules = input.segmentRules || {};
      const hasOrder = NewsletterRepository.hasOrderRules(rules);
      const hasSub = NewsletterRepository.hasSubscriberRules(rules);
      if (!hasOrder && !hasSub) {
        throw new ValidationError(
          "Please select at least one smart segment filter (category, brand, days ago, city, or source)."
        );
      }

      if (!hasOrder && hasSub) {
        const filter = NewsletterRepository.buildSubscriberRuleFilter(rules);
        const stats = await NewsletterRepository.previewSubscriberFilter(filter, cooldownHours);
        const est = estimateBatchSchedule(stats.eligibleCount, batchSize, batchIntervalMinutes);
        return { ...stats, ...est };
      }

      const matchedEmails = await this.resolveCombinedSegmentEmails(rules);
      const evalRes = await NewsletterRepository.evaluateCandidateEmails(
        matchedEmails,
        cooldownHours
      );
      const est = estimateBatchSchedule(
        evalRes.eligible.length,
        batchSize,
        batchIntervalMinutes
      );
      return {
        totalMatched: evalRes.totalMatched,
        suppressedCount: evalRes.suppressedCount,
        cooldownSkippedCount: evalRes.cooldownSkippedCount,
        eligibleCount: evalRes.eligible.length,
        sampleEmails: evalRes.eligible.slice(0, 5).map((r) => r.email),
        ...est,
      };
    }

    // audienceType === "emails" (single user or selected list)
    const emails = input.targetEmails || [];
    if (emails.length === 0) {
      throw new ValidationError("Enter at least one recipient email address.");
    }
    const evalRes = await NewsletterRepository.evaluateCandidateEmails(emails, cooldownHours);
    const est = estimateBatchSchedule(
      evalRes.eligible.length,
      batchSize,
      batchIntervalMinutes
    );
    return {
      totalMatched: evalRes.totalMatched,
      suppressedCount: evalRes.suppressedCount,
      cooldownSkippedCount: evalRes.cooldownSkippedCount,
      eligibleCount: evalRes.eligible.length,
      sampleEmails: evalRes.eligible.slice(0, 5).map((r) => r.email),
      ...est,
    };
  }

  // --- Templates ---
  static async listTemplates() {
    const count = await NewsletterRepository.countTemplates();
    if (count === 0) {
      for (const tpl of DEFAULT_STARTER_TEMPLATES) {
        await NewsletterRepository.createTemplate(tpl);
      }
      return NewsletterRepository.listTemplates();
    }

    const existing = await NewsletterRepository.listTemplates();
    const existingNames = new Set(existing.map((e: any) => e.name));
    let changed = false;
    for (const tpl of DEFAULT_STARTER_TEMPLATES) {
      if (!existingNames.has(tpl.name)) {
        await NewsletterRepository.createTemplate(tpl);
        changed = true;
      } else {
        const match = existing.find(
          (e: any) => e.isDefault && e.name === tpl.name && String(e.bodyHtml || "").length < 220
        );
        if (match?._id) {
          await NewsletterRepository.updateTemplate(String(match._id), tpl);
          changed = true;
        }
      }
    }
    return changed ? NewsletterRepository.listTemplates() : existing;
  }

  static async createTemplate(data: NewsletterTemplateInput) {
    return NewsletterRepository.createTemplate(data);
  }

  static async updateTemplate(id: string, data: Partial<NewsletterTemplateInput>) {
    const updated = await NewsletterRepository.updateTemplate(id, data);
    if (!updated) throw new NotFoundError("Newsletter template");
    return updated;
  }

  static async deleteTemplate(id: string) {
    const deleted = await NewsletterRepository.deleteTemplate(id);
    if (!deleted) throw new NotFoundError("Newsletter template");
    return { deleted: true, id };
  }

  // --- Campaigns ---
  static async listCampaigns(page: number = 1, limit: number = 20) {
    return NewsletterRepository.listCampaigns(page, limit);
  }

  static async getCampaignDetails(id: string) {
    const campaign = await NewsletterRepository.findCampaignById(id);
    if (!campaign) throw new NotFoundError("Newsletter campaign");
    const [recipientCounts, failedRecipients] = await Promise.all([
      NewsletterRepository.countRecipientsByStatus(String(campaign._id)),
      NewsletterRepository.getCampaignFailedRecipients(String(campaign._id), 50),
    ]);
    return { ...campaign, recipientCounts, failedRecipients };
  }

  /**
   * Materializes the campaign recipient snapshot idempotently (supports all 4 audience types).
   */
  private static async materializeCampaignSnapshot(campaign: any): Promise<number> {
    const campaignId = String(campaign._id);
    const audienceType: NewsletterAudienceType = campaign.audienceType || "all";
    const cooldownHours = Number(campaign.cooldownHours || 0);

    if (audienceType === "all") {
      return NewsletterRepository.materializeSubscriberRecipients(campaignId, {}, cooldownHours);
    }

    if (audienceType === "groups") {
      const groupIds = (campaign.targetGroupIds || []).filter(Boolean);
      const groups = await NewsletterRepository.findGroupsByIds(groupIds);
      const manualIds = groups.filter((g) => g.type === "manual").map((g) => String(g._id));
      const segmentGroups = groups.filter((g) => g.type === "segment" && g.segmentRules);

      let total = 0;
      if (manualIds.length > 0) {
        total += await NewsletterRepository.materializeSubscriberRecipients(
          campaignId,
          { groupIds: { $in: manualIds } },
          cooldownHours
        );
      }
      for (const sg of segmentGroups) {
        const emails = await this.resolveCombinedSegmentEmails(sg.segmentRules);
        const evaluated = await NewsletterRepository.evaluateCandidateEmails(emails, cooldownHours);
        total += await NewsletterRepository.bulkInsertRecipients(campaignId, evaluated.eligible);
      }
      return total;
    }

    if (audienceType === "segment") {
      const rules: INewsletterSegmentRules = campaign.segmentRules || {};
      const hasOrder = NewsletterRepository.hasOrderRules(rules);
      const hasSub = NewsletterRepository.hasSubscriberRules(rules);
      if (!hasOrder && hasSub) {
        const filter = NewsletterRepository.buildSubscriberRuleFilter(rules);
        return NewsletterRepository.materializeSubscriberRecipients(
          campaignId,
          filter,
          cooldownHours
        );
      }
      const emails = await this.resolveCombinedSegmentEmails(rules);
      const evaluated = await NewsletterRepository.evaluateCandidateEmails(emails, cooldownHours);
      return NewsletterRepository.bulkInsertRecipients(campaignId, evaluated.eligible);
    }

    // audienceType === "emails"
    const evaluated = await NewsletterRepository.evaluateCandidateEmails(
      campaign.targetEmails || [],
      cooldownHours
    );
    return NewsletterRepository.bulkInsertRecipients(campaignId, evaluated.eligible);
  }

  /**
   * Dispatches at most ONE staggered batch for a campaign onto `newsletterQueue`.
   * NEVER falls back to direct AWS SES inside the API process.
   */
  static async dispatchNextBatch(campaign: any): Promise<{
    dispatched: number;
    deferred: boolean;
    completed: boolean;
    queueUnavailable?: boolean;
  }> {
    const campaignId = String(campaign._id);
    if (["paused", "cancelled", "completed", "failed"].includes(campaign.status)) {
      return { dispatched: 0, deferred: false, completed: campaign.status === "completed" };
    }

    const now = new Date();
    const batchSize = Math.max(1, Number(campaign.batchSize || DEFAULT_BATCH_SIZE));
    const batchIntervalMinutes = Math.max(
      0,
      Number(campaign.batchIntervalMinutes ?? DEFAULT_BATCH_INTERVAL_MINUTES)
    );

    // Acquire atomic dispatch lease so worker.ts, /cron/send-newsletters, and inline Batch #1
    // can never double-dispatch the same campaign concurrently.
    const gotLease = await NewsletterRepository.acquireDispatchLease(campaignId, 60_000);
    if (!gotLease) {
      return { dispatched: 0, deferred: true, completed: false };
    }

    try {
      // Respect optional IST daytime send window
      const allowedTime = getNextAllowedSendTime(
        now,
        campaign.sendWindowEnabled,
        campaign.sendWindowStartHour,
        campaign.sendWindowEndHour
      );
      if (allowedTime.getTime() > now.getTime()) {
        await NewsletterRepository.updateCampaignFields(campaignId, {
          nextBatchAt: allowedTime,
        });
        invalidateNewsletterCampaignCache(campaignId);
        return { dispatched: 0, deferred: true, completed: false };
      }

      // Ensure recipient snapshot exists (idempotent)
      let recipientCount = Number(campaign.recipientCount || 0);
      if (!campaign.snapshotComplete) {
        const inserted = await this.materializeCampaignSnapshot(campaign);
        const counts = await NewsletterRepository.countRecipientsByStatus(campaignId);
        const totalSnapshot =
          counts.pending + counts.queued + counts.sent + counts.failed + counts.skipped;
        recipientCount = totalSnapshot || inserted;

        if (recipientCount === 0) {
          await NewsletterRepository.updateCampaignFields(campaignId, {
            snapshotComplete: true,
            recipientCount: 0,
            batchesTotal: 0,
            status: "failed",
            lastError: "No eligible recipients found when campaign started.",
            completedAt: new Date(),
          });
          invalidateNewsletterCampaignCache(campaignId);
          return { dispatched: 0, deferred: false, completed: false };
        }

        const batchesTotal = Math.ceil(recipientCount / batchSize);
        await NewsletterRepository.updateCampaignFields(campaignId, {
          snapshotComplete: true,
          recipientCount,
          batchesTotal,
          status: "sending",
          startedAt: campaign.startedAt || now,
        });
        invalidateNewsletterCampaignCache(campaignId);
      }

      // Claim next pending batch
      const batch = await NewsletterRepository.claimNextPendingBatch(campaignId, batchSize);
      if (batch.length === 0) {
        const counts = await NewsletterRepository.countRecipientsByStatus(campaignId);
        if (counts.queued === 0) {
          const finalStatus = counts.sent === 0 && counts.failed > 0 ? "failed" : "completed";
          await NewsletterRepository.updateCampaignFields(campaignId, {
            status: finalStatus,
            completedAt: new Date(),
            nextBatchAt: undefined,
            sentCount: counts.sent,
            failedCount: counts.failed,
            skippedCount: counts.skipped,
          });
          invalidateNewsletterCampaignCache(campaignId);
          return { dispatched: 0, deferred: false, completed: finalStatus === "completed" };
        }
        return { dispatched: 0, deferred: false, completed: false };
      }

      // Enqueue ONLY this batch onto dedicated newsletterQueue
      const jobs = batch.map((r) => ({
        campaignId,
        recipientId: String(r._id),
        email: r.email,
        unsubscribeToken: r.unsubscribeToken,
        claimSeq: r.claimSeq ?? 1,
      }));
      const queueRes = await addNewsletterBatchJobs(jobs);

      if (queueRes.unavailable) {
        // Revert claimed recipients cleanly so nothing is lost when worker/Redis recovers
        await NewsletterRepository.revertQueuedRecipientsToPending(batch.map((r) => r._id));
        await NewsletterRepository.updateCampaignFields(campaignId, {
          status: "queued",
          lastError: queueRes.reason || "Newsletter worker unavailable",
          nextBatchAt: new Date(Date.now() + 60_000),
        });
        invalidateNewsletterCampaignCache(campaignId);
        logger.warn(
          `[NewsletterService] Deferred batch for campaign ${campaignId}: ${queueRes.reason}`
        );
        return { dispatched: 0, deferred: true, completed: false, queueUnavailable: true };
      }

      const nextCandidate = new Date(Date.now() + batchIntervalMinutes * 60_000);
      const nextBatchAt = getNextAllowedSendTime(
        nextCandidate,
        campaign.sendWindowEnabled,
        campaign.sendWindowStartHour,
        campaign.sendWindowEndHour
      );

      const newDispatched = Number(campaign.batchesDispatched || 0) + 1;
      const newQueued = Number(campaign.queuedCount || 0) + batch.length;

      await NewsletterRepository.updateCampaignFields(campaignId, {
        status: "sending",
        batchesDispatched: newDispatched,
        queuedCount: newQueued,
        nextBatchAt,
        lastError: undefined,
        startedAt: campaign.startedAt || now,
      });
      invalidateNewsletterCampaignCache(campaignId);

      logger.info(
        `[NewsletterService] Campaign ${campaignId} dispatched batch #${newDispatched} (${batch.length} emails). Next batch at ${nextBatchAt.toISOString()}`
      );

      return { dispatched: batch.length, deferred: false, completed: false };
    } finally {
      await NewsletterRepository.releaseDispatchLease(campaignId);
    }
  }

  static async sendCampaign(input: SendNewsletterCampaignInput, adminUserId?: string) {
    const testEmail = (input.testEmail || "").trim().toLowerCase();
    const subject = EmailSubjects.newsletterCampaign(input.subject);

    // Single QA test email stays immediate via fast emailQueue (unchanged)
    if (testEmail) {
      const html = renderNewsletterCampaignEmail({
        email: testEmail,
        category: input.category,
        headline: input.headline,
        bodyHtml: input.bodyHtml,
        ctaText: input.ctaText,
        ctaUrl: input.ctaUrl,
        badgeText: input.badgeText,
        accentColor: input.accentColor,
        heroImageUrl: input.heroImageUrl,
        promoCode: input.promoCode,
      });
      await addEmailJob(testEmail, `[TEST] ${subject}`, html);
      logger.info(`[NewsletterService] Test campaign email sent to ${testEmail}`);
      return {
        isTest: true,
        recipientCount: 1,
        sentCount: 1,
        failedCount: 0,
        status: "completed" as const,
      };
    }

    const audienceType: NewsletterAudienceType = input.audienceType || "all";
    const batchSize = Math.max(1, Math.min(2000, Number(input.batchSize || DEFAULT_BATCH_SIZE)));
    const batchIntervalMinutes = Math.max(
      0,
      Math.min(1440, Number(input.batchIntervalMinutes ?? DEFAULT_BATCH_INTERVAL_MINUTES))
    );
    const cooldownHours = Math.max(0, Math.min(720, Number(input.cooldownHours || 0)));
    const sendWindowEnabled = Boolean(input.sendWindowEnabled);
    const sendWindowStartHour = input.sendWindowStartHour ?? 9;
    const sendWindowEndHour = input.sendWindowEndHour ?? 21;

    // Validate audience & compute exact eligible count upfront
    const preview = await this.previewAudience({
      audienceType,
      targetGroupIds: input.targetGroupIds || [],
      segmentRules: input.segmentRules,
      targetEmails: input.targetEmails || [],
      batchSize,
      batchIntervalMinutes,
      cooldownHours,
    });

    if (preview.eligibleCount === 0) {
      const reason =
        preview.totalMatched === 0
          ? "No active subscribers or matching buyers found for this audience."
          : `All ${preview.totalMatched} matched recipient(s) are suppressed or within the ${cooldownHours}h cooldown window.`;
      throw new ValidationError(reason);
    }

    const rawScheduledAt = (input.scheduledAt || "").trim();
    if (rawScheduledAt) {
      const scheduledDate = new Date(rawScheduledAt);
      if (Number.isNaN(scheduledDate.getTime())) {
        throw new ValidationError("Invalid schedule date/time.");
      }
      if (scheduledDate.getTime() <= Date.now()) {
        throw new ValidationError("Scheduled date/time must be in the future.");
      }

      const scheduledCampaign = await NewsletterRepository.createCampaign({
        subject: input.subject,
        templateId: input.templateId || undefined,
        category: input.category,
        headline: input.headline,
        bodyHtml: input.bodyHtml,
        ctaText: input.ctaText,
        ctaUrl: input.ctaUrl,
        badgeText: input.badgeText,
        accentColor: input.accentColor,
        heroImageUrl: input.heroImageUrl,
        promoCode: input.promoCode,
        audienceType,
        targetGroupIds: input.targetGroupIds || [],
        segmentRules: input.segmentRules,
        targetEmails: (input.targetEmails || []).map((e) => e.toLowerCase().trim()),
        batchSize,
        batchIntervalMinutes,
        cooldownHours,
        sendWindowEnabled,
        sendWindowStartHour,
        sendWindowEndHour,
        recipientCount: preview.eligibleCount,
        batchesTotal: preview.estimatedBatches,
        status: "scheduled",
        scheduledAt: scheduledDate,
        nextBatchAt: scheduledDate,
        snapshotComplete: false,
        sentBy: adminUserId,
      });

      logger.info(
        `[NewsletterService] Campaign ${scheduledCampaign._id} scheduled for ${scheduledDate.toISOString()} (${preview.eligibleCount} recipients, ${preview.estimatedBatches} batches)`
      );
      return scheduledCampaign;
    }

    const nextBatchAt = getNextAllowedSendTime(
      new Date(),
      sendWindowEnabled,
      sendWindowStartHour,
      sendWindowEndHour
    );

    const campaign = await NewsletterRepository.createCampaign({
      subject: input.subject,
      templateId: input.templateId || undefined,
      category: input.category,
      headline: input.headline,
      bodyHtml: input.bodyHtml,
      ctaText: input.ctaText,
      ctaUrl: input.ctaUrl,
      badgeText: input.badgeText,
      accentColor: input.accentColor,
      heroImageUrl: input.heroImageUrl,
      promoCode: input.promoCode,
      audienceType,
      targetGroupIds: input.targetGroupIds || [],
      segmentRules: input.segmentRules,
      targetEmails: (input.targetEmails || []).map((e) => e.toLowerCase().trim()),
      batchSize,
      batchIntervalMinutes,
      cooldownHours,
      sendWindowEnabled,
      sendWindowStartHour,
      sendWindowEndHour,
      recipientCount: preview.eligibleCount,
      batchesTotal: preview.estimatedBatches,
      status: "queued",
      nextBatchAt,
      snapshotComplete: false,
      sentBy: adminUserId,
    });

    // For audiences <= 5,000, materialize & dispatch Batch #1 right away if inside send window.
    // For huge audiences (> 5,000), return immediately and let the worker tick handle snapshot + batches.
    if (
      preview.eligibleCount <= INLINE_MATERIALIZE_LIMIT &&
      nextBatchAt.getTime() <= Date.now()
    ) {
      await this.dispatchNextBatch(campaign);
      const refreshed = await NewsletterRepository.findCampaignById(String(campaign._id));
      return refreshed || campaign;
    }

    return campaign;
  }

  static async pauseCampaign(id: string) {
    const paused = await NewsletterRepository.pauseCampaign(id);
    if (!paused) {
      throw new ValidationError("Only queued or sending campaigns can be paused.");
    }
    invalidateNewsletterCampaignCache(id);
    return paused;
  }

  static async resumeCampaign(id: string) {
    const resumed = await NewsletterRepository.resumeCampaign(id, new Date());
    if (!resumed) {
      throw new ValidationError("Only paused campaigns can be resumed.");
    }
    invalidateNewsletterCampaignCache(id);
    return resumed;
  }

  static async cancelScheduledCampaign(id: string) {
    const cancelled = await NewsletterRepository.cancelScheduledCampaign(id);
    if (!cancelled) {
      throw new ValidationError("Campaign not found or is already finished/cancelled.");
    }
    const skipped = await NewsletterRepository.cancelRemainingRecipients(id);
    if (skipped > 0) {
      await NewsletterRepository.updateCampaignFields(id, {
        skippedCount: (cancelled.skippedCount || 0) + skipped,
      });
    }
    invalidateNewsletterCampaignCache(id);
    return { ...cancelled, skippedCount: (cancelled.skippedCount || 0) + skipped };
  }

  static async retryFailedCampaign(id: string) {
    const campaign = await NewsletterRepository.findCampaignById(id);
    if (!campaign) throw new NotFoundError("Newsletter campaign");
    if (campaign.status === "sending" || campaign.status === "scheduled") {
      throw new ValidationError("Wait until the campaign pauses or finishes before retrying failed emails.");
    }
    const requeued = await NewsletterRepository.requeueFailedRecipients(id);
    if (requeued === 0) {
      throw new ValidationError("No failed recipients found to retry for this campaign.");
    }
    const updated = await NewsletterRepository.updateCampaignFields(id, {
      status: "sending",
      failedCount: 0,
      nextBatchAt: new Date(),
      lastError: undefined,
      completedAt: undefined,
    });
    invalidateNewsletterCampaignCache(id);
    return { ...updated, requeuedCount: requeued };
  }

  /**
   * Worker & cron tick entrypoint (backwards-compatible return shape `{ processed }`).
   * Claims due scheduled campaigns AND dispatches the next staggered batch for active campaigns.
   */
  static async processScheduledCampaigns() {
    const now = new Date();
    const dueScheduled = await NewsletterRepository.claimDueScheduledCampaigns(now);
    const dueActive = await NewsletterRepository.findDueActiveCampaigns(now, 10);

    // Deduplicate in case a newly claimed scheduled campaign also shows in dueActive
    const seen = new Set<string>();
    const toProcess: any[] = [];
    for (const c of [...dueScheduled, ...dueActive]) {
      const id = String(c._id);
      if (seen.has(id)) continue;
      seen.add(id);
      toProcess.push(c);
    }

    let processed = 0;
    let batchesDispatched = 0;

    for (const camp of toProcess) {
      try {
        const res = await this.dispatchNextBatch(camp);
        if (res.dispatched > 0) batchesDispatched += 1;
        processed += 1;
      } catch (err: any) {
        logger.error(
          `[NewsletterService] Failed processing campaign ${camp._id}: ${err?.message || err}`
        );
        await NewsletterRepository.updateCampaignFields(String(camp._id), {
          lastError: String(err?.message || "Dispatch error").slice(0, 300),
          nextBatchAt: new Date(Date.now() + 2 * 60_000),
        }).catch(() => {});
      }
    }

    return { processed, batchesDispatched };
  }

  /**
   * Automatically notifies active subscribers who signed up via `/guides` (`source: "guides"`)
   * when a new Guide article is first published.
   * Routed through the dedicated staggered `newsletterQueue` so it never delays OTPs/orders.
   */
  static async sendNewGuideAlert(post: {
    title: string;
    slug: string;
    excerpt?: string;
    featuredImage?: string;
    categoryName?: string;
  }): Promise<number> {
    const safeTitle = post.title.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const safeExcerpt = (post.excerpt || "A new motorcycle riding guide is now live on Store4Riders.")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const bodyHtml = `
      <p>Hey Rider,</p>
      <p>We just published a new guide${post.categoryName ? ` in <strong>${post.categoryName.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</strong>` : ""}:</p>
      <p style="font-size:15px;font-weight:700;color:#0f172a;margin:8px 0;">${safeTitle}</p>
      <p>${safeExcerpt}</p>
    `.trim();

    try {
      const campaign = await this.sendCampaign({
        category: "guide",
        subject: `New Rider Guide: ${post.title}`,
        headline: post.title,
        bodyHtml,
        ctaText: "Read Full Guide",
        ctaUrl: `/guides/post/${post.slug}`,
        badgeText: post.categoryName || "NEW RIDER GUIDE",
        accentColor: "#1D4ED8",
        heroImageUrl: post.featuredImage || "",
        promoCode: "",
        audienceType: "segment",
        targetGroupIds: [],
        segmentRules: { sources: ["guides"] },
        targetEmails: [],
        batchSize: 500,
        batchIntervalMinutes: 15,
        cooldownHours: 0,
        sendWindowEnabled: false,
        sendWindowStartHour: 9,
        sendWindowEndHour: 21,
      });
      const count = Number((campaign as any)?.recipientCount || 0);
      logger.info(`[NewsletterService] Scheduled guide alert campaign ("${post.slug}") for ${count} guides subscribers.`);
      return count;
    } catch (err: any) {
      // No guides subscribers (or all suppressed/cooldown) is completely normal
      const msg = String(err?.message || "");
      if (msg.includes("No active subscribers") || msg.includes("suppressed")) {
        return 0;
      }
      logger.warn(`[NewsletterService] Failed to schedule guide alert ("${post.slug}"): ${err?.message || err}`);
      return 0;
    }
  }
}
