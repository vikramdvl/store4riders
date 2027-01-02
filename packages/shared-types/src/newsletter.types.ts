export interface INewsletterSubscriber {
  id?: string;
  _id?: string;
  email: string;
  name?: string;
  isActive: boolean;
  source?: string;
  groupIds?: string[];
  token?: string;
  unsubscribeToken?: string;
  lastCampaignSentAt?: Date | string;
  lastCampaignId?: string;
  suppressedAt?: Date | string;
  suppressionReason?: string;
  subscribedAt: Date;
  unsubscribedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export type NewsletterAudienceType = "all" | "groups" | "segment" | "emails";

export interface INewsletterSegmentRules {
  purchasedProductIds?: string[];
  purchasedCategorySlugs?: string[];
  purchasedBrands?: string[];
  purchasedSkus?: string[];
  orderStatuses?: string[];
  orderedMinDaysAgo?: number;
  orderedMaxDaysAgo?: number;
  city?: string;
  state?: string;
  minOrderValue?: number;
  minOrdersCount?: number;
  sources?: string[];
  subscribedAfter?: string;
  subscribedBefore?: string;
}

export type NewsletterGroupType = "manual" | "segment";

export interface INewsletterGroup {
  id?: string;
  _id?: string;
  name: string;
  slug: string;
  description?: string;
  type: NewsletterGroupType;
  segmentRules?: INewsletterSegmentRules;
  memberCount?: number;
  isActive: boolean;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export type NewsletterTemplateCategory = "promo" | "new_arrival" | "guide" | "announcement";

export interface INewsletterTemplate {
  id?: string;
  _id?: string;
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
  isDefault?: boolean;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export type NewsletterCampaignStatus =
  | "scheduled"
  | "queued"
  | "sending"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export type NewsletterRecipientStatus =
  | "pending"
  | "queued"
  | "sent"
  | "failed"
  | "skipped";

export interface INewsletterCampaign {
  id?: string;
  _id?: string;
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
  queuedCount?: number;
  sentCount: number;
  failedCount: number;
  skippedCount?: number;
  batchesTotal?: number;
  batchesDispatched?: number;
  nextBatchAt?: Date | string;
  startedAt?: Date | string;
  completedAt?: Date | string;
  pausedAt?: Date | string;
  lastError?: string;
  snapshotComplete?: boolean;
  status: NewsletterCampaignStatus;
  scheduledAt?: Date | string;
  sentBy?: string;
  sentAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface INewsletterAudiencePreview {
  totalMatched: number;
  suppressedCount: number;
  cooldownSkippedCount: number;
  eligibleCount: number;
  sampleEmails: string[];
  estimatedBatches: number;
  estimatedDurationMinutes: number;
}

export interface INewsletterQueueStatus {
  redisReady: boolean;
  workerOnline: boolean;
  activeWorkers: number;
  waiting: number;
  active: number;
  failed: number;
  delayed: number;
  maxPerSec?: number;
  concurrency?: number;
}

export interface INewsletterSegmentOptions {
  categories: Array<{ name: string; slug: string }>;
  brands: string[];
  sources: string[];
  orderStatuses: string[];
}
