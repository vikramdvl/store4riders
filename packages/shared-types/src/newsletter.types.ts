export interface INewsletterSubscriber {
  id?: string;
  _id?: string;
  email: string;
  name?: string;
  isActive: boolean;
  source?: string;
  token?: string;
  unsubscribeToken?: string;
  subscribedAt: Date;
  unsubscribedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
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
  | "sending"
  | "completed"
  | "failed"
  | "cancelled";

export interface INewsletterCampaign {
  id?: string;
  _id?: string;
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
  scheduledAt?: Date | string;
  sentBy?: string;
  sentAt?: Date | string;
  createdAt?: Date | string;
}
