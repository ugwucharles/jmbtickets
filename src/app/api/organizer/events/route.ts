import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { setEventCountdownEnabled } from "@/lib/events/event-countdown-settings";
import { setEventScheduleAndDiscount } from "@/lib/events/event-schedule-and-discount";
import { FinancialReportingService } from "@/lib/finance/financial-reporting-service";
import { createEventSchema } from "@/lib/validations/event.schema";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";
import { EventStatus, UserRole } from "@prisma/client";
import { revalidateStorefrontPaths } from "@/lib/cache/revalidate-storefront";

export const dynamic = "force-dynamic";

const VALID_EVENT_STATUSES = new Set<string>(Object.values(EventStatus));

/**
 * GET /api/organizer/events
 * Lists events belonging strictly to the authenticated organizer.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await requireOrganizerRole(bearerToken);
  const organizerProfile = await getOrCreateOrganizerProfile(user.id, user);

  const { searchParams } = req.nextUrl;
  const statusParam = searchParams.get("status");
  if (statusParam && !VALID_EVENT_STATUSES.has(statusParam)) {
    throw new BadRequestError(`Invalid event status filter: ${statusParam}`);
  }

  const search = searchParams.get("search") || undefined;
  const eventTypeParam = searchParams.get("event_type")?.trim().toLowerCase();
  if (eventTypeParam && eventTypeParam !== "venue" && eventTypeParam !== "online") {
    throw new BadRequestError(`Invalid event_type filter: ${eventTypeParam}`);
  }
  const page = parseInt(searchParams.get("page") || "1", 10);
  const pageSize = parseInt(searchParams.get("pageSize") || "10", 10);

  const result = await EventService.getOrganizerEvents(organizerProfile.id, {
    status: (statusParam as EventStatus) || undefined,
    isOnline:
      eventTypeParam === "online"
        ? true
        : eventTypeParam === "venue"
        ? false
        : undefined,
    search,
    page: Number.isFinite(page) ? page : 1,
    pageSize: Number.isFinite(pageSize) ? pageSize : 10,
  });

  const eventIds = result.events.map((e) => e.id);
  const salesByEventMap = new Map<
    string,
    {
      ticketsSold: number;
      completedOrders: number;
      grossSalesKobo: string;
      organizerProceedsKobo: string;
    }
  >();

  if (eventIds.length > 0) {
    const overview = await FinancialReportingService.getOrganizerSalesOverview(
      organizerProfile.id,
      eventIds
    );
    for (const row of overview.salesByEvent) {
      salesByEventMap.set(row.eventId, {
        ticketsSold: row.ticketsSold,
        completedOrders: row.completedOrders,
        grossSalesKobo: row.grossSalesKobo,
        organizerProceedsKobo: row.organizerProceedsKobo,
      });
    }
  }

  const enrichedEvents = result.events.map((ev) => ({
    ...ev,
    sales: salesByEventMap.get(ev.id) ?? {
      ticketsSold: 0,
      completedOrders: 0,
      grossSalesKobo: "0",
      organizerProceedsKobo: "0",
    },
  }));

  const res = apiSuccess(enrichedEvents, result.meta);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});

/**
 * POST /api/organizer/events
 * Creates a new event with initial ticket types under the organizer's profile.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await requireOrganizerRole(bearerToken);
  const organizerProfile = await getOrCreateOrganizerProfile(user.id, user);

  const body = await req.json();
  const validated = createEventSchema.parse(body);
  const {
    countdownEnabled,
    dateType,
    eventDates,
    earlyBirdDiscount,
    earlyBirdScope,
    ticketTypeDiscounts,
    ticketInstructions,
    ...eventPayload
  } = validated;

  const isAdmin =
    user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN;
  let createdTicketPairs: Array<{ inputIndex: number; ticketTypeId: string }> =
    [];
  const created = await EventService.createEvent(
    organizerProfile.id,
    eventPayload,
    isAdmin,
    (pairs) => {
      createdTicketPairs = pairs;
    }
  );

  const mappedTicketTypeDiscounts: Record<
    string,
    {
      enabled: boolean;
      discountType: "fixed" | "percentage";
      amount: number;
      endsAt: string;
    } | null
  > = {};
  if (ticketTypeDiscounts) {
    for (const [tid, cfg] of Object.entries(ticketTypeDiscounts)) {
      mappedTicketTypeDiscounts[tid] = cfg
        ? {
            enabled: cfg.enabled,
            discountType: cfg.discountType,
            amount: cfg.amount,
            endsAt: cfg.endsAt || "",
          }
        : null;
    }
  }
  if (eventPayload.ticketTypes && createdTicketPairs.length > 0) {
    for (const pair of createdTicketPairs) {
      const tierInput = eventPayload.ticketTypes[pair.inputIndex];
      if (tierInput?.earlyBirdDiscount !== undefined) {
        mappedTicketTypeDiscounts[pair.ticketTypeId] =
          tierInput.earlyBirdDiscount
            ? {
                enabled: tierInput.earlyBirdDiscount.enabled,
                discountType: tierInput.earlyBirdDiscount.discountType,
                amount: tierInput.earlyBirdDiscount.amount,
                endsAt: tierInput.earlyBirdDiscount.endsAt || "",
              }
            : null;
      }
    }
  }

  const effectiveCountdownEnabled =
    countdownEnabled !== undefined
      ? await setEventCountdownEnabled(created.id, countdownEnabled, user.id)
      : true;

  const scheduleAndDiscount = await setEventScheduleAndDiscount(
    created.id,
    {
      dateType: dateType ?? "single",
      eventDates: eventDates ?? [],
      earlyBirdDiscount: earlyBirdDiscount
        ? {
            enabled: earlyBirdDiscount.enabled,
            discountType: earlyBirdDiscount.discountType,
            amount: earlyBirdDiscount.amount,
            endsAt: earlyBirdDiscount.endsAt || "",
          }
        : null,
      earlyBirdScope: earlyBirdScope ?? "all",
      ticketTypeDiscounts: mappedTicketTypeDiscounts,
      ticketInstructions: ticketInstructions ?? null,
    },
    user.id
  );

  revalidateStorefrontPaths(created.slug);

  return apiSuccess(
    {
      ...created,
      countdownEnabled: effectiveCountdownEnabled,
      ...scheduleAndDiscount,
    },
    undefined,
    201
  );
});
