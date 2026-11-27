import { z } from "zod";
import { UserRole } from "@prisma/client";
import { isValidOptionalOrganizerAvatar } from "@/lib/media/avatar-image";

const SPAM_OR_HTML_PATTERN =
  /[<>]|https?:\/\/|www\.|href\s*=|javascript:|hs=[a-f0-9]{16,}/i;

export function isCleanDisplayName(value: string): boolean {
  return !SPAM_OR_HTML_PATTERN.test(value);
}

const cleanNameError = "Cannot contain HTML tags, links, or promotional URLs.";

export const registerSchema = z
  .object({
    firstName: z
      .string()
      .trim()
      .min(1, "First name is required")
      .max(50)
      .refine(isCleanDisplayName, cleanNameError),
    lastName: z
      .string()
      .trim()
      .min(1, "Last name is required")
      .max(50)
      .refine(isCleanDisplayName, cleanNameError),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters long")
      .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
      .regex(/[a-z]/, "Password must contain at least one lowercase letter")
      .regex(/[0-9]/, "Password must contain at least one number"),
    passwordConfirmation: z.string().min(1, "Password confirmation is required"),
    phone: z.string().trim().optional(),
    accountType: z.enum(["CUSTOMER", "ORGANIZER"]).optional(),
    organizationName: z
      .string()
      .trim()
      .max(100)
      .refine((v) => !v || isCleanDisplayName(v), cleanNameError)
      .optional(),
    logoUrl: z
      .string()
      .trim()
      .max(750_000, "Avatar image is too large.")
      .optional()
      .nullable()
      .refine(
        isValidOptionalOrganizerAvatar,
        "Avatar must be a valid PNG, JPEG, or WebP image (512 KB max)."
      ),
    // Client-supplied role is never trusted; accepted only to safely ignore legacy/tampered payloads
    role: z.nativeEnum(UserRole).optional(),
  })
  .strict()
  .refine((data) => data.password === data.passwordConfirmation, {
    message: "Passwords do not match",
    path: ["passwordConfirmation"],
  })
  .refine(
    (data) =>
      data.accountType !== "ORGANIZER" ||
      Boolean(data.organizationName && data.organizationName.trim().length >= 2),
    {
      message: "Organization name (at least 2 characters) is required for organizer accounts",
      path: ["organizationName"],
    }
  );

export const loginSchema = z
  .object({
    email: z
      .string()
      .trim()
      .min(1, "Please provide your email address or username"),
    password: z.string().min(1, "Password is required"),
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1, "Reset token is required"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters long")
      .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
      .regex(/[a-z]/, "Password must contain at least one lowercase letter")
      .regex(/[0-9]/, "Password must contain at least one number"),
    passwordConfirmation: z.string().min(1, "Password confirmation is required"),
  })
  .strict()
  .refine((data) => data.password === data.passwordConfirmation, {
    message: "Passwords do not match",
    path: ["passwordConfirmation"],
  });

export const verifyEmailSchema = z
  .object({
    token: z.string().min(1, "Verification token is required"),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters long")
      .max(128, "New password must be at most 128 characters long")
      .regex(/[A-Z]/, "New password must contain at least one uppercase letter")
      .regex(/[a-z]/, "New password must contain at least one lowercase letter")
      .regex(/[0-9]/, "New password must contain at least one number"),
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "New password must be different from your current password",
    path: ["newPassword"],
  });

export const updateAccountProfileSchema = z
  .object({
    firstName: z
      .string()
      .trim()
      .min(1, "First name is required")
      .max(50, "First name must be at most 50 characters")
      .refine(isCleanDisplayName, cleanNameError),
    lastName: z
      .string()
      .trim()
      .min(1, "Last name is required")
      .max(50, "Last name must be at most 50 characters")
      .refine(isCleanDisplayName, cleanNameError),
    phone: z
      .string()
      .trim()
      .max(30, "Phone number must be at most 30 characters")
      .optional()
      .nullable()
      .transform((val) => (val && val.length > 0 ? val : null)),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type UpdateAccountProfileInput = z.infer<typeof updateAccountProfileSchema>;
