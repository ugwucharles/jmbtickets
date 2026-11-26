import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import {
  addCustomWristbandProduct,
  getAllWristbandProducts,
} from "@/lib/tags/wristband-catalog";

export const dynamic = "force-dynamic";

const createTagProductSchema = z.object({
  name: z.string().trim().min(2, "Product name is required.").max(100),
  badge: z.string().trim().min(2, "Badge label is required.").max(40),
  badgeVariant: z.enum(["amber", "neutral", "positive"]).optional(),
  packLabel: z.string().trim().min(2, "Pack label is required.").max(60),
  priceNgn: z.coerce
    .number()
    .int("Unit price must be a whole NGN amount.")
    .min(100, "Unit price must be at least ₦100.")
    .max(100_000_000),
  image: z.string().trim().optional(),
  description: z.string().trim().min(5, "Description is required.").max(400),
});

/**
 * GET /api/admin/tags
 * Wristband / Tag catalog enriched with live WristbandOrder sales metrics.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  await requireSuperAdminRole(bearerToken);

  const [products, statsRows] = await Promise.all([
    getAllWristbandProducts(),
    prisma.$queryRaw<
      Array<{
        productId: string;
        totalOrders: number;
        paidOrders: number;
        paidQuantity: number;
        paidRevenueKobo: string;
      }>
    >`
      SELECT
        "productId",
        COUNT(*)::int AS "totalOrders",
        COUNT(*) FILTER (WHERE "status"::text = 'PAID')::int AS "paidOrders",
        COALESCE(SUM("quantity") FILTER (WHERE "status"::text = 'PAID'), 0)::int AS "paidQuantity",
        COALESCE(SUM("totalAmountKobo") FILTER (WHERE "status"::text = 'PAID'), 0)::text AS "paidRevenueKobo"
      FROM "WristbandOrder"
      GROUP BY "productId"
    `,
  ]);

  const statsMap = new Map(statsRows.map((r) => [r.productId, r]));

  const tags = products.map((p) => {
    const s = statsMap.get(p.id);
    return {
      id: p.id,
      name: p.name,
      badge: p.badge,
      badgeVariant: p.badgeVariant,
      packLabel: p.packLabel,
      priceNgn: p.priceNgn,
      image: p.image,
      description: p.description,
      totalOrders: Number(s?.totalOrders ?? 0),
      paidOrders: Number(s?.paidOrders ?? 0),
      paidQuantity: Number(s?.paidQuantity ?? 0),
      paidRevenueNgn: Number(s?.paidRevenueKobo ?? 0) / 100,
    };
  });

  const res = apiSuccess({ tags });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});

/**
 * POST /api/admin/tags
 * Super Admin creates a new tag & wristband product in the platform catalog.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const adminUser = await requireSuperAdminRole(bearerToken);
  const body = await req.json();
  const parsed = createTagProductSchema.parse(body);

  const created = await addCustomWristbandProduct(parsed, adminUser.id);
  const res = apiSuccess({ tag: created }, undefined, 201);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
