import { z } from "zod";

export const subscribeNewsletterSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(150),
  name: z.string().trim().max(100).optional(),
  source: z.string().trim().max(50).optional().default("footer"),
});

export const unsubscribeNewsletterSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(150),
  token: z.string().trim().max(128).optional(),
});

const customizationFields = {
  ctaText: z.string().trim().max(60).optional().default(""),
  ctaUrl: z.string().trim().max(500).optional().default(""),
  badgeText: z.string().trim().max(40).optional().default(""),
  accentColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Accent color must be a valid 6-digit hex color")
    .optional()
    .default("#AB1509"),
  heroImageUrl: z.string().trim().max(500).optional().default(""),
  promoCode: z.string().trim().max(32).optional().default(""),
};

export const newsletterTemplateSchema = z.object({
  name: z.string().trim().min(2, "Template name must be at least 2 characters").max(100),
  subject: z.string().trim().min(2, "Subject must be at least 2 characters").max(200),
  headline: z.string().trim().min(2, "Headline must be at least 2 characters").max(200),
  bodyHtml: z.string().trim().min(5, "Email body is required").max(20000),
  ...customizationFields,
  category: z
    .enum(["promo", "new_arrival", "guide", "announcement"])
    .optional()
    .default("announcement"),
});

export const sendNewsletterCampaignSchema = z.object({
  templateId: z.string().trim().max(100).optional(),
  category: z
    .enum(["promo", "new_arrival", "guide", "announcement"])
    .optional()
    .default("announcement"),
  subject: z.string().trim().min(2, "Subject must be at least 2 characters").max(200),
  headline: z.string().trim().min(2, "Headline must be at least 2 characters").max(200),
  bodyHtml: z.string().trim().min(5, "Email body is required").max(20000),
  ...customizationFields,
  scheduledAt: z.string().trim().max(64).optional().or(z.literal("")),
  testEmail: z
    .string()
    .trim()
    .email("Please enter a valid test email address")
    .max(150)
    .optional()
    .or(z.literal("")),
});

export type SubscribeNewsletterInput = z.infer<typeof subscribeNewsletterSchema>;
export type UnsubscribeNewsletterInput = z.infer<typeof unsubscribeNewsletterSchema>;
export type NewsletterTemplateInput = z.infer<typeof newsletterTemplateSchema>;
export type SendNewsletterCampaignInput = z.infer<typeof sendNewsletterCampaignSchema>;
