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

export const scannerVerifySchema = z
  .object({
    eventId: z.string().trim().min(1, "Event ID is required"),
    qrPayload: z.string().trim().optional(),
    ticketNumber: z.string().trim().optional(),
    deviceId: z.string().trim().max(120).optional(),
    location: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.qrPayload || data.ticketNumber), {
    message: "Either a scanned QR payload or a ticket number must be provided.",
    path: ["qrPayload"],
  });

export const updateTicketAttendeeSchema = z.object({
  attendeeName: z.string().trim().min(1, "Attendee name is required").max(100),
  attendeeEmail: z.string().trim().email("Invalid attendee email"),
});

export type ScanTicketInput = z.infer<typeof scanTicketSchema>;
export type ScannerVerifyInput = z.infer<typeof scannerVerifySchema>;
export type UpdateTicketAttendeeInput = z.infer<typeof updateTicketAttendeeSchema>;
