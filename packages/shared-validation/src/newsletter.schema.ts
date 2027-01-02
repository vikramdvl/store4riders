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

export const newsletterSegmentRulesSchema = z
  .object({
    purchasedProductIds: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    purchasedCategorySlugs: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
    purchasedBrands: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
    purchasedSkus: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
    orderStatuses: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    orderedMinDaysAgo: z.coerce.number().int().min(0).max(3650).optional(),
    orderedMaxDaysAgo: z.coerce.number().int().min(0).max(3650).optional(),
    city: z.string().trim().max(100).optional().or(z.literal("")),
    state: z.string().trim().max(100).optional().or(z.literal("")),
    minOrderValue: z.coerce.number().min(0).max(10000000).optional(),
    minOrdersCount: z.coerce.number().int().min(1).max(1000).optional(),
    sources: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
    subscribedAfter: z.string().trim().max(64).optional().or(z.literal("")),
    subscribedBefore: z.string().trim().max(64).optional().or(z.literal("")),
  })
  .refine(
    (r) =>
      r.orderedMinDaysAgo === undefined ||
      r.orderedMaxDaysAgo === undefined ||
      r.orderedMinDaysAgo <= r.orderedMaxDaysAgo,
    {
      message: "Minimum days ago must be less than or equal to maximum days ago",
      path: ["orderedMinDaysAgo"],
    }
  );

export const newsletterBatchConfigSchema = z
  .object({
    batchSize: z.coerce.number().int().min(1, "Batch size must be at least 1").max(2000, "Batch size cannot exceed 2000").optional().default(500),
    batchIntervalMinutes: z.coerce.number().int().min(0, "Interval cannot be negative").max(1440, "Interval cannot exceed 24 hours").optional().default(15),
    cooldownHours: z.coerce.number().int().min(0).max(720).optional().default(0),
    sendWindowEnabled: z.boolean().optional().default(false),
    sendWindowStartHour: z.coerce.number().int().min(0).max(23).optional().default(9),
    sendWindowEndHour: z.coerce.number().int().min(1).max(24).optional().default(21),
  })
  .refine(
    (c) => !c.sendWindowEnabled || (c.sendWindowStartHour ?? 9) < (c.sendWindowEndHour ?? 21),
    {
      message: "Send window start hour must be earlier than end hour",
      path: ["sendWindowStartHour"],
    }
  );

export const newsletterGroupSchema = z.object({
  name: z.string().trim().min(2, "Group name must be at least 2 characters").max(80),
  description: z.string().trim().max(300).optional().default(""),
  type: z.enum(["manual", "segment"]).optional().default("manual"),
  segmentRules: newsletterSegmentRulesSchema.optional(),
  isActive: z.boolean().optional().default(true),
});

export const newsletterGroupMembersSchema = z.object({
  emails: z.array(z.string().trim().email("Invalid email in list").max(150)).max(5000).optional().default([]),
  subscriberIds: z.array(z.string().trim().min(1).max(64)).max(5000).optional().default([]),
  createMissing: z.boolean().optional().default(false),
  source: z.string().trim().max(50).optional().default("admin_group_import"),
});

export const newsletterAudiencePreviewSchema = z.object({
  audienceType: z.enum(["all", "groups", "segment", "emails"]).optional().default("all"),
  targetGroupIds: z.array(z.string().trim().min(1).max(64)).max(50).optional().default([]),
  segmentRules: newsletterSegmentRulesSchema.optional(),
  targetEmails: z.array(z.string().trim().email("Invalid target email").max(150)).max(1000).optional().default([]),
  batchSize: z.coerce.number().int().min(1).max(2000).optional().default(500),
  batchIntervalMinutes: z.coerce.number().int().min(0).max(1440).optional().default(15),
  cooldownHours: z.coerce.number().int().min(0).max(720).optional().default(0),
});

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

export const sendNewsletterCampaignSchema = z
  .object({
    templateId: z.string().trim().max(100).optional(),
    category: z
      .enum(["promo", "new_arrival", "guide", "announcement"])
      .optional()
      .default("announcement"),
    subject: z.string().trim().min(2, "Subject must be at least 2 characters").max(200),
    headline: z.string().trim().min(2, "Headline must be at least 2 characters").max(200),
    bodyHtml: z.string().trim().min(5, "Email body is required").max(20000),
    ...customizationFields,
    audienceType: z.enum(["all", "groups", "segment", "emails"]).optional().default("all"),
    targetGroupIds: z.array(z.string().trim().min(1).max(64)).max(50).optional().default([]),
    segmentRules: newsletterSegmentRulesSchema.optional(),
    targetEmails: z.array(z.string().trim().email("Invalid target email").max(150)).max(1000).optional().default([]),
    batchSize: z.coerce.number().int().min(1).max(2000).optional().default(500),
    batchIntervalMinutes: z.coerce.number().int().min(0).max(1440).optional().default(15),
    cooldownHours: z.coerce.number().int().min(0).max(720).optional().default(0),
    sendWindowEnabled: z.boolean().optional().default(false),
    sendWindowStartHour: z.coerce.number().int().min(0).max(23).optional().default(9),
    sendWindowEndHour: z.coerce.number().int().min(1).max(24).optional().default(21),
    scheduledAt: z.string().trim().max(64).optional().or(z.literal("")),
    testEmail: z
      .string()
      .trim()
      .email("Please enter a valid test email address")
      .max(150)
      .optional()
      .or(z.literal("")),
  })
  .refine(
    (d) => !d.sendWindowEnabled || (d.sendWindowStartHour ?? 9) < (d.sendWindowEndHour ?? 21),
    {
      message: "Send window start hour must be earlier than end hour",
      path: ["sendWindowStartHour"],
    }
  );

export type SubscribeNewsletterInput = z.infer<typeof subscribeNewsletterSchema>;
export type UnsubscribeNewsletterInput = z.infer<typeof unsubscribeNewsletterSchema>;
export type NewsletterTemplateInput = z.infer<typeof newsletterTemplateSchema>;
export type NewsletterGroupInput = z.infer<typeof newsletterGroupSchema>;
export type NewsletterGroupMembersInput = z.infer<typeof newsletterGroupMembersSchema>;
export type NewsletterSegmentRulesInput = z.infer<typeof newsletterSegmentRulesSchema>;
export type NewsletterAudiencePreviewInput = z.infer<typeof newsletterAudiencePreviewSchema>;
export type SendNewsletterCampaignInput = z.infer<typeof sendNewsletterCampaignSchema>;
