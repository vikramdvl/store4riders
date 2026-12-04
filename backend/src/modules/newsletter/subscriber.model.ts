import mongoose, { Schema, Document } from "mongoose";
import {
  NewsletterCampaignStatus,
  NewsletterTemplateCategory,
} from "@store4riders/shared-types";

export interface ISubscriber extends Document {
  email: string;
  name?: string;
  isActive: boolean;
  unsubscribeToken?: string;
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

export const SubscriberModel =
  mongoose.models.Subscriber ||
  mongoose.model<ISubscriber>("Subscriber", SubscriberSchema);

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
  headline: string;
  bodyHtml: string;
  ctaText?: string;
  ctaUrl?: string;
  badgeText?: string;
  accentColor?: string;
  heroImageUrl?: string;
  promoCode?: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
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
    headline: { type: String, required: true, trim: true },
    bodyHtml: { type: String, required: true },
    ctaText: { type: String, trim: true, default: "" },
    ctaUrl: { type: String, trim: true, default: "" },
    badgeText: { type: String, trim: true, default: "" },
    accentColor: { type: String, trim: true, default: "#AB1509" },
    heroImageUrl: { type: String, trim: true, default: "" },
    promoCode: { type: String, trim: true, default: "" },
    recipientCount: { type: Number, default: 0 },
    sentCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["scheduled", "sending", "completed", "failed", "cancelled"],
      default: "sending",
      index: true,
    },
    scheduledAt: { type: Date, index: true },
    sentBy: { type: String, trim: true },
    sentAt: { type: Date },
  },
  { timestamps: true }
);

NewsletterCampaignSchema.index({ status: 1, scheduledAt: 1 });

export const NewsletterCampaignModel =
  mongoose.models.NewsletterCampaign ||
  mongoose.model<INewsletterCampaignDoc>("NewsletterCampaign", NewsletterCampaignSchema);
