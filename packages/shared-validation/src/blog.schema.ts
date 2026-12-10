import { z } from "zod";

export const createBlogCategorySchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(100),
  slug: z.string().min(2).max(120).optional().or(z.literal("")),
  description: z.string().max(1000).optional().or(z.literal("")),
  order: z.number().int().optional().default(0),
  isActive: z.boolean().optional().default(true),
  metaTitle: z.string().max(120).optional().or(z.literal("")),
  metaDescription: z.string().max(500).optional().or(z.literal("")),
  metaKeywords: z.string().max(500).optional().or(z.literal("")),
});

export const updateBlogCategorySchema = createBlogCategorySchema.partial();

export const blogAuthorSchema = z.object({
  name: z.string().min(2).max(100).default("Store4Riders Team"),
  url: z.string().optional().or(z.literal("")),
  jobTitle: z.string().max(100).optional().or(z.literal("")),
  avatar: z.string().optional().or(z.literal("")),
  bio: z.string().max(500).optional().or(z.literal("")),
  sameAs: z.array(z.string()).optional().default([]),
});

export const createBlogAuthorSchema = z.object({
  name: z.string().trim().min(2, "Author name must be at least 2 characters").max(100),
  slug: z.string().trim().min(2).max(120).optional().or(z.literal("")),
  jobTitle: z.string().trim().max(100).optional().or(z.literal("")),
  avatar: z.string().trim().optional().or(z.literal("")),
  bio: z.string().trim().max(1000).optional().or(z.literal("")),
  sameAs: z.array(z.string().trim()).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

export const updateBlogAuthorSchema = createBlogAuthorSchema.partial();

export const createBlogPostSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters").max(250),
  slug: z.string().min(3).max(250).optional().or(z.literal("")),
  content: z.string().min(10, "Content must have at least 10 characters"),
  excerpt: z.string().max(600).optional().or(z.literal("")),
  featuredImage: z.string().optional().or(z.literal("")),
  videoUrl: z.string().optional().or(z.literal("")),
  categoryId: z.string().optional().or(z.literal("")),
  categoryName: z.string().optional().or(z.literal("")),
  categorySlug: z.string().optional().or(z.literal("")),
  tags: z.array(z.string()).optional().default([]),
  authorId: z.string().optional().or(z.literal("")),
  author: blogAuthorSchema.optional(),
  status: z.enum(["draft", "published"]).default("published"),
  publishedAt: z.union([z.string(), z.date()]).optional(),
  readingTimeMinutes: z.number().int().optional(),
  wordCount: z.number().int().optional(),
  relatedPostIds: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
  relatedProductSkus: z.array(z.string().trim().min(1).max(100)).max(20).optional().default([]),
  metaTitle: z.string().max(100).optional().or(z.literal("")),
  metaDescription: z.string().max(500).optional().or(z.literal("")),
  metaKeywords: z.string().max(500).optional().or(z.literal("")),
});

export const updateBlogPostSchema = createBlogPostSchema.partial();

export const blogQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(10),
  status: z.enum(["all", "draft", "published"]).optional().default("published"),
  categoryId: z.string().optional(),
  categorySlug: z.string().optional(),
  authorSlug: z.string().max(150).optional(),
  search: z.string().optional(),
  tag: z.string().optional(),
  sortBy: z.enum(["publishedAt", "createdAt", "views", "title"]).optional().default("publishedAt"),
  sortOrder: z.enum(["asc", "desc"]).optional().default("desc"),
});

export const createBlogCommentSchema = z.object({
  authorName: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  authorEmail: z
    .string()
    .trim()
    .min(1, "Email is required")
    .email("Please enter a valid email")
    .max(120),
  comment: z.string().trim().min(5, "Comment must be at least 5 characters").max(2000),
  website: z.string().max(200).optional(),
  formLoadedAt: z.number().optional(),
});

export const moderateBlogCommentSchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  adminReply: z.string().trim().max(1000).optional().or(z.literal("")),
});

export const adminBlogCommentsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  status: z.enum(["all", "pending", "approved", "rejected"]).optional().default("all"),
  search: z.string().trim().max(100).optional().default(""),
});
