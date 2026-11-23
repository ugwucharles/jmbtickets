import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError, NotFoundError } from "@/lib/api/api-error";
import { PaystackGatewayAdapter } from "@/lib/payments/payment-providers";

export const dynamic = "force-dynamic";

const verifySchema = z.object({
  reference: z.string().trim().min(3),
});

function serializeOrder(order: {
  id: string;
  orderReference: string;
  paystackReference: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPriceKobo: bigint;
  totalAmountKobo: bigint;
  currency: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryAddress: string;
  city: string;
  notes: string | null;
  status: string;
  paidAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: order.id,
    orderReference: order.orderReference,
    paystackReference: order.paystackReference,
    productId: order.productId,
    productName: order.productName,
    quantity: order.quantity,
    unitPriceNgn: Number(order.unitPriceKobo) / 100,
    totalAmountNgn: Number(order.totalAmountKobo) / 100,
    currency: order.currency,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    customerPhone: order.customerPhone,
    deliveryAddress: order.deliveryAddress,
    city: order.city,
    notes: order.notes,
    status: order.status,
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    createdAt: order.createdAt.toISOString(),
  };
}

/**
 * POST /api/tags/verify
 * Authoritatively verifies Paystack payment for a WristbandOrder.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  const body = await req.json();
  const { reference } = verifySchema.parse(body);

  const order = await prisma.wristbandOrder.findUnique({
    where: { paystackReference: reference },
  });

  if (!order) {
    throw new NotFoundError("Wristband order not found.");
  }

  if (order.status === "PAID") {
    return apiSuccess({
      outcome: "PAID",
      order: serializeOrder(order),
    });
  }

  const gateway = new PaystackGatewayAdapter();
  const verification = await gateway.verifyTransaction(reference);

  if (verification.status === "success") {
    if (BigInt(verification.amountMinorUnits) < order.totalAmountKobo) {
      throw new BadRequestError(
        "Paid amount is less than the wristband order total."
      );
    }

    const updated = await prisma.wristbandOrder.update({
      where: { id: order.id },
      data: {
        status: "PAID",
        paidAt: new Date(),
      },
    });

    return apiSuccess({
      outcome: "PAID",
      order: serializeOrder(updated),
    });
  }

  if (verification.status === "pending") {
    return apiSuccess({
      outcome: "PENDING",
      order: serializeOrder(order),
    });
  }

  const failed = await prisma.wristbandOrder.update({
    where: { id: order.id },
    data: { status: "FAILED" },
  });

  return apiSuccess({
    outcome: "FAILED",
    failureReason: verification.failureReason || "Payment did not complete.",
    order: serializeOrder(failed),
  });
});
