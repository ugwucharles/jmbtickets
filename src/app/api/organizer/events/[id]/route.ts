import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import {
  isEventCountdownEnabled,
  setEventCountdownEnabled,
} from "@/lib/events/event-countdown-settings";
import {
  getEventScheduleAndDiscount,
  setEventScheduleAndDiscount,
  validateEarlyBirdDiscountForPrice,
} from "@/lib/events/event-schedule-and-discount";
import { updateEventSchema } from "@/lib/validations/event.schema";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";
import { UserRole } from "@prisma/client";
import { revalidateStorefrontPaths } from "@/lib/cache/revalidate-storefront";

export const dynamic = "force-dynamic";

/**
 * GET /api/organizer/events/[id]
 * Retrieves event details, ensuring organizer ownership.
 */
export const GET = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    const { id: eventId } = await context.params;
    if (!eventId || !eventId.trim()) {
      throw new BadRequestError("Event ID is required.");
    }

    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;

    const user = await requireOrganizerRole(bearerToken);
    const organizerProfile = await getOrCreateOrganizerProfile(user.id, user);
    const canManageAny =
      user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN;

    const event = await EventService.getOrganizerEventById(
      organizerProfile.id,
      eventId,
      canManageAny
    );
    const [countdownEnabled, scheduleAndDiscount] = await Promise.all([
      isEventCountdownEnabled(event.id),
      getEventScheduleAndDiscount(event.id, event.slug, event.title),
    ]);

    const res = apiSuccess({
      ...event,
      countdownEnabled,
      ...scheduleAndDiscount,
    });
    res.headers.set("Cache-Control", "no-store, max-age=0");
    return res;
  }
);

/**
 * PATCH /api/organizer/events/[id]
 * Updates event details, enforcing organizer ownership.
 */
export const PATCH = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    requireValidOrigin(req);

    const { id: eventId } = await context.params;
    if (!eventId || !eventId.trim()) {
      throw new BadRequestError("Event ID is required.");
    }

    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;

    const user = await requireOrganizerRole(bearerToken);
    const organizerProfile = await getOrCreateOrganizerProfile(user.id, user);
    const canManageAny =
      user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN;

    const body = await req.json();
    const validated = updateEventSchema.parse(body);
    const {
      countdownEnabled,
      dateType,
      eventDates,
      earlyBirdDiscount,
      earlyBirdScope,
      ticketTypeDiscounts,
      ticketInstructions,
      ...updatePayload
    } = validated;

    const updated = await EventService.updateEvent(
      organizerProfile.id,
      eventId,
      updatePayload,
      canManageAny,
      user.id
    );

    let normalizedTicketDiscountsPayload:
      | Record<
          string,
          {
            enabled: boolean;
            discountType: "fixed" | "percentage";
            amount: number;
            endsAt: string;
          } | null
        >
      | undefined;

    if (ticketTypeDiscounts !== undefined) {
      const tiersById = new Map(
        (updated.ticketTypes || []).map((t) => [t.id, t])
      );
      normalizedTicketDiscountsPayload = {};
      for (const [tierId, rawDiscount] of Object.entries(ticketTypeDiscounts)) {
        const matchedTier = tiersById.get(tierId);
        if (!matchedTier) continue;
        if (rawDiscount === null || rawDiscount === undefined) {
          normalizedTicketDiscountsPayload[tierId] = null;
          continue;
        }
        const cfg = {
          enabled: rawDiscount.enabled,
          discountType: rawDiscount.discountType,
          amount: rawDiscount.amount,
          endsAt: rawDiscount.endsAt || "",
        };
        if (cfg.enabled) {
          const ebErr = validateEarlyBirdDiscountForPrice(
            Number(matchedTier.price),
            cfg,
            matchedTier.name
          );
          if (ebErr) {
            throw new BadRequestError(ebErr, "INVALID_EARLY_BIRD_DISCOUNT");
          }
        }
        normalizedTicketDiscountsPayload[tierId] = cfg;
      }
    }

    const effectiveCountdownEnabled =
      countdownEnabled !== undefined
        ? await setEventCountdownEnabled(updated.id, countdownEnabled, user.id)
        : await isEventCountdownEnabled(updated.id);

    const scheduleAndDiscount =
      dateType !== undefined ||
      eventDates !== undefined ||
      earlyBirdDiscount !== undefined ||
      earlyBirdScope !== undefined ||
      normalizedTicketDiscountsPayload !== undefined ||
      ticketInstructions !== undefined
        ? await setEventScheduleAndDiscount(
            updated.id,
            {
              ...(dateType !== undefined ? { dateType } : {}),
              ...(eventDates !== undefined ? { eventDates } : {}),
              ...(earlyBirdDiscount !== undefined
                ? {
                    earlyBirdDiscount: earlyBirdDiscount
                      ? {
                          enabled: earlyBirdDiscount.enabled,
                          discountType: earlyBirdDiscount.discountType,
                          amount: earlyBirdDiscount.amount,
                          endsAt: earlyBirdDiscount.endsAt || "",
                        }
                      : null,
                  }
                : {}),
              ...(earlyBirdScope !== undefined ? { earlyBirdScope } : {}),
              ...(normalizedTicketDiscountsPayload !== undefined
                ? { ticketTypeDiscounts: normalizedTicketDiscountsPayload }
                : {}),
              ...(ticketInstructions !== undefined
                ? { ticketInstructions }
                : {}),
            },
            user.id
          )
        : await getEventScheduleAndDiscount(
            updated.id,
            updated.slug,
            updated.title
          );

    revalidateStorefrontPaths(updated.slug);

    return apiSuccess({
      ...updated,
      countdownEnabled: effectiveCountdownEnabled,
      ...scheduleAndDiscount,
    });
  }
);
