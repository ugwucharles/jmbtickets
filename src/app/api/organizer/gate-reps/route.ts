import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import {
  GATE_REP_ORDER_INCLUDE,
  getGateRepPricing,
  serializeGateRepOrder,
} from "@/lib/staff/gate-rep-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/organizer/gate-reps
 * Returns current JMB Gate Representative unit pricing (default ₦30,000),
 * the authenticated organizer's gate rep bookings, and their events.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id, user);

  const [pricing, orders, events] = await Promise.all([
    getGateRepPricing(),
    prisma.gateRepOrder.findMany({
      where: { organizerId: profile.id },
      orderBy: { createdAt: "desc" },
      include: GATE_REP_ORDER_INCLUDE,
    }),
    prisma.event.findMany({
      where: {
        organizerId: profile.id,
        status: { notIn: ["CANCELLED", "ARCHIVED"] },
      },
      orderBy: { startsAt: "desc" },
      select: {
        id: true,
        title: true,
        startsAt: true,
        venue: true,
        city: true,
        status: true,
      },
    }),
  ]);

  const res = apiSuccess({
    unitPriceNgn: pricing.unitPriceNgn,
    currency: pricing.currency,
    defaultContactPhone: profile.contactPhone || user.phone || "",
    defaultContactEmail: profile.contactEmail || user.email,
    orders: orders.map(serializeGateRepOrder),
    events: events.map((e) => ({
      ...e,
      startsAt: e.startsAt.toISOString(),
    })),
  });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
