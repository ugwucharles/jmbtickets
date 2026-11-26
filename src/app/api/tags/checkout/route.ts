import crypto from "crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";
import { findWristbandProductById } from "@/lib/tags/wristband-catalog";
import { PaystackGatewayAdapter } from "@/lib/payments/payment-providers";

export const dynamic = "force-dynamic";

const wristbandCheckoutSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(1).max(100),
  customerName: z.string().trim().min(2, "Full name is required."),
  customerEmail: z.string().trim().email("Valid email is required."),
  customerPhone: z.string().trim().min(7, "Valid phone number is required."),
  deliveryAddress: z.string().trim().min(5, "Delivery address is required."),
  city: z.string().trim().min(2, "City / State is required."),
  notes: z.string().trim().max(500).optional(),
});

/**
 * POST /api/tags/checkout
 * Creates a PENDING WristbandOrder with authoritative server-side pricing
 * and initializes a Paystack checkout session.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const body = await req.json();
  const parsed = wristbandCheckoutSchema.parse(body);

  const product = await findWristbandProductById(parsed.productId);
  if (!product) {
    throw new BadRequestError("Selected wristband product was not found.");
  }

  const unitPriceKobo = product.priceKobo;
  const totalAmountKobo = unitPriceKobo * BigInt(parsed.quantity);

  const randomCode = crypto.randomBytes(4).toString("hex").toUpperCase();
  const orderReference = `JMB-TAG-${randomCode}`;
  const paystackReference = `${orderReference}-${Date.now()}`;

  const order = await prisma.wristbandOrder.create({
    data: {
      orderReference,
      paystackReference,
      productId: product.id,
      productName: product.name,
      quantity: parsed.quantity,
      unitPriceKobo,
      totalAmountKobo,
      currency: "NGN",
      customerName: parsed.customerName,
      customerEmail: parsed.customerEmail.toLowerCase(),
      customerPhone: parsed.customerPhone,
      deliveryAddress: parsed.deliveryAddress,
      city: parsed.city,
      notes: parsed.notes || null,
      status: "PENDING",
    },
  });

  const appOrigin =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ||
    req.nextUrl.origin;

  const callbackUrl = `${appOrigin}/tags/order?reference=${encodeURIComponent(
    paystackReference
  )}&verify=1`;

  const gateway = new PaystackGatewayAdapter();
  const initResult = await gateway.initializeTransaction({
    reference: paystackReference,
    amountMinorUnits: Number(totalAmountKobo),
    currency: "NGN",
    customerEmail: order.customerEmail,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    callbackUrl,
    metadata: {
      bookingId: order.id,
      bookingReference: order.orderReference,
      eventId: "WRISTBAND_ORDER",
      organizerId: "PLATFORM",
      expectedTicketCount: order.quantity,
      orderType: "WRISTBAND_TAG",
      productId: product.id,
      productName: product.name,
    },
  });

  return apiSuccess(
    {
      orderReference: order.orderReference,
      paystackReference: order.paystackReference,
      checkoutUrl: initResult.checkoutUrl,
    },
    undefined,
    201
  );
});
