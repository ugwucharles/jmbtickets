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
    customerUserId?: string | null;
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

    if (params.customerUserId) {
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
    }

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
