import { prisma } from "@/lib/prisma";
import {
  WRISTBAND_PRODUCTS,
  type WristbandProduct,
} from "@/config/wristbands";
import { BadRequestError, ConflictError } from "@/lib/api/api-error";
import { revalidateStorefrontPaths } from "@/lib/cache/revalidate-storefront";

export const CUSTOM_WRISTBAND_PRODUCTS_SETTING_KEY = "wristband_products";

export interface SerializableWristbandProduct {
  id: string;
  name: string;
  badge: string;
  badgeVariant: "amber" | "neutral" | "positive";
  packLabel: string;
  priceNgn: number;
  image: string;
  description: string;
}

export interface CreateWristbandProductInput {
  name: string;
  badge: string;
  badgeVariant?: "amber" | "neutral" | "positive";
  packLabel: string;
  priceNgn: number;
  image?: string;
  description: string;
}

const DEFAULT_TAG_IMAGE = "/images/tags/tag-5.jpeg";

function isAllowedTagImage(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 3_200_000) return false;
  if (trimmed.startsWith("/images/")) {
    return !trimmed.includes("..");
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeBadgeVariant(
  value: unknown
): "amber" | "neutral" | "positive" {
  if (value === "neutral" || value === "positive" || value === "amber") {
    return value;
  }
  return "amber";
}

function slugifyProductId(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || `tag-${Date.now()}`;
}

function parseCustomProductList(value: unknown): WristbandProduct[] {
  if (!Array.isArray(value)) return [];
  const items: WristbandProduct[] = [];
  const seen = new Set<string>();

  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const badge = typeof record.badge === "string" ? record.badge.trim() : "";
    const packLabel =
      typeof record.packLabel === "string" ? record.packLabel.trim() : "";
    const description =
      typeof record.description === "string" ? record.description.trim() : "";
    const priceNgn =
      typeof record.priceNgn === "number"
        ? record.priceNgn
        : Number(record.priceNgn);
    const image =
      typeof record.image === "string" && isAllowedTagImage(record.image)
        ? record.image.trim()
        : DEFAULT_TAG_IMAGE;

    if (
      !id ||
      !name ||
      !badge ||
      !packLabel ||
      !Number.isFinite(priceNgn) ||
      priceNgn <= 0
    ) {
      continue;
    }

    const dedupeKey = id.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    items.push({
      id,
      name,
      badge,
      badgeVariant: normalizeBadgeVariant(record.badgeVariant),
      packLabel,
      priceNgn: Math.round(priceNgn),
      priceKobo: BigInt(Math.round(priceNgn * 100)),
      image,
      description: description || `${name} (${packLabel}).`,
    });
  }

  return items;
}

export function toSerializableWristbandProduct(
  p: WristbandProduct
): SerializableWristbandProduct {
  return {
    id: p.id,
    name: p.name,
    badge: p.badge,
    badgeVariant: p.badgeVariant,
    packLabel: p.packLabel,
    priceNgn: p.priceNgn,
    image: p.image,
    description: p.description,
  };
}

const WRISTBAND_CACHE_TTL_MS = 30_000;
let cachedCustomWristbands: WristbandProduct[] | null = null;
let cachedWristbandsAt = 0;

export async function getCustomWristbandProducts(
  bypassCache = false
): Promise<WristbandProduct[]> {
  if (
    !bypassCache &&
    cachedCustomWristbands &&
    Date.now() - cachedWristbandsAt < WRISTBAND_CACHE_TTL_MS
  ) {
    return [...cachedCustomWristbands];
  }
  try {
    const setting = await prisma.platformSetting.findUnique({
      where: { key: CUSTOM_WRISTBAND_PRODUCTS_SETTING_KEY },
      select: { value: true },
    });
    const parsed = parseCustomProductList(setting?.value);
    cachedCustomWristbands = parsed;
    cachedWristbandsAt = Date.now();
    return [...parsed];
  } catch {
    return [];
  }
}

export async function getAllWristbandProducts(): Promise<WristbandProduct[]> {
  const custom = await getCustomWristbandProducts();
  const seen = new Set<string>();
  const combined: WristbandProduct[] = [];

  for (const product of [...WRISTBAND_PRODUCTS, ...custom]) {
    const key = product.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push(product);
  }

  return combined;
}

export async function findWristbandProductById(
  id: string
): Promise<WristbandProduct | undefined> {
  const normalized = id.trim().toLowerCase();
  if (!normalized) return undefined;
  const all = await getAllWristbandProducts();
  return all.find((p) => p.id.toLowerCase() === normalized);
}

export async function addCustomWristbandProduct(
  input: CreateWristbandProductInput,
  actorUserId: string
): Promise<SerializableWristbandProduct> {
  const name = input.name.trim().replace(/\s+/g, " ");
  const badge = input.badge.trim().replace(/\s+/g, " ");
  const packLabel = input.packLabel.trim().replace(/\s+/g, " ");
  const description = input.description.trim().replace(/\s+/g, " ");
  const badgeVariant = normalizeBadgeVariant(input.badgeVariant);
  const priceNgn = Math.round(Number(input.priceNgn));
  const rawImage = (input.image || "").trim() || DEFAULT_TAG_IMAGE;

  if (name.length < 2 || name.length > 100) {
    throw new BadRequestError(
      "Product name must be between 2 and 100 characters.",
      "INVALID_TAG_NAME"
    );
  }
  if (badge.length < 2 || badge.length > 40) {
    throw new BadRequestError(
      "Badge label must be between 2 and 40 characters.",
      "INVALID_TAG_BADGE"
    );
  }
  if (packLabel.length < 2 || packLabel.length > 60) {
    throw new BadRequestError(
      "Pack label must be between 2 and 60 characters.",
      "INVALID_TAG_PACK"
    );
  }
  if (!Number.isFinite(priceNgn) || priceNgn < 100 || priceNgn > 100_000_000) {
    throw new BadRequestError(
      "Unit price must be between ₦100 and ₦100,000,000.",
      "INVALID_TAG_PRICE"
    );
  }
  if (description.length < 5 || description.length > 400) {
    throw new BadRequestError(
      "Description must be between 5 and 400 characters.",
      "INVALID_TAG_DESCRIPTION"
    );
  }
  if (!isAllowedTagImage(rawImage)) {
    throw new BadRequestError(
      "Product image must be a valid uploaded image, preset tag photo, or HTTPS URL.",
      "INVALID_TAG_IMAGE"
    );
  }

  const existingCustom = await getCustomWristbandProducts(true);
  const allExisting = [...WRISTBAND_PRODUCTS, ...existingCustom];

  const nameLower = name.toLowerCase();
  if (allExisting.some((p) => p.name.trim().toLowerCase() === nameLower)) {
    throw new ConflictError(
      `A tag & wristband product named "${name}" already exists.`,
      "TAG_PRODUCT_ALREADY_EXISTS"
    );
  }

  const baseId = slugifyProductId(name);
  let productId = baseId;
  let suffix = 2;
  const existingIds = new Set(allExisting.map((p) => p.id.toLowerCase()));
  while (existingIds.has(productId.toLowerCase())) {
    productId = `${baseId}-${suffix}`;
    suffix += 1;
  }

  const created: SerializableWristbandProduct = {
    id: productId,
    name,
    badge,
    badgeVariant,
    packLabel,
    priceNgn,
    image: rawImage,
    description,
  };

  const nextCustomSerialized = [
    ...existingCustom.map(toSerializableWristbandProduct),
    created,
  ];

  await prisma.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key: CUSTOM_WRISTBAND_PRODUCTS_SETTING_KEY },
      create: {
        key: CUSTOM_WRISTBAND_PRODUCTS_SETTING_KEY,
        value: JSON.parse(JSON.stringify(nextCustomSerialized)),
        description: "Admin-configured custom tags & wristbands products.",
        updatedById: actorUserId,
      },
      update: {
        value: JSON.parse(JSON.stringify(nextCustomSerialized)),
        updatedById: actorUserId,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: actorUserId,
        action: "WRISTBAND_PRODUCT_CREATED",
        entityType: "PlatformSetting",
        entityId: CUSTOM_WRISTBAND_PRODUCTS_SETTING_KEY,
        metadata: {
          productId: created.id,
          name: created.name,
          packLabel: created.packLabel,
          priceNgn: created.priceNgn,
        },
      },
    });
  });

  cachedCustomWristbands = null;
  cachedWristbandsAt = 0;
  revalidateStorefrontPaths();

  return created;
}
