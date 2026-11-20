import { NotificationType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getActiveEmailProvider } from "@/lib/email/email-service";
import { getTrustedAppBaseUrl } from "@/lib/auth/csrf";
import { formatKoboToNaira } from "@/lib/finance/fee-calculator";

export interface DispatchNotificationInput {
  userId: string;
  organizerId?: string | null;
  type: NotificationType;
  title: string;
  message: string;
  linkUrl?: string | null;
  metadata?: Record<string, unknown>;
  idempotencyKey: string;
  email?: {
    to: string;
    subject: string;
    body: string;
  };
}

export class NotificationService {
  /**
   * Idempotently creates an in-app Notification (and optionally dispatches email).
   * Duplicate calls with the same `idempotencyKey` are no-ops, preventing duplicate
   * notifications during webhook retries.
   */
  static async dispatch(input: DispatchNotificationInput) {
    try {
      const created = await prisma.notification.create({
        data: {
          userId: input.userId,
          organizerId: input.organizerId ?? null,
          type: input.type,
          title: input.title,
          message: input.message,
          linkUrl: input.linkUrl ?? null,
          metadata: (input.metadata ?? undefined) as
            | Prisma.InputJsonValue
            | undefined,
          idempotencyKey: input.idempotencyKey,
        },
      });

      if (input.email && input.email.to) {
        try {
          await getActiveEmailProvider().sendEmail({
            to: input.email.to,
            subject: input.email.subject,
            body: input.email.body,
          });
          await prisma.notification.update({
            where: { id: created.id },
            data: { emailSent: true },
          });
        } catch (emailErr) {
          const msg =
            emailErr instanceof Error ? emailErr.message : String(emailErr);
          await prisma.notification.update({
            where: { id: created.id },
            data: { emailSent: false, emailError: msg.slice(0, 500) },
          });
        }
      }

      return { notification: created, duplicate: false as const };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const existing = await prisma.notification.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (existing) {
          return { notification: existing, duplicate: true as const };
        }
      }
      throw err;
    }
  }

  static async notifyPaymentSucceeded(params: {
    paymentId: string;
    bookingId: string;
    bookingReference: string;
    customerUserId: string;
    customerEmail: string;
    customerName: string;
    eventTitle: string;
    organizerId: string;
    organizerUserId: string;
    organizerEmail: string;
    organizerName: string;
    amountKobo: bigint;
    organizerProceedsKobo: bigint;
    ticketCount: number;
  }) {
    const appUrl = getTrustedAppBaseUrl();
    const formattedTotal = formatKoboToNaira(params.amountKobo);
    const formattedProceeds = formatKoboToNaira(params.organizerProceedsKobo);

    await this.dispatch({
      userId: params.customerUserId,
      type: NotificationType.PAYMENT_SUCCEEDED,
      title: `Payment confirmed for ${params.eventTitle}`,
      message: `Your payment of ${formattedTotal} for booking ${params.bookingReference} was successful.`,
      linkUrl: `/bookings/${params.bookingId}`,
      metadata: {
        paymentId: params.paymentId,
        bookingId: params.bookingId,
        bookingReference: params.bookingReference,
        amountKobo: params.amountKobo.toString(),
      },
      idempotencyKey: `notif:pay_ok:cust:${params.paymentId}`,
      email: {
        to: params.customerEmail,
        subject: `Payment Confirmed — ${params.eventTitle} (${params.bookingReference})`,
        body: [
          `Hello ${params.customerName},`,
          "",
          `We have confirmed your payment of ${formattedTotal} for ${params.eventTitle}.`,
          `Booking Reference: ${params.bookingReference}`,
          `Tickets: ${params.ticketCount}`,
          "",
          `View your booking: ${appUrl}/bookings/${params.bookingId}`,
        ].join("\n"),
      },
    });

    await this.dispatch({
      userId: params.organizerUserId,
      organizerId: params.organizerId,
      type: NotificationType.ORGANIZER_SALE,
      title: `New ticket sale: ${params.eventTitle}`,
      message: `Booking ${params.bookingReference} (${params.ticketCount} ticket(s)) confirmed. Your proceeds: ${formattedProceeds}.`,
      linkUrl: `/organizer/financials`,
      metadata: {
        paymentId: params.paymentId,
        bookingId: params.bookingId,
        bookingReference: params.bookingReference,
        organizerProceedsKobo: params.organizerProceedsKobo.toString(),
      },
      idempotencyKey: `notif:pay_ok:org:${params.paymentId}`,
      email: {
        to: params.organizerEmail,
        subject: `New Sale: ${params.bookingReference} — ${params.eventTitle}`,
        body: [
          `Hello ${params.organizerName},`,
          "",
          `A new booking (${params.bookingReference}) for "${params.eventTitle}" has been paid and confirmed.`,
          `Tickets Sold: ${params.ticketCount}`,
          `Organizer Proceeds: ${formattedProceeds}`,
          "",
          `View financials: ${appUrl}/organizer/financials`,
        ].join("\n"),
      },
    });
  }

  static async notifyPaymentFailed(params: {
    paymentId: string;
    bookingId: string;
    bookingReference: string;
    customerUserId: string;
    customerEmail: string;
    customerName: string;
    eventTitle: string;
    amountKobo: bigint;
    reason: string;
  }) {
    const appUrl = getTrustedAppBaseUrl();
    const formattedTotal = formatKoboToNaira(params.amountKobo);

    await this.dispatch({
      userId: params.customerUserId,
      type: NotificationType.PAYMENT_FAILED,
      title: `Payment failed for ${params.eventTitle}`,
      message: `Your payment attempt (${formattedTotal}) for booking ${params.bookingReference} failed: ${params.reason}`,
      linkUrl: `/bookings/${params.bookingId}`,
      metadata: {
        paymentId: params.paymentId,
        bookingId: params.bookingId,
        reason: params.reason,
      },
      idempotencyKey: `notif:pay_fail:cust:${params.paymentId}:${params.reason.slice(0, 32)}`,
      email: {
        to: params.customerEmail,
        subject: `Payment Failed — ${params.eventTitle} (${params.bookingReference})`,
        body: [
          `Hello ${params.customerName},`,
          "",
          `Your payment of ${formattedTotal} for "${params.eventTitle}" (${params.bookingReference}) was not successful.`,
          `Reason: ${params.reason}`,
          "",
          `You can retry payment before your reservation expires: ${appUrl}/bookings/${params.bookingId}`,
        ].join("\n"),
      },
    });
  }

  static async notifyTicketsIssued(params: {
    bookingId: string;
    bookingReference: string;
    customerUserId: string;
    eventTitle: string;
    ticketCount: number;
  }) {
    await this.dispatch({
      userId: params.customerUserId,
      type: NotificationType.TICKETS_ISSUED,
      title: `Tickets issued for ${params.eventTitle}`,
      message: `${params.ticketCount} QR ticket(s) have been issued for booking ${params.bookingReference}.`,
      linkUrl: `/bookings/${params.bookingId}`,
      metadata: {
        bookingId: params.bookingId,
        ticketCount: params.ticketCount,
      },
      idempotencyKey: `notif:tickets_issued:${params.bookingId}`,
    });
  }

  static async notifyRefundRequested(params: {
    refundId: string;
    bookingId: string;
    bookingReference: string;
    customerUserId: string;
    customerEmail: string;
    customerName: string;
    organizerId: string;
    organizerUserId: string;
    organizerEmail: string;
    eventTitle: string;
    amountKobo: bigint;
    reason: string;
  }) {
    const formatted = formatKoboToNaira(params.amountKobo);
    await this.dispatch({
      userId: params.customerUserId,
      type: NotificationType.REFUND_REQUESTED,
      title: `Refund request received (${params.bookingReference})`,
      message: `Your refund request of ${formatted} for ${params.eventTitle} is under review.`,
      linkUrl: `/bookings/${params.bookingId}`,
      metadata: { refundId: params.refundId, bookingId: params.bookingId },
      idempotencyKey: `notif:refund_req:cust:${params.refundId}`,
      email: {
        to: params.customerEmail,
        subject: `Refund Request Received — ${params.bookingReference}`,
        body: `Hello ${params.customerName},\n\nWe received your refund request of ${formatted} for "${params.eventTitle}" (${params.bookingReference}).\nReason: ${params.reason}\n\nOur team will review it shortly.`,
      },
    });

    await this.dispatch({
      userId: params.organizerUserId,
      organizerId: params.organizerId,
      type: NotificationType.ORGANIZER_REFUND_ALERT,
      title: `Refund requested for ${params.eventTitle}`,
      message: `A refund of ${formatted} was requested on booking ${params.bookingReference}.`,
      linkUrl: `/organizer/financials`,
      metadata: { refundId: params.refundId, bookingId: params.bookingId },
      idempotencyKey: `notif:refund_req:org:${params.refundId}`,
      email: {
        to: params.organizerEmail,
        subject: `Refund Alert — ${params.bookingReference}`,
        body: `A refund of ${formatted} has been requested for "${params.eventTitle}" (${params.bookingReference}). Reason: ${params.reason}`,
      },
    });
  }

  static async notifyRefundDecision(params: {
    refundId: string;
    bookingId: string;
    bookingReference: string;
    customerUserId: string;
    customerEmail: string;
    customerName: string;
    eventTitle: string;
    amountKobo: bigint;
    decision: "APPROVED" | "REJECTED";
    reviewNote?: string | null;
  }) {
    const formatted = formatKoboToNaira(params.amountKobo);
    const type =
      params.decision === "APPROVED"
        ? NotificationType.REFUND_APPROVED
        : NotificationType.REFUND_REJECTED;
    const label = params.decision === "APPROVED" ? "approved" : "rejected";

    await this.dispatch({
      userId: params.customerUserId,
      type,
      title: `Refund ${label} (${params.bookingReference})`,
      message:
        params.decision === "APPROVED"
          ? `Your refund of ${formatted} for ${params.eventTitle} was approved and is being processed.`
          : `Your refund request of ${formatted} for ${params.eventTitle} was rejected.${params.reviewNote ? ` Note: ${params.reviewNote}` : ""}`,
      linkUrl: `/bookings/${params.bookingId}`,
      metadata: { refundId: params.refundId, decision: params.decision },
      idempotencyKey: `notif:refund_${label}:cust:${params.refundId}`,
      email: {
        to: params.customerEmail,
        subject: `Refund ${params.decision === "APPROVED" ? "Approved" : "Rejected"} — ${params.bookingReference}`,
        body: [
          `Hello ${params.customerName},`,
          "",
          `Your refund request of ${formatted} for "${params.eventTitle}" (${params.bookingReference}) has been ${label}.`,
          params.reviewNote ? `Review Note: ${params.reviewNote}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      },
    });
  }

  static async notifyRefundCompleted(params: {
    refundId: string;
    bookingId: string;
    bookingReference: string;
    customerUserId: string;
    customerEmail: string;
    customerName: string;
    organizerId: string;
    organizerUserId: string;
    organizerEmail: string;
    eventTitle: string;
    amountKobo: bigint;
    providerRefundReference: string;
  }) {
    const formatted = formatKoboToNaira(params.amountKobo);
    await this.dispatch({
      userId: params.customerUserId,
      type: NotificationType.REFUND_COMPLETED,
      title: `Refund completed (${params.bookingReference})`,
      message: `Your refund of ${formatted} for ${params.eventTitle} has been completed (Ref: ${params.providerRefundReference}).`,
      linkUrl: `/bookings/${params.bookingId}`,
      metadata: {
        refundId: params.refundId,
        providerRefundReference: params.providerRefundReference,
      },
      idempotencyKey: `notif:refund_done:cust:${params.refundId}`,
      email: {
        to: params.customerEmail,
        subject: `Refund Completed — ${params.bookingReference}`,
        body: `Hello ${params.customerName},\n\nYour refund of ${formatted} for "${params.eventTitle}" (${params.bookingReference}) has been processed.\nRefund Reference: ${params.providerRefundReference}`,
      },
    });

    await this.dispatch({
      userId: params.organizerUserId,
      organizerId: params.organizerId,
      type: NotificationType.ORGANIZER_REFUND_ALERT,
      title: `Refund completed: ${params.eventTitle}`,
      message: `A refund of ${formatted} on booking ${params.bookingReference} was completed (Ref: ${params.providerRefundReference}).`,
      linkUrl: `/organizer/financials`,
      metadata: {
        refundId: params.refundId,
        providerRefundReference: params.providerRefundReference,
      },
      idempotencyKey: `notif:refund_done:org:${params.refundId}`,
      email: {
        to: params.organizerEmail,
        subject: `Refund Completed — ${params.bookingReference}`,
        body: `A refund of ${formatted} for "${params.eventTitle}" (${params.bookingReference}) has been completed.\nRefund Reference: ${params.providerRefundReference}`,
      },
    });
  }

  static async listUserNotifications(userId: string, limit = 30) {
    const [items, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: Math.min(Math.max(limit, 1), 100),
      }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);
    return { items, unreadCount };
  }

  static async markAsRead(userId: string, notificationId?: string) {
    const now = new Date();
    if (notificationId) {
      await prisma.notification.updateMany({
        where: { id: notificationId, userId, isRead: false },
        data: { isRead: true, readAt: now },
      });
    } else {
      await prisma.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true, readAt: now },
      });
    }
    return { updated: true };
  }
}
