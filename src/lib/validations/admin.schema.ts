import { z } from "zod";
import { PaymentProvider } from "@prisma/client";

export const adminOrganizerListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  verified: z.enum(["ALL", "VERIFIED", "UNVERIFIED"]).default("ALL"),
  status: z.enum(["ALL", "ACTIVE", "SUSPENDED"]).default("ALL"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminOrganizerActionSchema = z
  .object({
    action: z.enum(["VERIFY", "UNVERIFY", "SUSPEND", "REACTIVATE"]),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.action !== "SUSPEND" ||
      Boolean(data.reason && data.reason.trim().length >= 3),
    {
      message: "A suspension reason (at least 3 characters) is required when suspending an organizer.",
      path: ["reason"],
    }
  );

export const adminAnalyticsQuerySchema = z.object({
  range: z.enum(["7d", "30d", "90d", "all"]).default("30d"),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export const staffAssignmentCreateSchema = z
  .object({
    organizerId: z.string().trim().min(1).optional(),
    eventId: z.string().trim().min(1).optional().nullable(),
    userId: z.string().trim().min(1).optional(),
    email: z.string().trim().toLowerCase().email("Valid staff email is required").optional(),
    firstName: z.string().trim().min(1).max(50).optional(),
    lastName: z.string().trim().min(1).max(50).optional(),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters long")
      .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
      .regex(/[a-z]/, "Password must contain at least one lowercase letter")
      .regex(/[0-9]/, "Password must contain at least one number")
      .optional(),
  })
  .strict()
  .refine((data) => Boolean(data.userId || data.email), {
    message: "Either an existing staff userId or email is required.",
    path: ["email"],
  });

export const adminPaymentAccountUpdateSchema = z
  .object({
    isVerified: z.boolean().optional(),
    isPayoutEligible: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    verifyWithProvider: z.boolean().optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const organizerPaymentAccountUpdateSchema = z
  .object({
    isDefault: z.boolean().optional(),
    verifyWithProvider: z.boolean().optional(),
  })
  .strict();

export const adminPaymentAccountListQuerySchema = z.object({
  organizerId: z.string().trim().optional(),
  provider: z.nativeEnum(PaymentProvider).optional(),
  search: z.string().trim().max(120).optional(),
});

export type AdminOrganizerActionInput = z.infer<typeof adminOrganizerActionSchema>;
export type AdminAnalyticsQueryInput = z.infer<typeof adminAnalyticsQuerySchema>;
export type StaffAssignmentCreateInput = z.infer<typeof staffAssignmentCreateSchema>;
export type AdminPaymentAccountUpdateInput = z.infer<typeof adminPaymentAccountUpdateSchema>;
export type OrganizerPaymentAccountUpdateInput = z.infer<typeof organizerPaymentAccountUpdateSchema>;
