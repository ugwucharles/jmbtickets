import { z } from "zod";
import { PaymentProvider } from "@prisma/client";
import { isCleanDisplayName } from "@/lib/validations/auth.schema";
import { isValidOptionalOrganizerAvatar } from "@/lib/media/avatar-image";

export const adminOrganizerListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  verified: z.enum(["ALL", "VERIFIED", "UNVERIFIED"]).default("ALL"),
  status: z.enum(["ALL", "ACTIVE", "SUSPENDED"]).default("ALL"),
  qrAccess: z.enum(["ALL", "APPROVED", "PENDING", "NONE"]).default("ALL"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

const optionalCleanUrlOrEmpty = z
  .string()
  .trim()
  .max(300, "Website URL is too long.")
  .optional()
  .nullable()
  .transform((val) => {
    const trimmed = val?.trim();
    return trimmed ? trimmed : null;
  })
  .refine(
    (val) => val === null || /^https?:\/\/.+/i.test(val),
    "Website URL must start with https:// or http://"
  );

export const adminOrganizerActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.enum(["VERIFY", "UNVERIFY", "REACTIVATE"]),
      reason: z.string().trim().max(500).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("SUSPEND"),
      reason: z
        .string()
        .trim()
        .min(
          3,
          "A suspension reason (at least 3 characters) is required when suspending an organizer."
        )
        .max(500),
    })
    .strict(),
  z
    .object({
      action: z.literal("UPDATE_PROFILE"),
      organizationName: z
        .string()
        .trim()
        .min(2, "Organization name must be at least 2 characters.")
        .max(120, "Organization name must be at most 120 characters.")
        .refine(
          isCleanDisplayName,
          "Organization name cannot contain HTML tags or links."
        ),
      firstName: z
        .string()
        .trim()
        .min(1, "Owner first name is required.")
        .max(60)
        .refine(isCleanDisplayName, "First name cannot contain HTML tags or links."),
      lastName: z
        .string()
        .trim()
        .min(1, "Owner last name is required.")
        .max(60)
        .refine(isCleanDisplayName, "Last name cannot contain HTML tags or links."),
      email: z
        .string()
        .trim()
        .toLowerCase()
        .email("Please provide a valid login email address."),
      username: z
        .string()
        .trim()
        .max(40, "Username must be at most 40 characters.")
        .optional()
        .nullable()
        .transform((val) => {
          const trimmed = val?.trim();
          return trimmed ? trimmed : null;
        })
        .refine(
          (val) =>
            val === null ||
            (val.length >= 3 && /^[a-zA-Z0-9._-]+$/.test(val)),
          {
            message:
              "Username must be at least 3 characters and contain only letters, numbers, dots, underscores, or hyphens.",
          }
        ),
      contactEmail: z
        .string()
        .trim()
        .toLowerCase()
        .email("Contact email must be a valid email address."),
      contactPhone: z
        .string()
        .trim()
        .max(30)
        .optional()
        .nullable()
        .transform((val) => {
          const trimmed = val?.trim();
          return trimmed ? trimmed : null;
        }),
      website: optionalCleanUrlOrEmpty,
      description: z
        .string()
        .trim()
        .max(1500, "Description must be at most 1500 characters.")
        .optional()
        .nullable()
        .transform((val) => {
          const trimmed = val?.trim();
          return trimmed ? trimmed : null;
        }),
    })
    .strict(),
  z
    .object({
      action: z.literal("RESET_PASSWORD"),
      newPassword: z
        .string()
        .min(8, "New password must be at least 8 characters long.")
        .max(128, "New password must be at most 128 characters long.")
        .regex(/[A-Z]/, "Password must contain at least one uppercase letter.")
        .regex(/[a-z]/, "Password must contain at least one lowercase letter.")
        .regex(/[0-9]/, "Password must contain at least one number."),
      revokeExistingSessions: z.boolean().default(true),
    })
    .strict(),
]);

export const adminCreateOrganizerSchema = z
  .object({
    organizationName: z
      .string()
      .trim()
      .min(2, "Organization name must be at least 2 characters.")
      .max(120, "Organization name must be at most 120 characters.")
      .refine(
        isCleanDisplayName,
        "Organization name cannot contain HTML tags or links."
      ),
    firstName: z
      .string()
      .trim()
      .min(1, "Owner first name is required.")
      .max(60)
      .refine(isCleanDisplayName, "First name cannot contain HTML tags or links."),
    lastName: z
      .string()
      .trim()
      .min(1, "Owner last name is required.")
      .max(60)
      .refine(isCleanDisplayName, "Last name cannot contain HTML tags or links."),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Please provide a valid login email address."),
    username: z
      .string()
      .trim()
      .max(40, "Username must be at most 40 characters.")
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined))
      .refine(
        (val) =>
          val === undefined ||
          (val.length >= 3 && /^[a-zA-Z0-9._-]+$/.test(val)),
        {
          message:
            "Username must be at least 3 characters and contain only letters, numbers, dots, underscores, or hyphens.",
        }
      ),
    phone: z
      .string()
      .trim()
      .max(30)
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    contactEmail: z
      .string()
      .trim()
      .toLowerCase()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined))
      .refine(
        (val) =>
          val === undefined || z.string().email().safeParse(val).success,
        { message: "Contact email must be a valid email address." }
      ),
    contactPhone: z
      .string()
      .trim()
      .max(30)
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters long.")
      .max(128, "Password must be at most 128 characters long.")
      .regex(/[A-Z]/, "Password must contain at least one uppercase letter.")
      .regex(/[a-z]/, "Password must contain at least one lowercase letter.")
      .regex(/[0-9]/, "Password must contain at least one number."),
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
    isVerified: z.boolean().default(true),
    grantQrAccess: z.boolean().default(false),
  })
  .strict();

export const adminAnalyticsQuerySchema = z.object({
  range: z.enum(["7d", "30d", "90d", "all"]).default("30d"),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export const staffAssignmentCreateSchema = z
  .object({
    organizerId: z.string().trim().min(1).optional(),
    eventId: z
      .string()
      .trim()
      .optional()
      .nullable()
      .transform((val) => (val && val.length > 0 ? val : null)),
    userId: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Valid staff email is required")
      .optional(),
    firstName: z
      .string()
      .trim()
      .max(50, "First name must be at most 50 characters")
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    lastName: z
      .string()
      .trim()
      .max(50, "Last name must be at most 50 characters")
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    password: z
      .string()
      .max(128, "Password must be at most 128 characters")
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined))
      .refine((val) => val === undefined || val.length >= 6, {
        message: "Password must be at least 6 characters long",
      }),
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
export type AdminCreateOrganizerInput = z.infer<typeof adminCreateOrganizerSchema>;
export type AdminAnalyticsQueryInput = z.infer<typeof adminAnalyticsQuerySchema>;
export type StaffAssignmentCreateInput = z.infer<typeof staffAssignmentCreateSchema>;
export type AdminPaymentAccountUpdateInput = z.infer<typeof adminPaymentAccountUpdateSchema>;
export type OrganizerPaymentAccountUpdateInput = z.infer<typeof organizerPaymentAccountUpdateSchema>;
