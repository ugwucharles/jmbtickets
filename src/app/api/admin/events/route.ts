import { NextRequest } from "next/server";
import { EventStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { EventService } from "@/lib/events/event-service";
import { fetchBannerUrlHints } from "@/lib/events/banner-hint-query";
import { toPublicBannerUrl } from "@/lib/events/public-banner-url";
import { setEventCountdownEnabled } from "@/lib/events/event-countdown-settings";
import { setEventScheduleAndDiscount } from "@/lib/events/event-schedule-and-discount";
import { createEventSchema } from "@/lib/validations/event.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError, NotFoundError } from "@/lib/api/api-error";
import { revalidateStorefrontPaths } from "@/lib/cache/revalidate-storefront";

export const dynamic = "force-dynamic";

const VALID_EVENT_STATUSES = new Set<string>(Object.values(EventStatus));

const STATUS_SORT_PRIORITY: Record<EventStatus, number> = {
  PUBLISHED: 0,
  DRAFT: 1,
  SUSPENDED: 2,
  COMPLETED: 3,
  CANCELLED: 4,
  ARCHIVED: 5,
};

/**
 * GET /api/admin/events
 * Platform-wide event listing for SUPER_ADMIN event & ticket management.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  await requireSuperAdminRole(bearerToken);

  const { searchParams } = req.nextUrl;
  const statusParam = searchParams.get("status")?.trim();
  if (statusParam && statusParam !== "ALL" && !VALID_EVENT_STATUSES.has(statusParam)) {
    throw new BadRequestError(`Invalid event status filter: ${statusParam}`);
  }

  const search = searchParams.get("search")?.trim() || undefined;
  const organizerId = searchParams.get("organizerId")?.trim() || undefined;
  const eventTypeParam = searchParams.get("event_type")?.trim().toLowerCase();
  if (eventTypeParam && eventTypeParam !== "venue" && eventTypeParam !== "online") {
    throw new BadRequestError(`Invalid event_type filter: ${eventTypeParam}`);
  }
  const pageRaw = parseInt(searchParams.get("page") || "1", 10);
  const pageSizeRaw = parseInt(searchParams.get("pageSize") || "50", 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;
  const pageSize = Number.isFinite(pageSizeRaw)
    ? Math.min(100, Math.max(1, pageSizeRaw))
    : 50;
  const skip = (page - 1) * pageSize;

  const where: Prisma.EventWhereInput = {
    ...(statusParam && statusParam !== "ALL"
      ? { status: statusParam as EventStatus }
      : { status: { not: EventStatus.ARCHIVED } }),
    ...(organizerId ? { organizerId } : {}),
    ...(eventTypeParam === "venue"
      ? { isOnline: false }
      : eventTypeParam === "online"
      ? { isOnline: true }
      : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" } },
            { slug: { contains: search, mode: "insensitive" } },
            { venue: { contains: search, mode: "insensitive" } },
            { city: { contains: search, mode: "insensitive" } },
            {
              organizer: {
                organizationName: { contains: search, mode: "insensitive" },
              },
            },
          ],
        }
      : {}),
  };

  const [rawEvents, total] = await Promise.all([
    prisma.event.findMany({
      where,
      orderBy: [{ startsAt: "asc" }],
      select: {
        id: true,
        title: true,
        slug: true,
        category: true,
        status: true,
        startsAt: true,
        endsAt: true,
        venue: true,
        city: true,
        isOnline: true,
        updatedAt: true,
        currency: true,
        feePayer: true,
        organizer: {
          select: {
            id: true,
            organizationName: true,
            slug: true,
            isVerified: true,
          },
        },
        ticketTypes: {
          orderBy: { price: "asc" },
          select: {
            id: true,
            name: true,
            price: true,
            currency: true,
            totalCapacity: true,
            availableCapacity: true,
            isActive: true,
          },
        },
        _count: {
          select: {
            bookings: true,
            tickets: true,
          },
        },
      },
    }),
    prisma.event.count({ where }),
  ]);

  // Sort PUBLISHED events first (soonest upcoming first), then DRAFT/SUSPENDED, then COMPLETED/CANCELLED/ARCHIVED (most recent first)
  const pagedEvents = rawEvents
    .sort((a, b) => {
      const rankDiff = STATUS_SORT_PRIORITY[a.status] - STATUS_SORT_PRIORITY[b.status];
      if (rankDiff !== 0) return rankDiff;
      const aTime = new Date(a.startsAt).getTime();
      const bTime = new Date(b.startsAt).getTime();
      return a.status === EventStatus.PUBLISHED ? aTime - bTime : bTime - aTime;
    })
    .slice(skip, skip + pageSize);

  const bannerHints = await fetchBannerUrlHints(pagedEvents.map((e) => e.id));
  const events = pagedEvents.map((ev) => ({
    ...ev,
    bannerUrl: toPublicBannerUrl(
      bannerHints.get(ev.id) ?? null,
      ev.slug,
      ev.updatedAt
    ),
  }));

  const res = apiSuccess(events, {
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});

const adminOrganizerIdSchema = z
  .string()
  .trim()
  .min(1, "Please select an organizer for this event.");

/**
 * POST /api/admin/events
 * Allows SUPER_ADMIN to create (and optionally publish) an event directly under a selected organizer's profile.
 * Preserves all pricing, ticket-tier, and verified-Paystack-subaccount payout checks for the target organizer.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const admin = await requireSuperAdminRole(bearerToken);

  const rawBody = (await req.json()) as Record<string, unknown> | null;
  if (!rawBody || typeof rawBody !== "object") {
    throw new BadRequestError("Invalid request body.");
  }

  const organizerId = adminOrganizerIdSchema.parse(rawBody.organizerId);
  const restBody = { ...rawBody };
  delete restBody.organizerId;
  const eventInput = createEventSchema.parse(restBody);

  const targetOrganizer = await prisma.organizerProfile.findUnique({
    where: { id: organizerId },
    select: {
      id: true,
      organizationName: true,
      isSuspended: true,
      suspendedReason: true,
    },
  });

  if (!targetOrganizer) {
    throw new NotFoundError("Selected organizer profile was not found.");
  }

  if (targetOrganizer.isSuspended) {
    throw new BadRequestError(
      targetOrganizer.suspendedReason
        ? `Cannot create an event for a suspended organizer: ${targetOrganizer.suspendedReason}`
        : "Cannot create an event for a suspended organizer."
    );
  }

  const {
    countdownEnabled,
    dateType,
    eventDates,
    earlyBirdDiscount,
    earlyBirdScope,
    ticketTypeDiscounts,
    ticketInstructions,
    ...eventPayload
  } = eventInput;

  let createdTicketPairs: Array<{ inputIndex: number; ticketTypeId: string }> =
    [];
  const created = await EventService.createEvent(
    targetOrganizer.id,
    eventPayload,
    true,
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
      ? await setEventCountdownEnabled(created.id, countdownEnabled, admin.id)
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
    admin.id
  );

  await prisma.auditLog.create({
    data: {
      userId: admin.id,
      action: "ADMIN_CREATED_EVENT",
      entityType: "Event",
      entityId: created.id,
      metadata: {
        organizerId: targetOrganizer.id,
        organizationName: targetOrganizer.organizationName,
        title: created.title,
        status: created.status,
      },
    },
  });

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
