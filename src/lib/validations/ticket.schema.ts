import { z } from "zod";

export const scanTicketSchema = z.object({
  eventId: z.string().min(1, "Event ID is required"),
  ticketNumber: z.string().min(1, "Ticket number is required"),
  secureHash: z.string().min(16, "Valid secure hash is required").optional(),
  signature: z.string().min(10, "Valid cryptographic signature is required").optional(),
  keyId: z.string().optional(),
  deviceId: z.string().optional(),
  location: z.string().optional(),
  notes: z.string().optional(),
}).refine(
  (data) => Boolean(data.secureHash || data.signature),
  {
    message: "Either secureHash or cryptographic signature must be provided for verification",
    path: ["signature"],
  }
);

export const updateTicketAttendeeSchema = z.object({
  attendeeName: z.string().trim().min(1, "Attendee name is required").max(100),
  attendeeEmail: z.string().trim().email("Invalid attendee email"),
});

export type ScanTicketInput = z.infer<typeof scanTicketSchema>;
export type UpdateTicketAttendeeInput = z.infer<typeof updateTicketAttendeeSchema>;
