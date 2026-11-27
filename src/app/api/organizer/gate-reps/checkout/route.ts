import crypto from "crypto";
import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import {
  EventService,
  getOrCreateOrganizerProfile,
} from "@/lib/events/event-service";
import {
  getGateRepPricing,
  MAX_GATE_REPS_PER_ORDER,
} from "@/lib/staff/gate-rep-service";
import { PaystackGatewayAdapter } from "@/lib/payments/payment-providers";
import { BadRequestError, ForbiddenError, NotFoundError } from "@/lib/api/api-error";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

const checkoutSchema = z.object({
  eventId: z.string().trim().min(1, "Please select an event."),
  repCount: z
    .number()
    .int("Number of representatives must be a whole number.")
    .min(1, "Select at least 1 representative.")
    .max(
      MAX_GATE_REPS_PER_ORDER,
      `Maximum ${MAX_GATE_REPS_PER_ORDER} representatives per booking.`
    ),
  contactPhone: z
    .string()
    .trim()
    .min(7, "Please provide a valid phone number so JMB can reach you."),
  notes: z.string().trim().max(500).optional(),
  returnPath: z.enum(["/scanner", "/organizer/staff"]).optional(),
});

/**
 * POST /api/organizer/gate-reps/checkout
 * Creates a PENDING GateRepOrder with authoritative server-side pricing
 * (default ₦30,000 per representative) and initializes Paystack checkout.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id, user);
  const isAdmin =
    user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
  await EventService.assertOrganizerVerifiedAndNotSuspended(profile.id, isAdmin);

  const body = await req.json();
  const parsed = checkoutSchema.parse(body);

  const event = await prisma.event.findUnique({
    where: { id: parsed.eventId },
    select: {
      id: true,
      title: true,
      organizerId: true,
      status: true,
    },
  });

  if (!event) {
    throw new NotFoundError("Selected event was not found.");
  }

  if (!isAdmin && event.organizerId !== profile.id) {
    throw new ForbiddenError(
      "You can only hire gate representatives for your own events."
    );
  }

  if (event.status === "CANCELLED" || event.status === "ARCHIVED") {
    throw new BadRequestError(
      "Gate representatives cannot be booked for cancelled or archived events."
    );
  }

  const pricing = await getGateRepPricing();
  const totalAmountKobo = pricing.unitPriceKobo * BigInt(parsed.repCount);

  const randomCode = crypto.randomBytes(4).toString("hex").toUpperCase();
  const orderReference = `JMB-REP-${randomCode}`;
  const paystackReference = `${orderReference}-${Date.now()}`;

  const contactName =
    profile.organizationName ||
    `${user.firstName || ""} ${user.lastName || ""}`.trim() ||
    user.email;
  const contactEmail = (profile.contactEmail || user.email).toLowerCase();

  const order = await prisma.gateRepOrder.create({
    data: {
      orderReference,
      paystackReference,
      organizerId: profile.id,
      eventId: event.id,
      repCount: parsed.repCount,
      unitPriceKobo: pricing.unitPriceKobo,
      totalAmountKobo,
      currency: pricing.currency,
      contactName,
      contactEmail,
      contactPhone: parsed.contactPhone,
      notes: parsed.notes?.trim() || null,
      status: "PENDING",
    },
  });

  const appOrigin =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ||
    req.nextUrl.origin;
  const safeReturnPath = parsed.returnPath || "/scanner";
  const callbackUrl = `${appOrigin}${safeReturnPath}?rep_ref=${encodeURIComponent(
    paystackReference
  )}&verify_rep=1`;

  const gateway = new PaystackGatewayAdapter();
  const initResult = await gateway.initializeTransaction({
    reference: paystackReference,
    amountMinorUnits: Number(totalAmountKobo),
    currency: pricing.currency,
    customerEmail: order.contactEmail,
    customerName: order.contactName,
    customerPhone: order.contactPhone,
    callbackUrl,
    metadata: {
      bookingId: order.id,
      bookingReference: order.orderReference,
      eventId: event.id,
      organizerId: profile.id,
      expectedTicketCount: order.repCount,
      orderType: "GATE_REPRESENTATIVE",
      eventTitle: event.title,
      repCount: order.repCount,
    },
  });

  return apiSuccess(
    {
      orderReference: order.orderReference,
      paystackReference: order.paystackReference,
      checkoutUrl: initResult.checkoutUrl,
      repCount: order.repCount,
      unitPriceNgn: pricing.unitPriceNgn,
      totalAmountNgn: Number(totalAmountKobo) / 100,
    },
    undefined,
    201
  );
});
