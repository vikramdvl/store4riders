import { z } from "zod";

import { faqSchema } from "./product.schema";

export const specFieldDefinitionSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  placeholder: z.string().optional().or(z.literal("")),
  presets: z.array(z.string()).optional().default([]),
});

export const categoryBaseSchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2).optional().or(z.literal("")),
  faqs: z.array(faqSchema).optional(),
  parentId: z.string().optional(),
  description: z.string().optional(),
  image: z.string().optional().or(z.literal("")),
  bannerImage: z.string().optional().or(z.literal("")),
  metaTitle: z.string().max(200).optional().or(z.literal("")),
  metaDescription: z.string().max(1000).optional().or(z.literal("")),
  metaKeywords: z.string().max(1000).optional().or(z.literal("")),
  googleProductCategory: z.string().max(300).optional().or(z.literal("")),
  videoUrl: z.string().optional().or(z.literal("")),
  includeInMenu: z.boolean().optional(),
  isDeleted: z.boolean().optional(),
  menuGroup: z.string().optional().or(z.literal("")),
  menuLabel: z.string().optional().or(z.literal("")),
  menuNavSection: z.string().optional().or(z.literal("")),
  heroCategoryIds: z.array(z.string()).optional(),
  badge: z.string().optional().or(z.literal("")),
  badgeColor: z.string().optional().or(z.literal("")),
  attributeSetCode: z.string().optional().or(z.literal("")),
  hsnCode: z.string().optional().or(z.literal("")),
  taxClassName: z.string().optional().or(z.literal("")),
  weightUnit: z.enum(["kg", "g", "ml", "L"]).optional(),
  sizeChart: z.string().optional().or(z.literal("")),
  specDefinitions: z.array(specFieldDefinitionSchema).optional(),
});

export const createCategorySchema = categoryBaseSchema.extend({
  faqs: z.array(faqSchema).optional().default([]),
  includeInMenu: z.boolean().optional().default(false),
  heroCategoryIds: z.array(z.string()).optional().default([]),
  specDefinitions: z.array(specFieldDefinitionSchema).optional().default([]),
});

export const updateCategorySchema = categoryBaseSchema.partial();
