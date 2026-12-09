import { z } from "zod";

export const createReviewSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  rating: z.number().min(1, "Please select at least 1 star").max(5, "Rating cannot exceed 5 stars"),
  comment: z.string().min(3, "Review must be at least 3 characters").max(1000, "Review cannot exceed 1000 characters"),
  userName: z.string().min(1, "Name is required").max(100).optional(),
  userEmail: z.string().email("Invalid email address").optional().or(z.literal("")),
  city: z.string().min(2, "City is required (minimum 2 characters)").max(80, "City cannot exceed 80 characters"),
  title: z.string().max(150, "Title cannot exceed 150 characters").optional(),
  motorcycleModel: z.string().trim().max(100, "Motorcycle model cannot exceed 100 characters").optional().or(z.literal("")),
  website: z.string().max(0, "Bot detected").optional().or(z.literal("")),
});

export const storeReviewsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(30),
  random: z.boolean().optional().default(false),
  excludeIds: z.array(z.string().trim().min(1).max(120)).max(100).optional().default([]),
});

export const moderateReviewSchema = z
  .object({
    status: z.enum(["pending", "approved", "rejected"]).optional(),
    isVerified: z.boolean().optional(),
    adminReply: z.string().trim().max(1000, "Reply cannot exceed 1000 characters").optional(),
  })
  .refine(
    (d) => d.status !== undefined || d.isVerified !== undefined || d.adminReply !== undefined,
    { message: "At least one moderation field (status, isVerified, adminReply) is required" }
  );

export const adminReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  status: z.enum(["all", "pending", "approved", "rejected"]).optional().default("all"),
  search: z.string().trim().max(100).optional().default(""),
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

export type StoreReviewsQueryInput = z.infer<typeof storeReviewsQuerySchema>;
export type ModerateReviewInput = z.infer<typeof moderateReviewSchema>;
export type AdminReviewsQueryInput = z.infer<typeof adminReviewsQuerySchema>;
