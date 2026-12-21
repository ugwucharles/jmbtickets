import { prisma } from "@/lib/prisma";
import {
  type EarlyBirdDiscountConfig,
  type EarlyBirdDiscountScope,
  type EarlyBirdDiscountContext,
  type ComputedTicketEarlyBirdPricing,
  MIN_DISCOUNTED_PAID_TICKET_NGN,
  normalizeEarlyBirdDiscountConfig,
  validateEarlyBirdDiscountForPrice,
  resolveEffectiveTicketEarlyBirdDiscount,
  computeTicketEarlyBirdPricing,
  computeTicketTierEarlyBirdPricing,
} from "@/lib/events/early-bird-pricing";

export {
  type EarlyBirdDiscountConfig,
  type EarlyBirdDiscountScope,
  type EarlyBirdDiscountContext,
  type ComputedTicketEarlyBirdPricing,
  MIN_DISCOUNTED_PAID_TICKET_NGN,
  normalizeEarlyBirdDiscountConfig,
  validateEarlyBirdDiscountForPrice,
  resolveEffectiveTicketEarlyBirdDiscount,
  computeTicketEarlyBirdPricing,
  computeTicketTierEarlyBirdPricing,
};

export const EVENT_SCHEDULE_DISCOUNT_SETTING_KEY =
  "event_schedule_and_discounts";

export interface EventDateSlot {
  id: string;
  startsAt: string;
  endsAt: string;
}

export const DEFAULT_TICKET_INSTRUCTIONS = [
  "Present your ticket (digital or printed) at the entrance.",
  "Each ticket is valid for one entry only, unless otherwise stated.",
  "Ensure your QR code or Ticket ID is visible and undamaged.",
  "Arrive 30-60 minutes before the event starts.",
  "Tickets are non-transferable and non-refundable, except where permitted by the organiser.",
  "Invalid, duplicated, or altered tickets will not be accepted.",
  "Keep your ticket confirmation email for reference.",
].join("\n");

export interface EventScheduleAndDiscount {
  dateType: "single" | "multiple";
  eventDates: EventDateSlot[];
  earlyBirdDiscount: EarlyBirdDiscountConfig | null;
  earlyBirdScope: EarlyBirdDiscountScope;
  ticketTypeDiscounts: Record<string, EarlyBirdDiscountConfig>;
  ticketInstructions: string | null;
}

type StoredScheduleDiscountMap = Record<string, EventScheduleAndDiscount>;

/**
 * Built-in legacy defaults from `legacy_prod_dump.sql` (`tickets` rows 268 & 273)
 * so migrated production/staging events (like ISLAND GROOVE 5.0 and Halla9ja)
 * automatically display and apply their legacy Early Bird Discounts.
 */
function getLegacyDefaultDiscount(
  slug?: string | null,
  title?: string | null
): EarlyBirdDiscountConfig | null {
  const s = (slug || "").trim().toLowerCase();
  const t = (title || "").trim().toLowerCase();

  // Ticket #273 (Event #168: ISLAND GROOVE 5.0): ₦15,000 fixed off until 2026-12-15 00:00 WAT
  if (
    s.startsWith("island-groove-5") ||
    t.includes("island groove 5.0")
  ) {
    return {
      enabled: true,
      discountType: "fixed",
      amount: 15000,
      endsAt: "2026-12-15T00:00:00+01:00",
    };
  }

  // Ticket #268 (Event #163: Halla9ja End Of The Year Party): ₦5,000 fixed off until 2026-11-30 00:00 WAT
  if (
    s.startsWith("halla9ja-end-of-the-year") ||
    t.includes("halla9ja end of the year")
  ) {
    return {
      enabled: true,
      discountType: "fixed",
      amount: 5000,
      endsAt: "2026-11-30T00:00:00+01:00",
    };
  }

  return null;
}

function normalizeTicketTypeDiscountsMap(
  raw: unknown
): Record<string, EarlyBirdDiscountConfig> {
  const result: Record<string, EarlyBirdDiscountConfig> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return result;
  }
  for (const [rawId, rawConfig] of Object.entries(
    raw as Record<string, unknown>
  )) {
    const ticketTypeId = rawId.trim();
    if (!ticketTypeId) continue;
    const normalized = normalizeEarlyBirdDiscountConfig(rawConfig);
    if (normalized) {
      result[ticketTypeId] = normalized;
    }
  }
  return result;
}

function normalizeStoredEntry(raw: unknown): EventScheduleAndDiscount | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;

  const dateType: "single" | "multiple" =
    rec.dateType === "multiple" ? "multiple" : "single";

  const eventDates: EventDateSlot[] = [];
  if (Array.isArray(rec.eventDates)) {
    rec.eventDates.forEach((slot, idx) => {
      if (!slot || typeof slot !== "object") return;
      const s = slot as Record<string, unknown>;
      const startsAt = typeof s.startsAt === "string" ? s.startsAt.trim() : "";
      const endsAt = typeof s.endsAt === "string" ? s.endsAt.trim() : "";
      if (
        startsAt &&
        endsAt &&
        !isNaN(new Date(startsAt).getTime()) &&
        !isNaN(new Date(endsAt).getTime())
      ) {
        eventDates.push({
          id:
            typeof s.id === "string" && s.id.trim()
              ? s.id.trim()
              : `slot-${idx + 1}`,
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(endsAt).toISOString(),
        });
      }
    });
  }

  const earlyBirdDiscount = normalizeEarlyBirdDiscountConfig(
    rec.earlyBirdDiscount
  );
  const earlyBirdScope: EarlyBirdDiscountScope =
    rec.earlyBirdScope === "per_ticket" ? "per_ticket" : "all";
  const ticketTypeDiscounts = normalizeTicketTypeDiscountsMap(
    rec.ticketTypeDiscounts
  );

  const ticketInstructions =
    typeof rec.ticketInstructions === "string" && rec.ticketInstructions.trim()
      ? rec.ticketInstructions.trim().slice(0, 2500)
      : null;

  return {
    dateType: dateType === "multiple" && eventDates.length > 0 ? "multiple" : "single",
    eventDates,
    earlyBirdDiscount,
    earlyBirdScope,
    ticketTypeDiscounts,
    ticketInstructions,
  };
}

const SCHEDULE_CACHE_TTL_MS = 30_000;
let cachedScheduleMap: StoredScheduleDiscountMap | null = null;
let cachedScheduleAt = 0;

async function loadAllStoredScheduleDiscounts(
  bypassCache = false
): Promise<StoredScheduleDiscountMap> {
  if (
    !bypassCache &&
    cachedScheduleMap &&
    Date.now() - cachedScheduleAt < SCHEDULE_CACHE_TTL_MS
  ) {
    return cachedScheduleMap;
  }
  try {
    const setting = await prisma.platformSetting.findUnique({
      where: { key: EVENT_SCHEDULE_DISCOUNT_SETTING_KEY },
      select: { value: true },
    });
    if (!setting?.value || typeof setting.value !== "object" || Array.isArray(setting.value)) {
      cachedScheduleMap = {};
      cachedScheduleAt = Date.now();
      return {};
    }
    const map: StoredScheduleDiscountMap = {};
    for (const [eventId, rawVal] of Object.entries(
      setting.value as Record<string, unknown>
    )) {
      const normalized = normalizeStoredEntry(rawVal);
      if (normalized) {
        map[eventId] = normalized;
      }
    }
    cachedScheduleMap = map;
    cachedScheduleAt = Date.now();
    return map;
  } catch {
    return {};
  }
}

export async function getEventScheduleAndDiscount(
  eventId: string,
  eventSlug?: string | null,
  eventTitle?: string | null
): Promise<EventScheduleAndDiscount> {
  const all = await loadAllStoredScheduleDiscounts();
  const stored = all[eventId];
  const legacyDefault = getLegacyDefaultDiscount(eventSlug, eventTitle);

  if (!stored) {
    return {
      dateType: "single",
      eventDates: [],
      earlyBirdDiscount: legacyDefault,
      earlyBirdScope: "all",
      ticketTypeDiscounts: {},
      ticketInstructions: null,
    };
  }

  const resolvedEarlyBird =
    stored.earlyBirdDiscount !== null
      ? stored.earlyBirdDiscount.enabled
        ? stored.earlyBirdDiscount
        : null
      : legacyDefault;

  return {
    dateType: stored.dateType,
    eventDates: stored.eventDates,
    earlyBirdDiscount: resolvedEarlyBird,
    earlyBirdScope: stored.earlyBirdScope,
    ticketTypeDiscounts: stored.ticketTypeDiscounts,
    ticketInstructions: stored.ticketInstructions,
  };
}

export async function setEventScheduleAndDiscount(
  eventId: string,
  input: {
    dateType?: "single" | "multiple";
    eventDates?: Array<{ id?: string; startsAt: string; endsAt: string }>;
    earlyBirdDiscount?: EarlyBirdDiscountConfig | null;
    earlyBirdScope?: EarlyBirdDiscountScope;
    ticketTypeDiscounts?: Record<string, EarlyBirdDiscountConfig | null>;
    ticketInstructions?: string | null;
  },
  actorUserId?: string
): Promise<EventScheduleAndDiscount> {
  const all = { ...(await loadAllStoredScheduleDiscounts(true)) };
  const current = all[eventId] ?? {
    dateType: "single" as const,
    eventDates: [],
    earlyBirdDiscount: null,
    earlyBirdScope: "all" as const,
    ticketTypeDiscounts: {},
    ticketInstructions: null,
  };

  let nextTicketTypeDiscounts: Record<string, EarlyBirdDiscountConfig> =
    current.ticketTypeDiscounts;
  if (input.ticketTypeDiscounts !== undefined) {
    nextTicketTypeDiscounts = {};
    for (const [rawId, rawConfig] of Object.entries(input.ticketTypeDiscounts)) {
      const id = rawId.trim();
      if (!id || rawConfig === null) continue;
      const normalizedConfig = normalizeEarlyBirdDiscountConfig(rawConfig);
      if (normalizedConfig) {
        nextTicketTypeDiscounts[id] = normalizedConfig;
      }
    }
  }

  const nextRaw = {
    dateType: input.dateType ?? current.dateType,
    eventDates: input.eventDates ?? current.eventDates,
    earlyBirdDiscount:
      input.earlyBirdDiscount !== undefined
        ? input.earlyBirdDiscount
        : current.earlyBirdDiscount,
    earlyBirdScope: input.earlyBirdScope ?? current.earlyBirdScope,
    ticketTypeDiscounts: nextTicketTypeDiscounts,
    ticketInstructions:
      input.ticketInstructions !== undefined
        ? input.ticketInstructions
        : current.ticketInstructions,
  };

  const normalized = normalizeStoredEntry(nextRaw) ?? {
    dateType: "single" as const,
    eventDates: [],
    earlyBirdDiscount: null,
    earlyBirdScope: "all" as const,
    ticketTypeDiscounts: {},
    ticketInstructions: null,
  };

  all[eventId] = normalized;

  await prisma.platformSetting.upsert({
    where: { key: EVENT_SCHEDULE_DISCOUNT_SETTING_KEY },
    create: {
      key: EVENT_SCHEDULE_DISCOUNT_SETTING_KEY,
      value: all as unknown as object,
      description:
        "Per-event multi-day schedule slots and early-bird discount settings.",
      updatedById: actorUserId || null,
    },
    update: {
      value: all as unknown as object,
      updatedById: actorUserId || null,
    },
  });

  cachedScheduleMap = all;
  cachedScheduleAt = Date.now();

  return normalized;
}

/**
 * Updates (or clears when `discount === null`) the Early Bird discount for a single ticket tier
 * without altering other ticket tiers or event schedule settings.
 */
export async function setTicketTypeEarlyBirdDiscount(
  eventId: string,
  ticketTypeId: string,
  discount: EarlyBirdDiscountConfig | null,
  actorUserId?: string
): Promise<EventScheduleAndDiscount> {
  const all = await loadAllStoredScheduleDiscounts(true);
  const current = all[eventId];
  const nextMap: Record<string, EarlyBirdDiscountConfig | null> = {
    ...(current?.ticketTypeDiscounts || {}),
  };

  if (discount === null) {
    delete nextMap[ticketTypeId];
  } else {
    nextMap[ticketTypeId] = discount;
  }

  return setEventScheduleAndDiscount(
    eventId,
    {
      ticketTypeDiscounts: nextMap,
    },
    actorUserId
  );
}

/**
 * Removes any stored per-ticket Early Bird discount entry when a ticket tier is deleted.
 */
export async function removeTicketTypeEarlyBirdDiscount(
  eventId: string,
  ticketTypeId: string,
  actorUserId?: string
): Promise<void> {
  const all = await loadAllStoredScheduleDiscounts(true);
  const current = all[eventId];
  if (!current?.ticketTypeDiscounts || !current.ticketTypeDiscounts[ticketTypeId]) {
    return;
  }

  const nextMap: Record<string, EarlyBirdDiscountConfig | null> = {
    ...current.ticketTypeDiscounts,
  };
  delete nextMap[ticketTypeId];

  await setEventScheduleAndDiscount(
    eventId,
    {
      ticketTypeDiscounts: nextMap,
    },
    actorUserId
  );
}
