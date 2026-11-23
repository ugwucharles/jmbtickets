import { z } from "zod";
import { UserRole } from "@prisma/client";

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

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
