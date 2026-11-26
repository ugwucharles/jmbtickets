import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { EVENT_CATEGORIES } from "@/constants";
import {
  addCustomEventCategory,
  getCustomEventCategories,
} from "@/lib/events/event-categories";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

const createCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Category name must be at least 2 characters.")
    .max(60, "Category name cannot exceed 60 characters."),
});

/**
 * GET /api/admin/categories
 * Live breakdown of platform event categories with event & booking counts.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  await requireSuperAdminRole(bearerToken);

  const [rows, customCategories] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        category: string;
        totalEvents: number;
        publishedEvents: number;
        draftEvents: number;
        completedEvents: number;
        totalBookings: number;
      }>
    >`
      SELECT
        e."category" AS "category",
        COUNT(DISTINCT e."id")::int AS "totalEvents",
        COUNT(DISTINCT e."id") FILTER (WHERE e."status"::text = 'PUBLISHED')::int AS "publishedEvents",
        COUNT(DISTINCT e."id") FILTER (WHERE e."status"::text = 'DRAFT')::int AS "draftEvents",
        COUNT(DISTINCT e."id") FILTER (WHERE e."status"::text = 'COMPLETED')::int AS "completedEvents",
        COUNT(b."id")::int AS "totalBookings"
      FROM "Event" e
      LEFT JOIN "Booking" b ON b."eventId" = e."id"
      GROUP BY e."category"
      ORDER BY COUNT(DISTINCT e."id") DESC, e."category" ASC
    `,
    getCustomEventCategories(),
  ]);

  const rowMap = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    rowMap.set(r.category.trim().toLowerCase(), r);
  }

  const orderedCategories: Array<{
    name: string;
    isStandard: boolean;
    totalEvents: number;
    publishedEvents: number;
    draftEvents: number;
    completedEvents: number;
    totalBookings: number;
  }> = [];

  const seen = new Set<string>();
  for (const cat of EVENT_CATEGORIES) {
    const key = cat.toLowerCase();
    seen.add(key);
    const match = rowMap.get(key);
    orderedCategories.push({
      name: cat,
      isStandard: true,
      totalEvents: Number(match?.totalEvents ?? 0),
      publishedEvents: Number(match?.publishedEvents ?? 0),
      draftEvents: Number(match?.draftEvents ?? 0),
      completedEvents: Number(match?.completedEvents ?? 0),
      totalBookings: Number(match?.totalBookings ?? 0),
    });
  }

  // Include admin-configured custom categories
  for (const cat of customCategories) {
    const key = cat.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      const match = rowMap.get(key);
      orderedCategories.push({
        name: cat,
        isStandard: false,
        totalEvents: Number(match?.totalEvents ?? 0),
        publishedEvents: Number(match?.publishedEvents ?? 0),
        draftEvents: Number(match?.draftEvents ?? 0),
        completedEvents: Number(match?.completedEvents ?? 0),
        totalBookings: Number(match?.totalBookings ?? 0),
      });
    }
  }

  // Include any legacy/custom categories present in Event rows
  for (const r of rows) {
    const key = r.category.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      orderedCategories.push({
        name: r.category,
        isStandard: false,
        totalEvents: Number(r.totalEvents ?? 0),
        publishedEvents: Number(r.publishedEvents ?? 0),
        draftEvents: Number(r.draftEvents ?? 0),
        completedEvents: Number(r.completedEvents ?? 0),
        totalBookings: Number(r.totalBookings ?? 0),
      });
    }
  }

  const res = apiSuccess({ categories: orderedCategories });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});

/**
 * POST /api/admin/categories
 * Adds a new platform event category (SUPER_ADMIN only).
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const admin = await requireSuperAdminRole(bearerToken);
  const body = await req.json();
  const validated = createCategorySchema.parse(body);

  const created = await addCustomEventCategory(validated.name, admin.id);
  return apiSuccess(created, undefined, 201);
});
