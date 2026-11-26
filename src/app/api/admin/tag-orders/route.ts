import { NextRequest } from "next/server";
import { Prisma, WristbandOrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set<string>(Object.values(WristbandOrderStatus));

/**
 * GET /api/admin/tag-orders
 * Paginated, filterable Wristband / Tag orders table for SUPER_ADMIN.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  await requireSuperAdminRole(bearerToken);

  const { searchParams } = req.nextUrl;
  const statusParam = (searchParams.get("status") || "ALL").trim().toUpperCase();
  if (statusParam !== "ALL" && !VALID_STATUSES.has(statusParam)) {
    throw new BadRequestError(`Invalid tag order status filter: ${statusParam}`);
  }

  const search = searchParams.get("search")?.trim() || undefined;
  const pageRaw = parseInt(searchParams.get("page") || "1", 10);
  const pageSizeRaw = parseInt(searchParams.get("pageSize") || "25", 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;
  const pageSize = Number.isFinite(pageSizeRaw)
    ? Math.min(100, Math.max(1, pageSizeRaw))
    : 25;
  const skip = (page - 1) * pageSize;

  const where: Prisma.WristbandOrderWhereInput = {
    ...(statusParam !== "ALL"
      ? { status: statusParam as WristbandOrderStatus }
      : {}),
    ...(search
      ? {
          OR: [
            { orderReference: { contains: search, mode: "insensitive" } },
            { paystackReference: { contains: search, mode: "insensitive" } },
            { productName: { contains: search, mode: "insensitive" } },
            { customerName: { contains: search, mode: "insensitive" } },
            { customerEmail: { contains: search, mode: "insensitive" } },
            { customerPhone: { contains: search, mode: "insensitive" } },
            { city: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [orders, total] = await Promise.all([
    prisma.wristbandOrder.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: "desc" },
    }),
    prisma.wristbandOrder.count({ where }),
  ]);

  const res = apiSuccess(
    orders.map((o) => ({
      id: o.id,
      orderReference: o.orderReference,
      paystackReference: o.paystackReference,
      productId: o.productId,
      productName: o.productName,
      quantity: o.quantity,
      unitPriceNgn: Number(o.unitPriceKobo) / 100,
      totalAmountNgn: Number(o.totalAmountKobo) / 100,
      currency: o.currency,
      customerName: o.customerName,
      customerEmail: o.customerEmail,
      customerPhone: o.customerPhone,
      deliveryAddress: o.deliveryAddress,
      city: o.city,
      notes: o.notes,
      status: o.status,
      paidAt: o.paidAt ? o.paidAt.toISOString() : null,
      createdAt: o.createdAt.toISOString(),
    })),
    {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }
  );
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
