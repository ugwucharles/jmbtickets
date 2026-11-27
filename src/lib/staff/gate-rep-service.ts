import { GateRepOrderStatus, Prisma, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BadRequestError, NotFoundError } from "@/lib/api/api-error";
import { PaystackGatewayAdapter } from "@/lib/payments/payment-providers";
import { emailService } from "@/lib/email/email-service";
import { getTrustedAppBaseUrl } from "@/lib/auth/csrf";

export const GATE_REP_PRICING_SETTING_KEY = "gate_rep_pricing";
export const DEFAULT_GATE_REP_UNIT_PRICE_NGN = 30_000;
export const MIN_GATE_REP_PRICE_NGN = 1_000;
export const MAX_GATE_REP_PRICE_NGN = 1_000_000;
export const MAX_GATE_REPS_PER_ORDER = 20;

export interface GateRepPricing {
  unitPriceNgn: number;
  unitPriceKobo: bigint;
  currency: "NGN";
}

export interface SerializedGateRepOrder {
  id: string;
  orderReference: string;
  paystackReference: string;
  organizerId: string;
  eventId: string;
  repCount: number;
  unitPriceNgn: number;
  totalAmountNgn: number;
  currency: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string | null;
  status: GateRepOrderStatus;
  paidAt: string | null;
  assignedAt: string | null;
  createdAt: string;
  organizer?: {
    id: string;
    organizationName: string;
    contactEmail: string;
    contactPhone: string | null;
  };
  event?: {
    id: string;
    title: string;
    startsAt: string;
    venue: string | null;
    city: string | null;
    status: string;
  };
}

export const GATE_REP_ORDER_INCLUDE = {
  organizer: {
    select: {
      id: true,
      organizationName: true,
      contactEmail: true,
      contactPhone: true,
    },
  },
  event: {
    select: {
      id: true,
      title: true,
      startsAt: true,
      venue: true,
      city: true,
      status: true,
    },
  },
} satisfies Prisma.GateRepOrderInclude;

type GateRepOrderWithRelations = Prisma.GateRepOrderGetPayload<{
  include: typeof GATE_REP_ORDER_INCLUDE;
}>;

export function serializeGateRepOrder(
  order: GateRepOrderWithRelations
): SerializedGateRepOrder {
  return {
    id: order.id,
    orderReference: order.orderReference,
    paystackReference: order.paystackReference,
    organizerId: order.organizerId,
    eventId: order.eventId,
    repCount: order.repCount,
    unitPriceNgn: Number(order.unitPriceKobo) / 100,
    totalAmountNgn: Number(order.totalAmountKobo) / 100,
    currency: order.currency,
    contactName: order.contactName,
    contactEmail: order.contactEmail,
    contactPhone: order.contactPhone,
    notes: order.notes,
    status: order.status,
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    assignedAt: order.assignedAt ? order.assignedAt.toISOString() : null,
    createdAt: order.createdAt.toISOString(),
    organizer: order.organizer
      ? {
          id: order.organizer.id,
          organizationName: order.organizer.organizationName,
          contactEmail: order.organizer.contactEmail,
          contactPhone: order.organizer.contactPhone,
        }
      : undefined,
    event: order.event
      ? {
          id: order.event.id,
          title: order.event.title,
          startsAt: order.event.startsAt.toISOString(),
          venue: order.event.venue,
          city: order.event.city,
          status: order.event.status,
        }
      : undefined,
  };
}

export async function getGateRepPricing(): Promise<GateRepPricing> {
  try {
    const setting = await prisma.platformSetting.findUnique({
      where: { key: GATE_REP_PRICING_SETTING_KEY },
      select: { value: true },
    });

    if (setting?.value && typeof setting.value === "object") {
      const record = setting.value as Record<string, unknown>;
      const raw =
        typeof record.unitPriceNgn === "number"
          ? record.unitPriceNgn
          : Number(record.unitPriceNgn);
      if (
        Number.isFinite(raw) &&
        raw >= MIN_GATE_REP_PRICE_NGN &&
        raw <= MAX_GATE_REP_PRICE_NGN
      ) {
        const rounded = Math.round(raw);
        return {
          unitPriceNgn: rounded,
          unitPriceKobo: BigInt(rounded) * BigInt(100),
          currency: "NGN",
        };
      }
    }
  } catch {
    // Fall back to default pricing if setting read fails
  }

  return {
    unitPriceNgn: DEFAULT_GATE_REP_UNIT_PRICE_NGN,
    unitPriceKobo: BigInt(DEFAULT_GATE_REP_UNIT_PRICE_NGN) * BigInt(100),
    currency: "NGN",
  };
}

export async function updateGateRepPricing(
  unitPriceNgn: number,
  updatedById?: string
): Promise<GateRepPricing> {
  const rounded = Math.round(unitPriceNgn);
  if (
    !Number.isFinite(rounded) ||
    rounded < MIN_GATE_REP_PRICE_NGN ||
    rounded > MAX_GATE_REP_PRICE_NGN
  ) {
    throw new BadRequestError(
      `Representative fee must be between ₦${MIN_GATE_REP_PRICE_NGN.toLocaleString()} and ₦${MAX_GATE_REP_PRICE_NGN.toLocaleString()}.`
    );
  }

  await prisma.platformSetting.upsert({
    where: { key: GATE_REP_PRICING_SETTING_KEY },
    create: {
      key: GATE_REP_PRICING_SETTING_KEY,
      value: { unitPriceNgn: rounded, currency: "NGN" },
      description:
        "Fixed fee per JMB Gate Scanner Representative hired by organizers (NGN).",
      updatedById: updatedById ?? null,
    },
    update: {
      value: { unitPriceNgn: rounded, currency: "NGN" },
      updatedById: updatedById ?? null,
    },
  });

  return {
    unitPriceNgn: rounded,
    unitPriceKobo: BigInt(rounded) * BigInt(100),
    currency: "NGN",
  };
}

function formatNaira(amountNgn: number): string {
  return `₦${Math.round(amountNgn).toLocaleString("en-NG")}`;
}

async function sendGateRepPaidEmails(order: SerializedGateRepOrder) {
  const appUrl = getTrustedAppBaseUrl();
  const eventTitle = order.event?.title || "Event";
  const orgName = order.organizer?.organizationName || order.contactName;
  const totalFormatted = formatNaira(order.totalAmountNgn);
  const unitFormatted = formatNaira(order.unitPriceNgn);
  const repWord = order.repCount === 1 ? "Representative" : "Representatives";

  try {
    await emailService.sendEmail({
      to: order.contactEmail,
      subject: `JMB Gate Representatives Confirmed — ${order.orderReference}`,
      body: [
        `Hello ${order.contactName},`,
        "",
        `Your payment of ${totalFormatted} for ${order.repCount} JMB Gate ${repWord} (${unitFormatted} each) for "${eventTitle}" has been confirmed.`,
        `Reference: ${order.orderReference}`,
        "",
        "Our JMB operations team has been notified and will assign your dedicated gate scanner representatives to your event.",
        `View your booking: ${appUrl}/organizer/staff`,
      ].join("\n"),
    });
  } catch (err) {
    console.warn("[GateRepService] Organizer confirmation email failed:", err);
  }

  try {
    const superAdmins = await prisma.user.findMany({
      where: {
        role: UserRole.SUPER_ADMIN,
        isActive: true,
      },
      select: { email: true },
    });

    const adminEmails = Array.from(
      new Set(
        superAdmins
          .map((u) => u.email?.trim().toLowerCase())
          .filter((e): e is string => Boolean(e))
      )
    );

    await Promise.all(
      adminEmails.map((adminEmail) =>
        emailService
          .sendEmail({
            to: adminEmail,
            subject: `[Paid] ${orgName} hired ${order.repCount} Gate ${repWord} — ${eventTitle}`,
            body: [
              `New paid JMB Gate Representative booking:`,
              "",
              `Order Reference: ${order.orderReference}`,
              `Organizer: ${orgName}`,
              `Event: ${eventTitle}`,
              `Representatives Hired: ${order.repCount} (${unitFormatted} each)`,
              `Total Paid: ${totalFormatted}`,
              `Contact: ${order.contactName} · ${order.contactPhone} · ${order.contactEmail}`,
              ...(order.notes ? [`Notes: ${order.notes}`] : []),
              "",
              `Assign gate scanner staff here: ${appUrl}/admin/staff`,
            ].join("\n"),
          })
          .catch((err) => {
            console.warn(
              `[GateRepService] Admin alert email failed for ${adminEmail}:`,
              err
            );
          })
      )
    );
  } catch (err) {
    console.warn("[GateRepService] Super admin lookup/email failed:", err);
  }
}

export interface GateRepVerifyResult {
  outcome: "PAID" | "PENDING" | "FAILED";
  order: SerializedGateRepOrder;
  failureReason?: string;
}

/**
 * Authoritatively verifies Paystack payment for a GateRepOrder.
 * Idempotent across browser redirect verification and server-to-server Paystack webhooks.
 */
export async function verifyGateRepOrderPayment(
  paystackReference: string
): Promise<GateRepVerifyResult> {
  const order = await prisma.gateRepOrder.findUnique({
    where: { paystackReference },
    include: GATE_REP_ORDER_INCLUDE,
  });

  if (!order) {
    throw new NotFoundError("Gate representative booking not found.");
  }

  if (
    order.status === GateRepOrderStatus.PAID ||
    order.status === GateRepOrderStatus.ASSIGNED ||
    order.status === GateRepOrderStatus.COMPLETED
  ) {
    return {
      outcome: "PAID",
      order: serializeGateRepOrder(order),
    };
  }

  const gateway = new PaystackGatewayAdapter();
  const verification = await gateway.verifyTransaction(paystackReference);

  if (verification.status === "success") {
    if (BigInt(verification.amountMinorUnits) < order.totalAmountKobo) {
      throw new BadRequestError(
        "Paid amount is less than the gate representative booking total."
      );
    }

    const transitioned = await prisma.gateRepOrder.updateMany({
      where: {
        id: order.id,
        status: { in: [GateRepOrderStatus.PENDING, GateRepOrderStatus.FAILED] },
      },
      data: {
        status: GateRepOrderStatus.PAID,
        paidAt: new Date(),
      },
    });

    const refreshed = await prisma.gateRepOrder.findUnique({
      where: { id: order.id },
      include: GATE_REP_ORDER_INCLUDE,
    });

    const serialized = serializeGateRepOrder(refreshed ?? order);

    if (transitioned.count === 1) {
      await sendGateRepPaidEmails(serialized);
    }

    return {
      outcome: "PAID",
      order: serialized,
    };
  }

  if (verification.status === "pending") {
    return {
      outcome: "PENDING",
      order: serializeGateRepOrder(order),
    };
  }

  const failed = await prisma.gateRepOrder.update({
    where: { id: order.id },
    data: { status: GateRepOrderStatus.FAILED },
    include: GATE_REP_ORDER_INCLUDE,
  });

  return {
    outcome: "FAILED",
    failureReason: verification.failureReason || "Payment did not complete.",
    order: serializeGateRepOrder(failed),
  };
}
