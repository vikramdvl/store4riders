import { z } from "zod";
import { isValidPhoneNumber } from "libphonenumber-js";

const phoneValidation = z.string().optional().refine((val) => {
  if (!val) return true;
  const clean = val.replace(/\D/g, "").slice(-10);
  if (clean.length === 10) {
    if (/^(\d)\1{9}$/.test(clean) || clean === "1234567890" || clean === "0123456789") return false;
    if (!/^[6-9]/.test(clean)) return false;
  }
  try {
    return isValidPhoneNumber(val);
  } catch (e) {
    return false;
  }
}, "Please enter a valid mobile number (dummy or repeating numbers like 7777777777 are not accepted)");

const USER_ROLES = [
  "super_admin",
  "admin",
  "logistic",
  "customer_care",
  "product_manager",
  "order_manager",
  "marketing_manager",
  "customer_support",
  "customer"
] as const;

export const userRoleSchema = z.enum(USER_ROLES);

export const updateUserRoleSchema = z.object({
  role: userRoleSchema,
});

export const createStaffUserSchema = z.object({
  email: z.string().email().max(255, "Email is too long"),
  password: z.string().min(8, "Password must be at least 8 characters long").max(100, "Password is too long"),
  firstName: z.string().min(2, "First name must be at least 2 characters").max(50, "First name is too long"),
  lastName: z.string().max(50, "Last name is too long").optional().or(z.literal('')),
  phone: z.string().optional(),
  role: z.enum(["admin", "logistic", "customer_care", "product_manager", "order_manager", "marketing_manager", "customer_support"]),
});

const addressRegex = /^[a-zA-Z0-9\s\-,.'/#&():]+$/;
const addressMessage = "Can only contain letters, numbers, spaces, and basic punctuation (-,.'/#&():)";

export const addressSchema = z.object({
  street: z.string().min(3).max(255).regex(addressRegex, addressMessage),
  city: z.string().min(2).max(100).regex(addressRegex, addressMessage),
  state: z.string().min(2).max(100).regex(addressRegex, addressMessage),
  pincode: z.string().regex(/^[a-zA-Z0-9\s-]{3,10}$/, "Invalid postal code format"),
  country: z.string().min(2).max(100).regex(addressRegex, addressMessage),
  isDefault: z.boolean().default(false),
});

const nameRegex = /^[a-zA-Z\s\-']+$/;
const nameMessage = "Name can only contain letters, spaces, hyphens, and apostrophes";

export const PASSWORD_SYMBOL_REGEX = /[^A-Za-z0-9\s]/;

export const strongPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters long")
  .max(100, "Password is too long")
  .regex(/[a-z]/, "Password must contain at least 1 lowercase letter")
  .regex(/[A-Z]/, "Password must contain at least 1 uppercase letter")
  .regex(/\d/, "Password must contain at least 1 number")
  .regex(PASSWORD_SYMBOL_REGEX, "Password must contain at least 1 special character");

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Please enter a valid 6-digit verification code");

export const sendRegisterOtpSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(255, "Email is too long"),
  orderNumber: z.string().trim().min(1).max(64).optional(),
  guestToken: z.string().trim().min(1).max(256).optional(),
});

export const checkEmailSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(255, "Email is too long"),
});

export const registerSchema = z.object({
  email: z.string().trim().email().max(255, "Email is too long"),
  password: strongPasswordSchema,
  firstName: z.string().min(2, "First name must be at least 2 characters").max(50, "First name is too long").regex(nameRegex, nameMessage),
  lastName: z.literal('').or(z.string().max(50, "Last name is too long").regex(nameRegex, nameMessage)).optional(),
  phone: phoneValidation,
  otp: otpCodeSchema,
});

export const loginSchema = z.object({
  email: z.string().email().max(255, "Email is too long"),
  password: z.string().min(1, "Password is required").max(100, "Password is too long"),
  scope: z.enum(["customer", "admin"]).optional(),
});

export const updateProfileSchema = z.object({
  firstName: z.string().min(2).max(50).regex(nameRegex, nameMessage).optional(),
  lastName: z.literal('').or(z.string().max(50, "Last name is too long").regex(nameRegex, nameMessage)).optional(),
  phone: phoneValidation,
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(255, "Email is too long"),
  scope: z.enum(["customer", "admin"]).optional(),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(1, "Token is required").max(128, "Invalid token"),
  password: strongPasswordSchema,
  scope: z.enum(["customer", "admin"]).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: strongPasswordSchema,
  confirmPassword: z.string().min(1, "Please confirm your new password"),
})
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "New password must be different from your current password",
    path: ["newPassword"],
  });

export const adminSetStaffPasswordSchema = z.object({
  password: strongPasswordSchema,
});

export const requestEmailChangeOtpSchema = z.object({
  newEmail: z.string().trim().email("Please enter a valid email address").max(255, "Email is too long"),
  currentPassword: z.string().min(1, "Current password is required").max(100, "Password is too long"),
});

export const confirmEmailChangeSchema = z.object({
  newEmail: z.string().trim().email("Please enter a valid email address").max(255, "Email is too long"),
  otp: otpCodeSchema,
});

export const forgotPasswordOtpResetSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(255, "Email is too long"),
  otp: otpCodeSchema,
  password: strongPasswordSchema,
  scope: z.enum(["customer", "admin"]).optional(),
});

export const adminForgotPasswordOtpResetSchema = forgotPasswordOtpResetSchema;

export type SendRegisterOtpInput = z.infer<typeof sendRegisterOtpSchema>;
export type CheckEmailInput = z.infer<typeof checkEmailSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type UpdateUserRoleInput = z.infer<typeof updateUserRoleSchema>;
export type AddressInput = z.infer<typeof addressSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type AdminSetStaffPasswordInput = z.infer<typeof adminSetStaffPasswordSchema>;
export type RequestEmailChangeOtpInput = z.infer<typeof requestEmailChangeOtpSchema>;
export type ConfirmEmailChangeInput = z.infer<typeof confirmEmailChangeSchema>;
export type ForgotPasswordOtpResetInput = z.infer<typeof forgotPasswordOtpResetSchema>;
export type AdminForgotPasswordOtpResetInput = z.infer<typeof adminForgotPasswordOtpResetSchema>;
