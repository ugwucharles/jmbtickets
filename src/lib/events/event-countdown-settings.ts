import { prisma } from "@/lib/prisma";

export const COUNTDOWN_DISABLED_SETTING_KEY = "event_countdown_disabled_ids";

function parseIdSet(value: unknown): Set<string> {
  const result = new Set<string>();
  if (!Array.isArray(value)) return result;
  for (const item of value) {
    if (typeof item === "string" && item.trim()) {
      result.add(item.trim());
    }
  }
  return result;
}

/**
 * Returns the set of event IDs that have explicitly disabled the countdown timer.
 * Events not in this set default to countdown enabled (true).
 */
export async function getCountdownDisabledEventIds(): Promise<Set<string>> {
  try {
    const setting = await prisma.platformSetting.findUnique({
      where: { key: COUNTDOWN_DISABLED_SETTING_KEY },
      select: { value: true },
    });
    return parseIdSet(setting?.value);
  } catch {
    return new Set<string>();
  }
}

export async function isEventCountdownEnabled(eventId: string): Promise<boolean> {
  const disabled = await getCountdownDisabledEventIds();
  return !disabled.has(eventId);
}

export async function setEventCountdownEnabled(
  eventId: string,
  enabled: boolean,
  actorUserId?: string
): Promise<boolean> {
  const disabled = await getCountdownDisabledEventIds();
  const changed = enabled ? disabled.delete(eventId) : !disabled.has(eventId);

  if (!enabled) {
    disabled.add(eventId);
  }

  if (!changed) {
    return enabled;
  }

  const nextList = Array.from(disabled);

  await prisma.platformSetting.upsert({
    where: { key: COUNTDOWN_DISABLED_SETTING_KEY },
    create: {
      key: COUNTDOWN_DISABLED_SETTING_KEY,
      value: nextList,
      description:
        "Event IDs with public countdown display explicitly disabled.",
      updatedById: actorUserId || null,
    },
    update: {
      value: nextList,
      updatedById: actorUserId || null,
    },
  });

  return enabled;
}
