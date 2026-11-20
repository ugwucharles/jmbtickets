import { z } from "zod";
import { APP_CONFIG } from "@/constants";

export const bookingItemAttendeeSchema = z
  .object({
    attendeeName: z
      .string()
      .trim()
      .min(1, "Attendee name is required")
      .max(100)
      .optional(),
    attendeeEmail: z
      .string()
      .trim()
      .email("Invalid attendee email")
      .optional(),
  })
  .strict();

export const bookingItemSchema = z
  .object({
    ticketTypeId: z.string().trim().min(1, "Ticket type ID is required"),
    quantity: z
      .number({ invalid_type_error: "Quantity must be an integer" })
      .int("Quantity must be a whole number")
      .min(1, "Quantity must be at least 1")
      .max(
        APP_CONFIG.maxTicketsPerBooking,
        `Quantity cannot exceed ${APP_CONFIG.maxTicketsPerBooking} per tier`
      ),
    attendees: z.array(bookingItemAttendeeSchema).optional(),
  })
  .strict();

export const createBookingSchema = z
  .object({
    eventId: z.string().trim().min(1, "Event ID is required"),
    customerName: z
      .string()
      .trim()
      .min(2, "Customer full name is required")
      .max(120)
      .optional(),
    customerEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email("Valid customer email is required")
      .optional(),
    customerPhone: z.string().trim().max(30).optional().nullable(),
    items: z
      .array(bookingItemSchema)
      .min(1, "At least one ticket tier must be selected")
      .max(20, "Cannot select more than 20 ticket tiers in a single booking"),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict()
  .refine(
    (data) => {
      const seen = new Set<string>();
      for (const item of data.items) {
        if (seen.has(item.ticketTypeId)) return false;
        seen.add(item.ticketTypeId);
      }
      return true;
    },
    {
      message: "Duplicate ticket tiers are not allowed in the same booking request",
      path: ["items"],
    }
  )
  .refine(
    (data) => {
      const totalTickets = data.items.reduce((sum, item) => sum + item.quantity, 0);
      return totalTickets >= 1 && totalTickets <= APP_CONFIG.maxTicketsPerBooking;
    },
    {
      message: `Total tickets per booking must be between 1 and ${APP_CONFIG.maxTicketsPerBooking}`,
      path: ["items"],
    }
  );

export type BookingItemInput = z.infer<typeof bookingItemSchema>;
export type CreateBookingInput = z.infer<typeof createBookingSchema>;
