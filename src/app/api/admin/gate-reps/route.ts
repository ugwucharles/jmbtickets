import { NextRequest } from "next/server";
import { GateRepOrderStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import {
  GATE_REP_ORDER_INCLUDE,
  getGateRepPricing,
  MAX_GATE_REP_PRICE_NGN,
  MIN_GATE_REP_PRICE_NGN,
  serializeGateRepOrder,
  updateGateRepPricing,
} from "@/lib/staff/gate-rep-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

const VALID_STATUSES = new Set<string>([
  "PENDING",
  "PAID",
  "ASSIGNED",
  "COMPLETED",
  "FAILED",
]);

/**
 * GET /api/admin/gate-reps
 * Lists all organizer Gate Representative bookings and current per-rep rate.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));

  const statusParam = (req.nextUrl.searchParams.get("status") || "ALL")
    .trim()
    .toUpperCase();
  const search = (req.nextUrl.searchParams.get("search") || "").trim();

  const where: Prisma.GateRepOrderWhereInput = {};
  if (statusParam !== "ALL" && VALID_STATUSES.has(statusParam)) {
    where.status = statusParam as GateRepOrderStatus;
  }

  if (search) {
    where.OR = [
      { orderReference: { contains: search, mode: "insensitive" } },
      { contactName: { contains: search, mode: "insensitive" } },
      { contactEmail: { contains: search, mode: "insensitive" } },
      { contactPhone: { contains: search, mode: "insensitive" } },
      {
        organizer: {
          organizationName: { contains: search, mode: "insensitive" },
        },
      },
      { event: { title: { contains: search, mode: "insensitive" } } },
    ];
  }

  const [pricing, orders, paidAggregate] = await Promise.all([
    getGateRepPricing(),
    prisma.gateRepOrder.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: GATE_REP_ORDER_INCLUDE,
    }),
    prisma.gateRepOrder.aggregate({
      where: {
        status: { in: ["PAID", "ASSIGNED", "COMPLETED"] },
      },
      _sum: {
        totalAmountKobo: true,
        repCount: true,
      },
      _count: {
        id: true,
      },
    }),
  ]);

  const res = apiSuccess({
    unitPriceNgn: pricing.unitPriceNgn,
    currency: pricing.currency,
    stats: {
      paidOrdersCount: paidAggregate._count.id,
      totalRepsBooked: paidAggregate._sum.repCount ?? 0,
      totalRevenueNgn:
        Number(paidAggregate._sum.totalAmountKobo ?? BigInt(0)) / 100,
    },
    orders: orders.map(serializeGateRepOrder),
  });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});

const updatePriceSchema = z.object({
  unitPriceNgn: z
    .number()
    .int()
    .min(MIN_GATE_REP_PRICE_NGN)
    .max(MAX_GATE_REP_PRICE_NGN),
});

/**
 * PATCH /api/admin/gate-reps
 * Updates the platform-wide price per JMB Gate Representative (default ₦30,000).
 */
export const PATCH = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const admin = await requireSuperAdminRole(extractBearerToken(req));
  const body = await req.json();
  const { unitPriceNgn } = updatePriceSchema.parse(body);

  const pricing = await updateGateRepPricing(unitPriceNgn, admin.id);

  const res = apiSuccess({
    unitPriceNgn: pricing.unitPriceNgn,
    currency: pricing.currency,
  });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
