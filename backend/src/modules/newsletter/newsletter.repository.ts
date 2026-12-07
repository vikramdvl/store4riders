import crypto from "crypto";
import {
  SubscriberModel,
  NewsletterTemplateModel,
  NewsletterCampaignModel,
} from "./subscriber.model";
import type { NewsletterTemplateInput } from "@store4riders/shared-validation";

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
      unsubscribeToken: crypto.randomBytes(24).toString("hex"),
      subscribedAt: new Date(),
    });

    return { subscriber: created.toObject(), isNew: true };
  }

  static async unsubscribe(email: string, token?: string): Promise<any | null> {
    const filter: Record<string, any> = { email: email.toLowerCase().trim() };
    if (token && token.trim()) {
      filter.unsubscribeToken = token.trim();
    }
    return SubscriberModel.findOneAndUpdate(
      filter,
      { $set: { isActive: false, unsubscribedAt: new Date() } },
      { new: true }
    )
      .lean()
      .exec();
  }

  static async getSubscribers(page: number = 1, limit: number = 20) {
    const skip = (page - 1) * limit;
    const [subscribers, total] = await Promise.all([
      SubscriberModel.find({ isActive: true })
        .select("-unsubscribeToken")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      SubscriberModel.countDocuments({ isActive: true }),
    ]);

    return { subscribers, total, page, limit };
  }

  static async getAllActiveSubscribers(source?: string): Promise<
    Array<{ _id: any; email: string; unsubscribeToken?: string }>
  > {
    const filter: Record<string, any> = { isActive: true };
    if (source) {
      filter.source = source;
    }
    const docs = await SubscriberModel.find(filter)
      .select("email unsubscribeToken")
      .lean()
      .exec();

    // Ensure legacy subscribers created before unsubscribeToken get a token lazily
    const results: Array<{ _id: any; email: string; unsubscribeToken?: string }> = [];
    for (const doc of docs) {
      let token = doc.unsubscribeToken;
      if (!token) {
        token = crypto.randomBytes(24).toString("hex");
        await SubscriberModel.updateOne(
          { _id: doc._id },
          { $set: { unsubscribeToken: token } }
        ).exec();
      }
      results.push({ _id: doc._id, email: doc.email, unsubscribeToken: token });
    }
    return results;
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

  // --- Campaigns ---
  static async createCampaign(data: {
    subject: string;
    templateId?: string;
    headline: string;
    bodyHtml: string;
    ctaText?: string;
    ctaUrl?: string;
    badgeText?: string;
    accentColor?: string;
    heroImageUrl?: string;
    promoCode?: string;
    recipientCount: number;
    status?: "scheduled" | "sending";
    scheduledAt?: Date;
    sentBy?: string;
  }): Promise<any> {
    const status = data.status || "sending";
    const created = await NewsletterCampaignModel.create({
      ...data,
      sentCount: 0,
      failedCount: 0,
      status,
      ...(status === "sending" ? { sentAt: new Date() } : {}),
    });
    return created.toObject();
  }

  static async updateCampaignStats(
    id: string,
    stats: {
      recipientCount?: number;
      sentCount: number;
      failedCount: number;
      status: "sending" | "completed" | "failed";
      sentAt?: Date;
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

  static async claimDueScheduledCampaigns(now: Date = new Date()): Promise<any[]> {
    const claimed: any[] = [];
    // Atomically claim one due campaign at a time so concurrent workers/cron never double-send
    while (true) {
      const next = await NewsletterCampaignModel.findOneAndUpdate(
        { status: "scheduled", scheduledAt: { $lte: now } },
        { $set: { status: "sending", sentAt: new Date() } },
        { sort: { scheduledAt: 1 }, new: true }
      )
        .lean()
        .exec();
      if (!next) break;
      claimed.push(next);
    }
    return claimed;
  }

  static async cancelScheduledCampaign(id: string): Promise<any | null> {
    return NewsletterCampaignModel.findOneAndUpdate(
      { _id: id, status: "scheduled" },
      { $set: { status: "cancelled" } },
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
      NewsletterCampaignModel.countDocuments(),
    ]);

    return { campaigns, total, page, limit };
  }
}
