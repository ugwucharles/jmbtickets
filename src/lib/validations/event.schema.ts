import { z } from "zod";
import { EventStatus } from "@prisma/client";
import { SUPPORTED_CURRENCIES, DEFAULT_CURRENCY } from "@/constants";
import { validateUploadedBannerDataUrl } from "@/lib/events/banner-image";
import { feePayerSchema } from "./finance.schema";

export const supportedCurrencySchema = z.preprocess(
  (val) => (typeof val === "string" ? val.trim().toUpperCase() : val),
  z.enum(SUPPORTED_CURRENCIES, {
    errorMap: () => ({
      message: `Unsupported currency. Allowed currencies: ${SUPPORTED_CURRENCIES.join(", ")}`,
    }),
  })
);

export const priceAmountSchema = z
  .number({ invalid_type_error: "Price must be a valid number" })
  .finite("Price must be a finite number")
  .min(0, "Price must be greater than or equal to 0")
  .max(99999999.99, "Price exceeds maximum supported value")
  .refine(
    (val) => {
      // Reject numbers with more than 2 decimal places
      const str = val.toString();
      if (str.includes("e") || str.includes("E")) return false;
      const parts = str.split(".");
      return parts.length === 1 || parts[1].length <= 2;
    },
    {
      message: "Price can have at most 2 decimal places",
    }
  )
  .transform((val) => Math.round(val * 100) / 100);

export const earlyBirdDiscountInputSchema = z
  .object({
    enabled: z.boolean(),
    discountType: z.enum(["fixed", "percentage"]).default("fixed"),
    amount: z.number().min(0).max(99999999.99).default(0),
    endsAt: z.string().optional().nullable().default(""),
  })
  .optional()
  .nullable();

export const earlyBirdScopeSchema = z.enum(["all", "per_ticket"]);

export const ticketTypeDiscountsMapSchema = z
  .record(z.string().trim().min(1), earlyBirdDiscountInputSchema)
  .optional();

export const ticketTypeInputSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().trim().min(1, "Ticket type name is required").max(100),
    description: z.string().trim().max(500).optional().nullable(),
    price: priceAmountSchema,
    currency: supportedCurrencySchema.default(DEFAULT_CURRENCY),
    totalCapacity: z.number().int().min(1, "Capacity must be at least 1"),
    minPerBooking: z
      .number()
      .int()
      .min(1, "Minimum per booking must be at least 1")
      .default(1),
    maxPerBooking: z
      .number()
      .int()
      .min(1, "Maximum per booking must be at least 1")
      .max(100, "Maximum per booking cannot exceed 100")
      .default(10),
    salesStartAt: z.string().datetime().optional().nullable(),
    salesEndAt: z.string().datetime().optional().nullable(),
    isActive: z.boolean().default(true),
    earlyBirdDiscount: earlyBirdDiscountInputSchema,
  })
  .strict()
  .refine((data) => data.minPerBooking <= data.maxPerBooking, {
    message: "Minimum quantity per booking cannot exceed maximum quantity",
    path: ["minPerBooking"],
  })
  .refine((data) => data.minPerBooking <= data.totalCapacity, {
    message: "Minimum quantity per booking cannot exceed total ticket capacity",
    path: ["minPerBooking"],
  })
  .refine(
    (data) => {
      if (data.salesStartAt && data.salesEndAt) {
        return new Date(data.salesEndAt) > new Date(data.salesStartAt);
      }
      return true;
    },
    {
      message: "Ticket sales end date must be strictly after sales start date",
      path: ["salesEndAt"],
    }
  );

const slugFieldSchema = z
  .string()
  .trim()
  .min(3, "Slug must be at least 3 characters")
  .max(100)
  .regex(
    /^[a-z0-9-]+$/,
    "Slug must only contain lowercase alphanumeric characters and hyphens"
  );

const urlOrEmptySchema = (message: string) =>
  z
    .string()
    .trim()
    .url(message)
    .optional()
    .nullable()
    .or(z.literal(""));

export const bannerImageUploadSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null || val === "") return null;
    const verified = validateUploadedBannerDataUrl(val);
    if (!verified.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: verified.message,
      });
      return z.NEVER;
    }
    return verified.normalizedDataUrl;
  });

export const eventDateSlotSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    startsAt: z
      .string()
      .datetime("Each schedule row must have a valid start date and time"),
    endsAt: z
      .string()
      .datetime("Each schedule row must have a valid end date and time"),
  })
  .refine((slot) => new Date(slot.endsAt) > new Date(slot.startsAt), {
    message: "Each schedule row's end time must be after its start time",
    path: ["endsAt"],
  });

export const eventBaseSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
  slug: slugFieldSchema.optional(),
  description: z.string().trim().optional().nullable(),
  category: z.string().trim().min(1).default("General"),
  venue: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
  city: z.string().trim().optional().nullable(),
  country: z.string().trim().optional().nullable(),
  isOnline: z.boolean().default(false),
  onlineStreamUrl: urlOrEmptySchema("Please provide a valid stream URL"),
  startsAt: z.string().datetime("Please provide a valid ISO start date and time"),
  endsAt: z.string().datetime("Please provide a valid ISO end date and time"),
  bannerUrl: bannerImageUploadSchema,
  feePayer: feePayerSchema.default("CUSTOMER_PAYS"),
  currency: supportedCurrencySchema.default(DEFAULT_CURRENCY),
  status: z.nativeEnum(EventStatus).default(EventStatus.DRAFT),
  countdownEnabled: z.boolean().optional(),
  dateType: z.enum(["single", "multiple"]).optional(),
  eventDates: z.array(eventDateSlotSchema).max(60).optional(),
  earlyBirdDiscount: earlyBirdDiscountInputSchema,
  earlyBirdScope: earlyBirdScopeSchema.optional(),
  ticketTypeDiscounts: ticketTypeDiscountsMapSchema,
  ticketInstructions: z.string().trim().max(2500).optional().nullable(),
  ticketTypes: z.array(ticketTypeInputSchema).optional(),
}).strict();

export const createEventSchema = eventBaseSchema
  .refine((data) => new Date(data.endsAt) > new Date(data.startsAt), {
    message: "Event end date and time must be after the start date and time",
    path: ["endsAt"],
  })
  .refine(
    (data) => {
      if (data.status === EventStatus.PUBLISHED) {
        return Boolean(
          data.ticketTypes &&
            data.ticketTypes.some((t) => t.isActive !== false)
        );
      }
      return true;
    },
    {
      message:
        "An event must have at least one active ticket type before it can be published",
      path: ["ticketTypes"],
    }
  )
  .refine(
    (data) => {
      if (!data.ticketTypes || data.ticketTypes.length === 0) return true;
      const eventEnd = new Date(data.endsAt);
      return data.ticketTypes.every((tt) => {
        if (tt.salesStartAt && new Date(tt.salesStartAt) >= eventEnd) {
          return false;
        }
        if (tt.salesEndAt && new Date(tt.salesEndAt) > eventEnd) {
          return false;
        }
        return true;
      });
    },
    {
      message: "Ticket sales start and end dates cannot be after the event ends",
      path: ["ticketTypes"],
    }
  );

/**
 * Partial update schema for existing events.
 * Intentionally omits `.default(...)` on optional fields so partial PATCH requests
 * never silently overwrite existing `currency`, `status`, `category`, or `isOnline` values.
 */
export const updateEventSchema = z
  .object({
    title: z.string().trim().min(3, "Title must be at least 3 characters").max(200).optional(),
    slug: slugFieldSchema.optional(),
    description: z.string().trim().optional().nullable(),
    category: z.string().trim().min(1).optional(),
    venue: z.string().trim().optional().nullable(),
    address: z.string().trim().optional().nullable(),
    city: z.string().trim().optional().nullable(),
    country: z.string().trim().optional().nullable(),
    isOnline: z.boolean().optional(),
    onlineStreamUrl: urlOrEmptySchema("Please provide a valid stream URL"),
    startsAt: z.string().datetime("Please provide a valid ISO start date and time").optional(),
    endsAt: z.string().datetime("Please provide a valid ISO end date and time").optional(),
    bannerUrl: bannerImageUploadSchema,
    feePayer: feePayerSchema.optional(),
    currency: supportedCurrencySchema.optional(),
    status: z.nativeEnum(EventStatus).optional(),
    countdownEnabled: z.boolean().optional(),
    dateType: z.enum(["single", "multiple"]).optional(),
    eventDates: z.array(eventDateSlotSchema).max(60).optional(),
    earlyBirdDiscount: earlyBirdDiscountInputSchema,
    earlyBirdScope: earlyBirdScopeSchema.optional(),
    ticketTypeDiscounts: ticketTypeDiscountsMapSchema,
    ticketInstructions: z.string().trim().max(2500).optional().nullable(),
    ticketTypes: z.array(ticketTypeInputSchema).optional(),
  })
  .strict()
  .refine(
    (data) => {
      if (data.startsAt && data.endsAt) {
        return new Date(data.endsAt) > new Date(data.startsAt);
      }
      return true;
    },
    {
      message: "Event end date and time must be after the start date and time",
      path: ["endsAt"],
    }
  );

export const updateEventStatusSchema = z
  .object({
    status: z.nativeEnum(EventStatus),
  })
  .strict();

export type TicketTypeInput = z.infer<typeof ticketTypeInputSchema>;
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type UpdateEventStatusInput = z.infer<typeof updateEventStatusSchema>;
