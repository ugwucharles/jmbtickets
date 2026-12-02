import { prisma } from "@/lib/prisma";
import { EVENT_CATEGORIES } from "@/constants";
import { BadRequestError, ConflictError } from "@/lib/api/api-error";
import { revalidateStorefrontPaths } from "@/lib/cache/revalidate-storefront";

export const CUSTOM_EVENT_CATEGORIES_SETTING_KEY = "event_categories";

const CATEGORIES_CACHE_TTL_MS = 30_000;
let cachedCustomCategories: string[] | null = null;
let cachedCategoriesAt = 0;

function parseCategoryList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

export async function getCustomEventCategories(
  bypassCache = false
): Promise<string[]> {
  if (
    !bypassCache &&
    cachedCustomCategories &&
    Date.now() - cachedCategoriesAt < CATEGORIES_CACHE_TTL_MS
  ) {
    return [...cachedCustomCategories];
  }
  try {
    const setting = await prisma.platformSetting.findUnique({
      where: { key: CUSTOM_EVENT_CATEGORIES_SETTING_KEY },
      select: { value: true },
    });
    const parsed = parseCategoryList(setting?.value);
    cachedCustomCategories = parsed;
    cachedCategoriesAt = Date.now();
    return [...parsed];
  } catch {
    return [];
  }
}

export async function getAllEventCategories(): Promise<string[]> {
  const custom = await getCustomEventCategories();
  const seen = new Set<string>();
  const combined: string[] = [];

  for (const name of [...EVENT_CATEGORIES, ...custom]) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(trimmed);
    }
  }

  return combined;
}

export async function addCustomEventCategory(
  rawName: string,
  actorUserId: string
): Promise<{ name: string; categories: string[] }> {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60) {
    throw new BadRequestError(
      "Category name must be between 2 and 60 characters.",
      "INVALID_CATEGORY_NAME"
    );
  }

  const normalized = name.toLowerCase();
  const existingCustom = await getCustomEventCategories(true);

  const alreadyExists = [...EVENT_CATEGORIES, ...existingCustom].some(
    (c) => c.trim().toLowerCase() === normalized
  );
  if (alreadyExists) {
    throw new ConflictError(
      `Category "${name}" already exists.`,
      "CATEGORY_ALREADY_EXISTS"
    );
  }

  const nextCustom = [...existingCustom, name];

  await prisma.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key: CUSTOM_EVENT_CATEGORIES_SETTING_KEY },
      create: {
        key: CUSTOM_EVENT_CATEGORIES_SETTING_KEY,
        value: nextCustom,
        description: "Admin-configured custom event categories.",
        updatedById: actorUserId,
      },
      update: {
        value: nextCustom,
        updatedById: actorUserId,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: actorUserId,
        action: "EVENT_CATEGORY_CREATED",
        entityType: "PlatformSetting",
        entityId: CUSTOM_EVENT_CATEGORIES_SETTING_KEY,
        metadata: { categoryName: name },
      },
    });
  });

  cachedCustomCategories = nextCustom;
  cachedCategoriesAt = Date.now();
  revalidateStorefrontPaths();

  return {
    name,
    categories: [...EVENT_CATEGORIES, ...nextCustom],
  };
}
