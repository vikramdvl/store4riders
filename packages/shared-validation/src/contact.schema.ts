import { z } from "zod";

export const contactCategoryEnum = z.enum([
  "order_issue",
  "payment_issue",
  "return_exchange",
  "product_sizing",
  "shipping_delay",
  "other",
]);

export const contactStatusEnum = z.enum([
  "open",
  "in_progress",
  "resolved",
  "closed",
]);

export const contactPriorityEnum = z.enum([
  "low",
  "medium",
  "high",
  "urgent",
]);

export const isValidContactMobileNumber = (val?: string | null): boolean => {
  if (!val || !val.trim()) return true;
  const clean = val.replace(/\D/g, "");
  const last10 = clean.slice(-10);
  if (last10.length !== 10) return false;
  if (!/^[6-9]\d{9}$/.test(last10)) return false;
  if (/^(\d)\1{9}$/.test(last10) || last10 === "1234567890" || last10 === "0123456789") return false;
  return true;
};

export const createContactIssueSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name cannot exceed 100 characters"),
  email: z
    .string()
    .trim()
    .email("Please provide a valid email address")
    .max(150, "Email cannot exceed 150 characters"),
  phone: z
    .string()
    .max(20, "Phone number cannot exceed 20 characters")
    .optional()
    .or(z.literal(""))
    .refine(isValidContactMobileNumber, {
      message: "Please enter a valid 10-digit Indian mobile number (e.g. 9876543210)",
    }),
  orderNumber: z
    .string()
    .trim()
    .max(50, "Order number cannot exceed 50 characters")
    .optional()
    .or(z.literal("")),
  category: contactCategoryEnum.default("order_issue"),
  subject: z
    .string()
    .trim()
    .min(3, "Subject must be at least 3 characters")
    .max(200, "Subject cannot exceed 200 characters"),
  message: z
    .string()
    .trim()
    .min(10, "Please provide detailed description (at least 10 characters)")
    .max(2000, "Description cannot exceed 2000 characters"),
});

export const updateContactIssueStatusSchema = z.object({
  status: contactStatusEnum,
  note: z.string().max(1000).optional(),
});

export const addContactIssueNoteSchema = z.object({
  text: z.string().min(1, "Note cannot be empty").max(1000),
});

export type CreateContactIssueInput = z.infer<typeof createContactIssueSchema>;
export type UpdateContactIssueStatusInput = z.infer<typeof updateContactIssueStatusSchema>;
export type AddContactIssueNoteInput = z.infer<typeof addContactIssueNoteSchema>;
