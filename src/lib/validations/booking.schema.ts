import { z } from "zod";

export const bookingItemAttendeeSchema = z.object({
  attendeeName: z.string().trim().min(1, "Attendee name is required").max(100).optional(),
  attendeeEmail: z.string().trim().email("Invalid attendee email").optional(),
});

export const bookingItemSchema = z.object({
  ticketTypeId: z.string().min(1, "Ticket type ID is required"),
  quantity: z.number().int().positive("Quantity must be at least 1").max(20),
  attendees: z.array(bookingItemAttendeeSchema).optional(),
});

export const createBookingSchema = z.object({
  eventId: z.string().min(1, "Event ID is required"),
  items: z
    .array(bookingItemSchema)
    .min(1, "At least one ticket must be selected"),
  notes: z.string().max(500).optional(),
});

export type BookingItemInput = z.infer<typeof bookingItemSchema>;
export type CreateBookingInput = z.infer<typeof createBookingSchema>;
