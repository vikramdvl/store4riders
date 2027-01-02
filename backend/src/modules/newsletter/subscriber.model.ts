import mongoose, { Schema, Document } from "mongoose";
import {
  NewsletterAudienceType,
  NewsletterCampaignStatus,
  NewsletterGroupType,
  NewsletterRecipientStatus,
  NewsletterTemplateCategory,
  INewsletterSegmentRules,
} from "@store4riders/shared-types";

export interface ISubscriber extends Document {
  email: string;
  name?: string;
  isActive: boolean;
  unsubscribeToken?: string;
  groupIds: string[];
  lastCampaignSentAt?: Date;
  lastCampaignId?: string;
  suppressedAt?: Date;
  suppressionReason?: string;
  subscribedAt: Date;
  unsubscribedAt?: Date;
  source: string;
  createdAt: Date;
  updatedAt: Date;
}

const SubscriberSchema = new Schema<ISubscriber>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    unsubscribeToken: {
      type: String,
      trim: true,
      index: true,
    },
    groupIds: {
      type: [String],
      default: [],
      index: true,
    },
    lastCampaignSentAt: {
      type: Date,
      index: true,
    },
    lastCampaignId: {
      type: String,
      trim: true,
    },
    suppressedAt: {
      type: Date,
    },
    suppressionReason: {
      type: String,
      trim: true,
    },
    subscribedAt: {
      type: Date,
      default: Date.now,
    },
    unsubscribedAt: {
      type: Date,
    },
    source: {
      type: String,
      default: "footer",
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

SubscriberSchema.index({ isActive: 1, _id: 1 });
SubscriberSchema.index({ isActive: 1, groupIds: 1, _id: 1 });
SubscriberSchema.index({ isActive: 1, source: 1, _id: 1 });

// Patch cached Mongoose model during Next.js dev hot-reloads
const cachedSubscriberModel = (mongoose.models as Record<string, mongoose.Model<ISubscriber>> | undefined)?.Subscriber;
if ((cachedSubscriberModel as any)?.schema && typeof (cachedSubscriberModel as any).schema.path === "function") {
  const s = (cachedSubscriberModel as any).schema;
  if (!s.path("groupIds")) s.add({ groupIds: { type: [String], default: [], index: true } });
  if (!s.path("lastCampaignSentAt")) s.add({ lastCampaignSentAt: { type: Date, index: true } });
  if (!s.path("lastCampaignId")) s.add({ lastCampaignId: { type: String, trim: true } });
  if (!s.path("suppressedAt")) s.add({ suppressedAt: { type: Date } });
  if (!s.path("suppressionReason")) s.add({ suppressionReason: { type: String, trim: true } });
}

export const SubscriberModel =
  cachedSubscriberModel ||
  mongoose.model<ISubscriber>("Subscriber", SubscriberSchema);

export interface INewsletterGroupDoc extends Document {
  name: string;
  slug: string;
  description?: string;
  type: NewsletterGroupType;
  segmentRules?: INewsletterSegmentRules;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const NewsletterGroupSchema = new Schema<INewsletterGroupDoc>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    description: { type: String, trim: true, default: "" },
    type: {
      type: String,
      enum: ["manual", "segment"],
      default: "manual",
      index: true,
    },
    segmentRules: { type: Schema.Types.Mixed, default: undefined },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

export const NewsletterGroupModel =
  mongoose.models.NewsletterGroup ||
  mongoose.model<INewsletterGroupDoc>("NewsletterGroup", NewsletterGroupSchema);

export interface INewsletterTemplateDoc extends Document {
  name: string;
  subject: string;
  headline: string;
  bodyHtml: string;
  ctaText?: string;
  ctaUrl?: string;
  badgeText?: string;
  accentColor?: string;
  heroImageUrl?: string;
  promoCode?: string;
  category: NewsletterTemplateCategory;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const NewsletterTemplateSchema = new Schema<INewsletterTemplateDoc>(
  {
    name: { type: String, required: true, trim: true },
    subject: { type: String, required: true, trim: true },
    headline: { type: String, required: true, trim: true },
    bodyHtml: { type: String, required: true },
    ctaText: { type: String, trim: true, default: "" },
    ctaUrl: { type: String, trim: true, default: "" },
    badgeText: { type: String, trim: true, default: "" },
    accentColor: { type: String, trim: true, default: "#AB1509" },
    heroImageUrl: { type: String, trim: true, default: "" },
    promoCode: { type: String, trim: true, default: "" },
    category: {
      type: String,
      enum: ["promo", "new_arrival", "guide", "announcement"],
      default: "announcement",
    },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const NewsletterTemplateModel =
  mongoose.models.NewsletterTemplate ||
  mongoose.model<INewsletterTemplateDoc>("NewsletterTemplate", NewsletterTemplateSchema);

export interface INewsletterCampaignDoc extends Document {
  subject: string;
  templateId?: string;
  category?: NewsletterTemplateCategory;
  headline: string;
  bodyHtml: string;
  ctaText?: string;
  ctaUrl?: string;
  badgeText?: string;
  accentColor?: string;
  heroImageUrl?: string;
  promoCode?: string;
  audienceType: NewsletterAudienceType;
  targetGroupIds: string[];
  segmentRules?: INewsletterSegmentRules;
  targetEmails: string[];
  batchSize: number;
  batchIntervalMinutes: number;
  cooldownHours: number;
  sendWindowEnabled: boolean;
  sendWindowStartHour: number;
  sendWindowEndHour: number;
  recipientCount: number;
  queuedCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  batchesTotal: number;
  batchesDispatched: number;
  nextBatchAt?: Date;
  dispatchingUntil?: Date;
  startedAt?: Date;
  completedAt?: Date;
  pausedAt?: Date;
  lastError?: string;
  snapshotComplete: boolean;
  status: NewsletterCampaignStatus;
  scheduledAt?: Date;
  sentBy?: string;
  sentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const NewsletterCampaignSchema = new Schema<INewsletterCampaignDoc>(
  {
    subject: { type: String, required: true, trim: true },
    templateId: { type: String, trim: true },
    category: {
      type: String,
      enum: ["promo", "new_arrival", "guide", "announcement"],
      default: "announcement",
    },
    headline: { type: String, required: true, trim: true },
    bodyHtml: { type: String, required: true },
    ctaText: { type: String, trim: true, default: "" },
    ctaUrl: { type: String, trim: true, default: "" },
    badgeText: { type: String, trim: true, default: "" },
    accentColor: { type: String, trim: true, default: "#AB1509" },
    heroImageUrl: { type: String, trim: true, default: "" },
    promoCode: { type: String, trim: true, default: "" },
    audienceType: {
      type: String,
      enum: ["all", "groups", "segment", "emails"],
      default: "all",
    },
    targetGroupIds: { type: [String], default: [] },
    segmentRules: { type: Schema.Types.Mixed, default: undefined },
    targetEmails: { type: [String], default: [] },
    batchSize: { type: Number, default: 500 },
    batchIntervalMinutes: { type: Number, default: 15 },
    cooldownHours: { type: Number, default: 0 },
    sendWindowEnabled: { type: Boolean, default: false },
    sendWindowStartHour: { type: Number, default: 9 },
    sendWindowEndHour: { type: Number, default: 21 },
    recipientCount: { type: Number, default: 0 },
    queuedCount: { type: Number, default: 0 },
    sentCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    skippedCount: { type: Number, default: 0 },
    batchesTotal: { type: Number, default: 0 },
    batchesDispatched: { type: Number, default: 0 },
    nextBatchAt: { type: Date, index: true },
    dispatchingUntil: { type: Date },
    startedAt: { type: Date },
    completedAt: { type: Date },
    pausedAt: { type: Date },
    lastError: { type: String, trim: true },
    snapshotComplete: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["scheduled", "queued", "sending", "paused", "completed", "failed", "cancelled"],
      default: "queued",
      index: true,
    },
    scheduledAt: { type: Date, index: true },
    sentBy: { type: String, trim: true },
    sentAt: { type: Date },
  },
  { timestamps: true }
);

NewsletterCampaignSchema.index({ status: 1, scheduledAt: 1 });
NewsletterCampaignSchema.index({ status: 1, nextBatchAt: 1 });

// Patch cached Mongoose model during Next.js dev hot-reloads
const cachedCampaignModel = (mongoose.models as Record<string, mongoose.Model<INewsletterCampaignDoc>> | undefined)?.NewsletterCampaign;
if ((cachedCampaignModel as any)?.schema && typeof (cachedCampaignModel as any).schema.path === "function") {
  const s = (cachedCampaignModel as any).schema;
  const statusEnum = s.path("status")?.enumValues;
  if (Array.isArray(statusEnum)) {
    if (!statusEnum.includes("queued")) statusEnum.push("queued");
    if (!statusEnum.includes("paused")) statusEnum.push("paused");
  }
  const additions: Record<string, any> = {
    category: { type: String, enum: ["promo", "new_arrival", "guide", "announcement"], default: "announcement" },
    audienceType: { type: String, enum: ["all", "groups", "segment", "emails"], default: "all" },
    targetGroupIds: { type: [String], default: [] },
    segmentRules: { type: Schema.Types.Mixed, default: undefined },
    targetEmails: { type: [String], default: [] },
    batchSize: { type: Number, default: 500 },
    batchIntervalMinutes: { type: Number, default: 15 },
    cooldownHours: { type: Number, default: 0 },
    sendWindowEnabled: { type: Boolean, default: false },
    sendWindowStartHour: { type: Number, default: 9 },
    sendWindowEndHour: { type: Number, default: 21 },
    queuedCount: { type: Number, default: 0 },
    skippedCount: { type: Number, default: 0 },
    batchesTotal: { type: Number, default: 0 },
    batchesDispatched: { type: Number, default: 0 },
    nextBatchAt: { type: Date, index: true },
    dispatchingUntil: { type: Date },
    startedAt: { type: Date },
    completedAt: { type: Date },
    pausedAt: { type: Date },
    lastError: { type: String, trim: true },
    snapshotComplete: { type: Boolean, default: false },
  };
  for (const [key, def] of Object.entries(additions)) {
    if (!s.path(key)) s.add({ [key]: def });
  }
}

export const NewsletterCampaignModel =
  cachedCampaignModel ||
  mongoose.model<INewsletterCampaignDoc>("NewsletterCampaign", NewsletterCampaignSchema);

export interface INewsletterCampaignRecipientDoc extends Document {
  campaignId: string;
  subscriberId?: string;
  email: string;
  unsubscribeToken?: string;
  status: NewsletterRecipientStatus;
  skipReason?: string;
  error?: string;
  attempts: number;
  claimSeq: number;
  batchLockId?: string;
  queuedAt?: Date;
  sentAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const NewsletterCampaignRecipientSchema = new Schema<INewsletterCampaignRecipientDoc>(
  {
    campaignId: { type: String, required: true, index: true },
    subscriberId: { type: String, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    unsubscribeToken: { type: String, trim: true },
    status: {
      type: String,
      enum: ["pending", "queued", "sent", "failed", "skipped"],
      default: "pending",
      index: true,
    },
    skipReason: { type: String, trim: true },
    error: { type: String, trim: true },
    attempts: { type: Number, default: 0 },
    claimSeq: { type: Number, default: 0 },
    batchLockId: { type: String, trim: true, index: true },
    queuedAt: { type: Date },
    sentAt: { type: Date },
    failedAt: { type: Date },
  },
  { timestamps: true }
);

// Guarantees zero duplicate deliveries per campaign even across crashes/retries
NewsletterCampaignRecipientSchema.index({ campaignId: 1, email: 1 }, { unique: true });
NewsletterCampaignRecipientSchema.index({ campaignId: 1, status: 1, _id: 1 });

export const NewsletterCampaignRecipientModel =
  mongoose.models.NewsletterCampaignRecipient ||
  mongoose.model<INewsletterCampaignRecipientDoc>(
    "NewsletterCampaignRecipient",
    NewsletterCampaignRecipientSchema
  );
