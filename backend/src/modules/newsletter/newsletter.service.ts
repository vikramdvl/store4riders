import { NewsletterRepository } from "./newsletter.repository";
import { NotFoundError, ValidationError } from "../../core/errors/AppError";
import { addEmailJob } from "../../core/queue/email.queue";
import {
  renderNewsletterWelcomeEmail,
  renderNewsletterCampaignEmail,
  EmailSubjects,
} from "../../core/email/emailTemplates";
import { logger } from "../../core/utils/logger";
import { assertDeliverableEmail } from "../../core/utils/emailValidator";
import type {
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

const BROADCAST_BATCH_SIZE = 25;

export class NewsletterService {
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

  static async listSubscribers(page: number = 1, limit: number = 20) {
    return NewsletterRepository.getSubscribers(page, limit);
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

  private static async dispatchCampaignToSubscribers(
    campaignId: string,
    input: {
      subject: string;
      category?: string;
      headline: string;
      bodyHtml: string;
      ctaText?: string;
      ctaUrl?: string;
      badgeText?: string;
      accentColor?: string;
      heroImageUrl?: string;
      promoCode?: string;
    },
    subscribers: Array<{ _id: any; email: string; unsubscribeToken?: string }>
  ) {
    const subject = EmailSubjects.newsletterCampaign(input.subject);
    let sentCount = 0;
    let failedCount = 0;

    for (let i = 0; i < subscribers.length; i += BROADCAST_BATCH_SIZE) {
      const batch = subscribers.slice(i, i + BROADCAST_BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map((sub) => {
          const html = renderNewsletterCampaignEmail({
            email: sub.email,
            unsubscribeToken: sub.unsubscribeToken,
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
          return addEmailJob(sub.email, subject, html);
        })
      );

      for (const r of results) {
        if (r.status === "fulfilled") sentCount += 1;
        else failedCount += 1;
      }
    }

    const status = sentCount === 0 && failedCount > 0 ? "failed" : "completed";
    const updated = await NewsletterRepository.updateCampaignStats(campaignId, {
      recipientCount: subscribers.length,
      sentCount,
      failedCount,
      status,
      sentAt: new Date(),
    });

    logger.info(
      `[NewsletterService] Campaign ${campaignId} finished: sent=${sentCount}, failed=${failedCount}`
    );

    return updated || { _id: campaignId, recipientCount: subscribers.length, sentCount, failedCount, status };
  }

  static async sendCampaign(input: SendNewsletterCampaignInput, adminUserId?: string) {
    const testEmail = (input.testEmail || "").trim().toLowerCase();
    const subject = EmailSubjects.newsletterCampaign(input.subject);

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

    const subscribers = await NewsletterRepository.getAllActiveSubscribers();
    if (subscribers.length === 0) {
      throw new ValidationError("No active subscribers found to send this campaign.");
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
        headline: input.headline,
        bodyHtml: input.bodyHtml,
        ctaText: input.ctaText,
        ctaUrl: input.ctaUrl,
        badgeText: input.badgeText,
        accentColor: input.accentColor,
        heroImageUrl: input.heroImageUrl,
        promoCode: input.promoCode,
        recipientCount: subscribers.length,
        status: "scheduled",
        scheduledAt: scheduledDate,
        sentBy: adminUserId,
      });

      logger.info(
        `[NewsletterService] Campaign ${scheduledCampaign._id} scheduled for ${scheduledDate.toISOString()}`
      );
      return scheduledCampaign;
    }

    const campaign = await NewsletterRepository.createCampaign({
      subject: input.subject,
      templateId: input.templateId || undefined,
      headline: input.headline,
      bodyHtml: input.bodyHtml,
      ctaText: input.ctaText,
      ctaUrl: input.ctaUrl,
      badgeText: input.badgeText,
      accentColor: input.accentColor,
      heroImageUrl: input.heroImageUrl,
      promoCode: input.promoCode,
      recipientCount: subscribers.length,
      status: "sending",
      sentBy: adminUserId,
    });

    return this.dispatchCampaignToSubscribers(String(campaign._id), input, subscribers);
  }

  static async cancelScheduledCampaign(id: string) {
    const cancelled = await NewsletterRepository.cancelScheduledCampaign(id);
    if (!cancelled) {
      throw new ValidationError("Campaign not found or is no longer scheduled.");
    }
    return cancelled;
  }

  static async processScheduledCampaigns() {
    const dueCampaigns = await NewsletterRepository.claimDueScheduledCampaigns(new Date());
    if (dueCampaigns.length === 0) return { processed: 0 };

    const subscribers = await NewsletterRepository.getAllActiveSubscribers();
    let processed = 0;

    for (const camp of dueCampaigns) {
      if (subscribers.length === 0) {
        await NewsletterRepository.updateCampaignStats(String(camp._id), {
          recipientCount: 0,
          sentCount: 0,
          failedCount: 0,
          status: "failed",
          sentAt: new Date(),
        });
        continue;
      }

      await this.dispatchCampaignToSubscribers(
        String(camp._id),
        {
          subject: camp.subject,
          headline: camp.headline,
          bodyHtml: camp.bodyHtml,
          ctaText: camp.ctaText,
          ctaUrl: camp.ctaUrl,
          badgeText: camp.badgeText,
          accentColor: camp.accentColor,
          heroImageUrl: camp.heroImageUrl,
          promoCode: camp.promoCode,
        },
        subscribers
      );
      processed += 1;
    }

    return { processed };
  }

  /**
   * Automatically notifies active subscribers who signed up via `/guides` (`source: "guides"`)
   * when a new Guide article is first published.
   */
  static async sendNewGuideAlert(post: {
    title: string;
    slug: string;
    excerpt?: string;
    featuredImage?: string;
    categoryName?: string;
  }): Promise<number> {
    const subscribers = await NewsletterRepository.getAllActiveSubscribers("guides");
    if (subscribers.length === 0) return 0;

    const safeTitle = post.title.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const safeExcerpt = (post.excerpt || "A new motorcycle riding guide is now live on Store4Riders.")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const subject = EmailSubjects.newsletterCampaign(`New Rider Guide: ${post.title}`);
    const bodyHtml = `
      <p>Hey Rider,</p>
      <p>We just published a new guide${post.categoryName ? ` in <strong>${post.categoryName.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</strong>` : ""}:</p>
      <p style="font-size:15px;font-weight:700;color:#0f172a;margin:8px 0;">${safeTitle}</p>
      <p>${safeExcerpt}</p>
    `.trim();

    let queued = 0;
    for (const sub of subscribers) {
      try {
        const html = renderNewsletterCampaignEmail({
          email: sub.email,
          unsubscribeToken: sub.unsubscribeToken,
          category: "general",
          headline: post.title,
          bodyHtml,
          ctaText: "Read Full Guide",
          ctaUrl: `/guides/post/${post.slug}`,
          badgeText: post.categoryName || "NEW RIDER GUIDE",
          heroImageUrl: post.featuredImage || undefined,
        });
        await addEmailJob(sub.email, subject, html);
        queued++;
      } catch (err: any) {
        logger.warn(`[NewsletterService] Failed to queue guide alert for ${sub.email}: ${err?.message || err}`);
      }
    }

    logger.info(`[NewsletterService] Queued new guide alert ("${post.slug}") for ${queued} guides subscribers.`);
    return queued;
  }
}
