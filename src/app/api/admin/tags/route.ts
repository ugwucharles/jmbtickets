import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { WRISTBAND_PRODUCTS } from "@/config/wristbands";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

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

  const statsRows = await prisma.$queryRaw<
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
  `;

  const statsMap = new Map(statsRows.map((r) => [r.productId, r]));

  const tags = WRISTBAND_PRODUCTS.map((p) => {
    const s = statsMap.get(p.id);
    return {
      id: p.id,
      name: p.name,
      badge: p.badge,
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
