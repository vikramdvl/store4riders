import { z } from "zod";

export const contactCategoryEnum = z.enum([
  "order_issue",
  "payment_issue",
  "return_exchange",
  "product_sizing",
  "shipping_delay",
  "other",
]);

export const ORDER_REQUIRED_CATEGORIES = [
  "order_issue",
  "return_exchange",
  "shipping_delay",
] as const;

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

export const isValidContactOrderNumber = (val?: string | null): boolean => {
  if (!val || !val.trim()) return true;
  return /^(?=.*[A-Za-z0-9])[A-Za-z0-9#/_-]{3,50}$/.test(val.trim());
};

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
    .max(60, "Name cannot exceed 60 characters"),
  email: z
    .string()
    .trim()
    .email("Please provide a valid email address")
    .max(150, "Email cannot exceed 150 characters"),
  phone: z
    .string()
    .trim()
    .min(10, "Please enter a valid 10-digit Indian mobile number")
    .max(20, "Phone number cannot exceed 20 characters")
    .refine(isValidContactMobileNumber, {
      message: "Please enter a valid 10-digit Indian mobile number",
    }),
  orderNumber: z
    .string()
    .trim()
    .max(50, "Order number cannot exceed 50 characters")
    .refine(isValidContactOrderNumber, {
      message: "Please enter a valid order number (e.g. OD-S4R-2612100094)",
    })
    .optional()
    .or(z.literal("")),
  category: contactCategoryEnum.default("order_issue"),
  subject: z
    .string()
    .trim()
    .min(3, "Subject must be at least 3 characters")
    .max(100, "Subject cannot exceed 100 characters"),
  message: z
    .string()
    .trim()
    .min(10, "Please provide detailed description (at least 10 characters)")
    .max(2000, "Description cannot exceed 2000 characters"),
  captchaToken: z
    .string()
    .min(10, "Please complete the security check"),
  captchaAnswer: z
    .string()
    .trim()
    .min(1, "Please solve the math security check")
    .max(10, "Invalid security answer"),
}).superRefine((data, ctx) => {
  const trimmedOrder = data.orderNumber?.trim() || "";
  if (
    (ORDER_REQUIRED_CATEGORIES as readonly string[]).includes(data.category) &&
    !trimmedOrder
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["orderNumber"],
      message: "Order number is required for this issue category",
    });
    return;
  }

  if (trimmedOrder && data.phone) {
    const orderDigits = trimmedOrder.replace(/\D/g, "");
    const phoneDigits = data.phone.replace(/\D/g, "").slice(-10);
    if (
      orderDigits.length >= 10 &&
      phoneDigits.length === 10 &&
      orderDigits.slice(-10) === phoneDigits &&
      /^[+#\s\-()0-9]+$/.test(trimmedOrder)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["orderNumber"],
        message:
          "Order number cannot be the same as your phone number. Please enter a valid Order ID (e.g. OD-S4R-2612100094).",
      });
    }
  }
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
