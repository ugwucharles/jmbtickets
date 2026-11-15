import { z } from "zod";
import { EventStatus } from "@prisma/client";

export const ticketTypeInputSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().trim().min(1, "Ticket type name is required").max(100),
    description: z.string().trim().max(500).optional().nullable(),
    price: z.number().min(0, "Price must be greater than or equal to 0"),
    currency: z.string().trim().length(3, "Currency code must be 3 characters").default("USD"),
    totalCapacity: z.number().int().min(1, "Capacity must be at least 1"),
    minPerBooking: z.number().int().min(1, "Minimum per booking must be at least 1").default(1),
    maxPerBooking: z.number().int().min(1, "Maximum per booking must be at least 1").default(10),
    salesStartAt: z.string().datetime().optional().nullable(),
    salesEndAt: z.string().datetime().optional().nullable(),
    isActive: z.boolean().default(true),
  })
  .refine(
    (data) => data.minPerBooking <= data.maxPerBooking,
    {
      message: "Minimum quantity per booking cannot exceed maximum quantity",
      path: ["minPerBooking"],
    }
  )
  .refine(
    (data) => {
      if (data.salesStartAt && data.salesEndAt) {
        return new Date(data.salesEndAt) >= new Date(data.salesStartAt);
      }
      return true;
    },
    {
      message: "Ticket sales end date must be after or equal to sales start date",
      path: ["salesEndAt"],
    }
  );

export const eventBaseSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
  slug: z
    .string()
    .trim()
    .min(3, "Slug must be at least 3 characters")
    .max(100)
    .regex(
      /^[a-z0-9-]+$/,
      "Slug must only contain lowercase alphanumeric characters and hyphens"
    )
    .optional(),
  description: z.string().trim().optional().nullable(),
  category: z.string().trim().min(1).default("General"),
  venue: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
  city: z.string().trim().optional().nullable(),
  country: z.string().trim().optional().nullable(),
  isOnline: z.boolean().default(false),
  onlineStreamUrl: z
    .string()
    .trim()
    .url("Please provide a valid stream URL")
    .optional()
    .nullable()
    .or(z.literal("")),
  startsAt: z.string().datetime("Please provide a valid ISO start date and time"),
  endsAt: z.string().datetime("Please provide a valid ISO end date and time"),
  bannerUrl: z
    .string()
    .trim()
    .url("Please provide a valid image URL")
    .optional()
    .nullable()
    .or(z.literal("")),
  currency: z.string().trim().length(3).default("USD"),
  status: z.nativeEnum(EventStatus).default(EventStatus.DRAFT),
  ticketTypes: z.array(ticketTypeInputSchema).optional(),
});

export const createEventSchema = eventBaseSchema.refine(
  (data) => new Date(data.endsAt) > new Date(data.startsAt),
  {
    message: "Event end date and time must be after the start date and time",
    path: ["endsAt"],
  }
);

export const updateEventSchema = eventBaseSchema.partial().refine(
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

export const updateEventStatusSchema = z.object({
  status: z.nativeEnum(EventStatus),
});

export type TicketTypeInput = z.infer<typeof ticketTypeInputSchema>;
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type UpdateEventStatusInput = z.infer<typeof updateEventStatusSchema>;
