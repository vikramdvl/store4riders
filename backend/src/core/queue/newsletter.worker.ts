import { Worker, Job } from "bullmq";
import mongoose from "mongoose";
import { sendEmail, getEmailAuthConfig, extractDomain, getOrganizationalDomain } from "../email/ses";
import { renderNewsletterCampaignEmail, EmailSubjects } from "../email/emailTemplates";
import { logger } from "../utils/logger";
import { connectToDatabase } from "../database/connection";
import { createWorkerRedisConnection } from "./redis-connection";
import { getNewsletterWorkerLimits, type NewsletterJobData } from "./newsletter.queue";

const { concurrency: NEWSLETTER_CONCURRENCY, maxPerSec: NEWSLETTER_MAX_PER_SEC } =
  getNewsletterWorkerLimits();

function formatNewsletterDeliveryError(err: unknown): string {
  const raw = String((err as any)?.message || err || "Email delivery failed").trim();
  const lower = raw.toLowerCase();
  if (lower.includes("daily message quota") || lower.includes("daily sending quota")) {
    return "AWS SES daily sending quota reached. Pause and resume after quota resets or request a higher SES limit.";
  }
  if (lower.includes("maximum sending rate") || lower.includes("throttl")) {
    return "AWS SES rate limit hit (Throttling). Lower NEWSLETTER_MAX_PER_SEC so OTP & order emails keep headroom.";
  }
  if (lower.includes("credentials are not configured")) {
    return "AWS SES credentials are missing on the worker server. Check SES_ACCESS_KEY_ID / SES_SECRET_ACCESS_KEY.";
  }
  if (lower.includes("not verified") || lower.includes("sandbox")) {
    return "Sender or recipient email is not verified in AWS SES (check SES sandbox / verified identity).";
  }
  if (lower.includes("invalid") && lower.includes("address")) {
    return "Recipient email address was rejected as invalid by AWS SES.";
  }
  if (lower.includes("timeout") || lower.includes("econnreset") || lower.includes("enotfound")) {
    return "Temporary network timeout while contacting AWS SES. Use Retry Failed after connectivity stabilizes.";
  }
  return raw.slice(0, 280);
}

interface CachedCampaign {
  fetchedAt: number;
  data: any | null;
}

const CAMPAIGN_CACHE_TTL_MS = 5000;
const campaignCache = new Map<string, CachedCampaign>();

export function invalidateNewsletterCampaignCache(campaignId: string): void {
  campaignCache.delete(campaignId);
}

async function getCachedCampaign(campaignId: string): Promise<any | null> {
  const cached = campaignCache.get(campaignId);
  if (cached && Date.now() - cached.fetchedAt < CAMPAIGN_CACHE_TTL_MS) {
    return cached.data;
  }
  const { NewsletterCampaignModel } = await import(
    "../../modules/newsletter/subscriber.model"
  );
  const doc = await NewsletterCampaignModel.findById(campaignId).lean().exec();
  campaignCache.set(campaignId, { fetchedAt: Date.now(), data: doc });
  // Keep memory bounded if many historical campaigns are processed
  if (campaignCache.size > 100) {
    const oldestKey = campaignCache.keys().next().value;
    if (oldestKey) campaignCache.delete(oldestKey);
  }
  return doc;
}

async function maybeFinalizeCampaign(campaignId: string): Promise<void> {
  const { NewsletterCampaignModel, NewsletterCampaignRecipientModel } = await import(
    "../../modules/newsletter/subscriber.model"
  );

    const campaign = (await NewsletterCampaignModel.findById(campaignId)
      .select("status snapshotComplete recipientCount sentCount failedCount skippedCount")
      .lean()
      .exec()) as any;
  if (!campaign || campaign.status !== "sending" || !campaign.snapshotComplete) return;

  const processed =
    (campaign.sentCount || 0) + (campaign.failedCount || 0) + (campaign.skippedCount || 0);
  if (processed < (campaign.recipientCount || 0)) return;

  const remaining = await NewsletterCampaignRecipientModel.countDocuments({
    campaignId,
    status: { $in: ["pending", "queued"] },
  }).exec();
  if (remaining > 0) return;

  const finalStatus =
    (campaign.sentCount || 0) === 0 && (campaign.failedCount || 0) > 0
      ? "failed"
      : "completed";

  await NewsletterCampaignModel.updateOne(
    { _id: campaignId, status: "sending" },
    {
      $set: {
        status: finalStatus,
        completedAt: new Date(),
        nextBatchAt: undefined,
      },
    }
  ).exec();
  campaignCache.delete(campaignId);
  logger.info(
    `[NewsletterWorker] Campaign ${campaignId} finalized with status=${finalStatus} (sent=${campaign.sentCount}, failed=${campaign.failedCount}, skipped=${campaign.skippedCount})`
  );
}

/**
 * Builds strict RFC 8058 one-click unsubscribe headers plus bulk deliverability headers.
 * - Uses ONLY the backend API POST endpoint normalized to `/api/v1/newsletter/unsubscribe`
 *   (NEVER falls back to the Next.js HTML page, which rejects POST with 405).
 * - Emits `List-Unsubscribe-Post: List-Unsubscribe=One-Click` ONLY for `https://` URLs (RFC 8058 §3.1).
 * - Includes optional `mailto:` fallback alongside the HTTPS URI.
 */
export function buildOneClickUnsubscribeHeaders(
  email: string,
  unsubscribeToken?: string,
  campaignId?: string
): Record<string, string> | undefined {
  const { fromDomain, replyTo, unsubscribeMailto } = getEmailAuthConfig();
  const headers: Record<string, string> = {
    "Precedence": "bulk",
  };

  if (campaignId && fromDomain) {
    const safeCampaign = String(campaignId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "campaign";
    headers["Feedback-ID"] = `${safeCampaign}:newsletter:store4riders:${fromDomain}`;
  }

  const parts: string[] = [];
  let hasHttpsOneClick = false;

  if (unsubscribeToken) {
    const rawApiBase = (
      process.env.API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      ""
    )
      .trim()
      .replace(/\/+$/, "");

    if (rawApiBase) {
      // Ensure endpoint always includes `/api/v1/newsletter/unsubscribe` without duplicating `/api/v1`
      const normalizedBase = /\/api\/v\d+$/i.test(rawApiBase)
        ? rawApiBase
        : /\/api$/i.test(rawApiBase)
          ? `${rawApiBase}/v1`
          : `${rawApiBase}/api/v1`;
      const apiUnsubUrl = `${normalizedBase}/newsletter/unsubscribe?email=${encodeURIComponent(email)}&token=${encodeURIComponent(unsubscribeToken)}`;

      if (apiUnsubUrl.startsWith("https://")) {
        parts.push(`<${apiUnsubUrl}>`);
        hasHttpsOneClick = true;
      } else if (apiUnsubUrl.startsWith("http://")) {
        // RFC 8058 forbids List-Unsubscribe-Post over plain HTTP
        parts.push(`<${apiUnsubUrl}>`);
      }
    }
  }

  const mailtoAddr = unsubscribeMailto || replyTo;
  if (mailtoAddr && mailtoAddr.includes("@")) {
    const cleanMailto = mailtoAddr.includes("<")
      ? (mailtoAddr.match(/<([^>]+)>/)?.[1] || mailtoAddr).trim()
      : mailtoAddr.trim();
    parts.push(`<mailto:${cleanMailto}?subject=Unsubscribe>`);
  }

  if (parts.length > 0) {
    headers["List-Unsubscribe"] = parts.join(", ");
    if (hasHttpsOneClick) {
      headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    }
  }

  return Object.keys(headers).length > 0 ? headers : undefined;
}

export function getNewsletterComplianceReport() {
  const { fromEmail, fromDomain, replyTo, returnPath, configurationSetName, unsubscribeMailto } =
    getEmailAuthConfig();
  const rawApiBase = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const apiDomain = extractDomain(rawApiBase);
  const fromOrgDomain = getOrganizationalDomain(fromDomain);
  const apiOrgDomain = getOrganizationalDomain(apiDomain);
  const apiUsesHttps = rawApiBase.startsWith("https://");
  const unsubscribeDomainAligned = Boolean(fromOrgDomain && apiOrgDomain && fromOrgDomain === apiOrgDomain);
  const replyToDomainAligned = replyTo
    ? getOrganizationalDomain(extractDomain(replyTo)) === fromOrgDomain
    : false;
  const returnPathDomainAligned = returnPath
    ? getOrganizationalDomain(extractDomain(returnPath)) === fromOrgDomain
    : false;

  return {
    fromEmail,
    fromDomain,
    apiBaseConfigured: Boolean(rawApiBase),
    apiUsesHttps,
    oneClickReady: apiUsesHttps && Boolean(rawApiBase),
    unsubscribeDomainAligned,
    hasReplyTo: Boolean(replyTo),
    replyToDomainAligned,
    hasReturnPath: Boolean(returnPath),
    returnPathDomainAligned,
    hasConfigurationSet: Boolean(configurationSetName),
    hasUnsubscribeMailto: Boolean(unsubscribeMailto || replyTo),
  };
}

/**
 * Dedicated BullMQ worker for bulk newsletter campaigns.
 * Uses its own Redis connection and conservative AWS SES rate limiter so
 * transactional emails on `emailQueue` (OTPs, orders, shipping, invoices)
 * always remain fast and unaffected.
 */
export const newsletterWorker = new Worker<NewsletterJobData>(
  "newsletterQueue",
  async (job: Job<NewsletterJobData>) => {
    const { campaignId, recipientId, email, unsubscribeToken } = job.data;

    if (mongoose.connection?.readyState !== 1) {
      await connectToDatabase();
    }

    const {
      NewsletterCampaignModel,
      NewsletterCampaignRecipientModel,
      SubscriberModel,
    } = await import("../../modules/newsletter/subscriber.model");

    // 1. Check live campaign status (paused / cancelled stops immediately)
    const campaign = await getCachedCampaign(campaignId);
    if (!campaign) {
      await NewsletterCampaignRecipientModel.updateOne(
        { _id: recipientId },
        { $set: { status: "skipped", skipReason: "campaign_missing" } }
      ).exec();
      return;
    }

    if (campaign.status === "paused") {
      await NewsletterCampaignRecipientModel.updateOne(
        { _id: recipientId, status: "queued" },
        { $set: { status: "pending" }, $unset: { queuedAt: 1 } }
      ).exec();
      return;
    }

    if (campaign.status === "cancelled") {
      const res = await NewsletterCampaignRecipientModel.updateOne(
        { _id: recipientId, status: { $in: ["pending", "queued"] } },
        { $set: { status: "skipped", skipReason: "campaign_cancelled" } }
      ).exec();
      if (res.modifiedCount > 0) {
        await NewsletterCampaignModel.updateOne(
          { _id: campaignId },
          { $inc: { skippedCount: 1 } }
        ).exec();
      }
      return;
    }

    // 2. Skip if recipient was already processed (strict idempotency)
    const recipient = (await NewsletterCampaignRecipientModel.findById(recipientId)
      .select("status email unsubscribeToken")
      .lean()
      .exec()) as any;
    if (!recipient || recipient.status === "sent" || recipient.status === "skipped") {
      return;
    }

    // 3. Re-check live unsubscribe / suppression right before sending
    const subDoc = (await SubscriberModel.findOne({ email: email.toLowerCase().trim() })
      .select("isActive suppressedAt suppressionReason unsubscribeToken")
      .lean()
      .exec()) as any;

    if (subDoc && (subDoc.isActive === false || subDoc.suppressedAt)) {
      const reason = subDoc.suppressedAt
        ? subDoc.suppressionReason || "suppressed"
        : "unsubscribed";
      await NewsletterCampaignRecipientModel.updateOne(
        { _id: recipientId },
        { $set: { status: "skipped", skipReason: reason } }
      ).exec();
      await NewsletterCampaignModel.updateOne(
        { _id: campaignId },
        { $inc: { skippedCount: 1 } }
      ).exec();
      await maybeFinalizeCampaign(campaignId);
      return;
    }

    const { createSignedUnsubscribeToken } = await import(
      "../../modules/newsletter/newsletter.repository"
    );
    const effectiveToken =
      unsubscribeToken ||
      recipient.unsubscribeToken ||
      subDoc?.unsubscribeToken ||
      createSignedUnsubscribeToken(email);

    // 4. Render email in worker (keeps Redis job payloads ultra-slim)
    const subject = EmailSubjects.newsletterCampaign(campaign.subject);
    const html = renderNewsletterCampaignEmail({
      email,
      unsubscribeToken: effectiveToken,
      category: campaign.category,
      headline: campaign.headline,
      bodyHtml: campaign.bodyHtml,
      ctaText: campaign.ctaText,
      ctaUrl: campaign.ctaUrl,
      badgeText: campaign.badgeText,
      accentColor: campaign.accentColor,
      heroImageUrl: campaign.heroImageUrl,
      promoCode: campaign.promoCode,
    });

    const headers = buildOneClickUnsubscribeHeaders(email, effectiveToken, campaignId);

    // 5. Track attempt and send via AWS SES
    await NewsletterCampaignRecipientModel.updateOne(
      { _id: recipientId },
      { $inc: { attempts: 1 } }
    ).exec();

    await sendEmail(email, subject, html, undefined, headers ? { headers } : undefined);

    // 6. Mark recipient sent, stamp cooldown timestamp, increment campaign sentCount
    const now = new Date();
    const updateRes = await NewsletterCampaignRecipientModel.updateOne(
      { _id: recipientId, status: { $ne: "sent" } },
      { $set: { status: "sent", sentAt: now }, $unset: { error: 1 } }
    ).exec();

    if (updateRes.modifiedCount > 0) {
      await Promise.all([
        NewsletterCampaignModel.updateOne(
          { _id: campaignId },
          { $inc: { sentCount: 1 }, $set: { sentAt: now } }
        ).exec(),
        SubscriberModel.updateOne(
          { email: email.toLowerCase().trim() },
          { $set: { lastCampaignSentAt: now, lastCampaignId: campaignId } }
        )
          .exec()
          .catch(() => {}),
      ]);
    }

    await maybeFinalizeCampaign(campaignId);
  },
  {
    connection: createWorkerRedisConnection("newsletterWorker"),
    concurrency: NEWSLETTER_CONCURRENCY,
    limiter: {
      max: NEWSLETTER_MAX_PER_SEC,
      duration: 1000,
    },
  }
);

newsletterWorker.on("failed", async (job: Job<NewsletterJobData> | undefined, err: Error) => {
  logger.error(`[NewsletterWorker] Job ${job?.id} failed: ${err.message}`);
  if (!job) return;
  const maxAttempts = Number(job.opts?.attempts || 1);
  if (job.attemptsMade < maxAttempts) return;

  try {
    if (mongoose.connection?.readyState !== 1) {
      await connectToDatabase();
    }
    const { NewsletterCampaignModel, NewsletterCampaignRecipientModel } = await import(
      "../../modules/newsletter/subscriber.model"
    );
    const { campaignId, recipientId } = job.data;
    const cleanErr = formatNewsletterDeliveryError(err);

    const res = await NewsletterCampaignRecipientModel.updateOne(
      { _id: recipientId, status: { $nin: ["sent", "failed", "skipped"] } },
      { $set: { status: "failed", failedAt: new Date(), error: cleanErr } }
    ).exec();

    if (res.modifiedCount > 0) {
      await NewsletterCampaignModel.updateOne(
        { _id: campaignId },
        { $inc: { failedCount: 1 }, $set: { lastError: cleanErr } }
      ).exec();
    }

    await maybeFinalizeCampaign(campaignId);
  } catch (persistErr: any) {
    logger.warn(
      `[NewsletterWorker] Failed to record terminal failure for job ${job.id}: ${persistErr?.message || persistErr}`
    );
  }
});

newsletterWorker.on("error", (err: Error) => {
  logger.error(`[NewsletterWorker] Worker error: ${err?.message || err}`);
});
