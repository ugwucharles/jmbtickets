import {
  BookingStatus,
  PaymentStatus,
  RefundStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrganizerSubaccountMemoCode } from "@/lib/finance/ledger-service";
import { toMinorUnits } from "@/lib/utils";

export class FinancialReportingService {
  /**
   * Organizer-isolated financial dashboard summary, transaction history,
   * refund history, and settlement subaccount status.
   */
  static async getOrganizerFinancials(organizerId: string) {
    const [payments, refunds, paymentAccounts, memoAccount] = await Promise.all([
      prisma.payment.findMany({
        where: {
          booking: { event: { organizerId } },
        },
        include: {
          booking: {
            select: {
              id: true,
              bookingReference: true,
              status: true,
              expectedTicketCount: true,
              customerName: true,
              customerEmail: true,
              feePayer: true,
              ticketSubtotalKobo: true,
              platformFeeKobo: true,
              customerTotalKobo: true,
              organizerProceedsKobo: true,
              event: {
                select: {
                  id: true,
                  title: true,
                  slug: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.refund.findMany({
        where: { organizerId },
        include: {
          booking: {
            select: {
              id: true,
              bookingReference: true,
              event: { select: { id: true, title: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.paymentAccount.findMany({
        where: { organizerId, provider: "PAYSTACK" },
        select: {
          id: true,
          provider: true,
          providerAccountId: true,
          accountName: true,
          accountNumberLast4: true,
          bankName: true,
          isVerified: true,
          isPayoutEligible: true,
          isDefault: true,
          createdAt: true,
        },
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      }),
      prisma.ledgerAccount.findUnique({
        where: {
          code: getOrganizerSubaccountMemoCode(organizerId),
        },
        select: { balanceKobo: true },
      }),
    ]);

    let totalTicketsSold = 0;
    let grossBookingKobo = 0n;
    let platformCommissionKobo = 0n;
    let processingFeesKobo = 0n;
    let organizerProceedsKobo = 0n;
    let totalRefundedKobo = 0n;

    for (const p of payments) {
      if (
        p.status === PaymentStatus.COMPLETED ||
        p.status === PaymentStatus.REFUNDED
      ) {
        const amtKobo =
          p.amountKobo ?? BigInt(toMinorUnits(p.amount.toString()));
        const commKobo =
          p.platformCommissionKobo ?? p.booking.platformFeeKobo ?? 0n;
        const procFeeKobo = p.paystackFeeKobo ?? 0n;
        const orgKobo =
          p.organizerProceedsKobo ??
          p.booking.organizerProceedsKobo ??
          amtKobo - commKobo;

        if (
          p.booking.status === BookingStatus.CONFIRMED ||
          p.booking.status === BookingStatus.REFUNDED
        ) {
          totalTicketsSold += p.booking.expectedTicketCount;
        }
        grossBookingKobo += amtKobo;
        platformCommissionKobo += commKobo;
        processingFeesKobo += procFeeKobo;
        organizerProceedsKobo += orgKobo;
      }
    }

    for (const r of refunds) {
      if (r.status === RefundStatus.COMPLETED) {
        totalRefundedKobo += r.amountKobo;
      }
    }

    return {
      summary: {
        totalTicketsSold,
        grossBookingKobo: grossBookingKobo.toString(),
        platformCommissionKobo: platformCommissionKobo.toString(),
        processingFeesKobo: processingFeesKobo.toString(),
        organizerProceedsKobo: organizerProceedsKobo.toString(),
        totalRefundedKobo: totalRefundedKobo.toString(),
        ledgerMemoBalanceKobo: (memoAccount?.balanceKobo ?? 0n).toString(),
        completedPaymentCount: payments.filter(
          (p) => p.status === PaymentStatus.COMPLETED
        ).length,
        failedPaymentCount: payments.filter(
          (p) => p.status === PaymentStatus.FAILED
        ).length,
        pendingRefundCount: refunds.filter(
          (r) =>
            r.status === RefundStatus.REQUESTED ||
            r.status === RefundStatus.APPROVED ||
            r.status === RefundStatus.PROCESSING
        ).length,
      },
      settlementAccounts: paymentAccounts,
      transactions: payments.map((p) => ({
        id: p.id,
        bookingId: p.bookingId,
        bookingReference: p.booking.bookingReference,
        eventTitle: p.booking.event.title,
        customerName: p.booking.customerName,
        customerEmail: p.booking.customerEmail,
        status: p.status,
        provider: p.provider,
        providerReference: p.providerReference,
        subaccountCode: p.subaccountCode,
        paymentMethod: p.paymentMethod,
        ticketCount: p.booking.expectedTicketCount,
        amountKobo: (
          p.amountKobo ?? BigInt(toMinorUnits(p.amount.toString()))
        ).toString(),
        platformCommissionKobo: (
          p.platformCommissionKobo ??
          p.booking.platformFeeKobo ??
          0n
        ).toString(),
        paystackFeeKobo: (p.paystackFeeKobo ?? 0n).toString(),
        organizerProceedsKobo: (
          p.organizerProceedsKobo ??
          p.booking.organizerProceedsKobo ??
          0n
        ).toString(),
        feePayer: p.feePayer ?? p.booking.feePayer,
        verifiedAt: p.verifiedAt,
        createdAt: p.createdAt,
      })),
      refunds: refunds.map((r) => ({
        id: r.id,
        bookingId: r.bookingId,
        bookingReference: r.booking.bookingReference,
        eventTitle: r.booking.event.title,
        amountKobo: r.amountKobo.toString(),
        isPartial: r.isPartial,
        status: r.status,
        reason: r.reason,
        reviewNote: r.reviewNote,
        providerRefundReference: r.providerRefundReference,
        processedAt: r.processedAt,
        createdAt: r.createdAt,
      })),
    };
  }

  /**
   * SUPER_ADMIN platform-wide financial overview, ledger accounts, journal entries,
   * failed payments, reconciliation exceptions, refunds, and financial audit logs.
   */
  static async getAdminFinancialOverview() {
    const [
      ledgerAccounts,
      recentPayments,
      failedOrExceptionPayments,
      journalTransactions,
      refunds,
      auditLogs,
    ] = await Promise.all([
      prisma.ledgerAccount.findMany({
        orderBy: [{ accountType: "asc" }, { code: "asc" }],
      }),
      prisma.payment.findMany({
        include: {
          booking: {
            select: {
              id: true,
              bookingReference: true,
              status: true,
              requiresManualReview: true,
              event: {
                select: {
                  id: true,
                  title: true,
                  organizer: {
                    select: { id: true, organizationName: true },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.payment.findMany({
        where: {
          OR: [
            { status: { in: [PaymentStatus.FAILED, PaymentStatus.DISPUTED] } },
            { reconciliationStatus: "PENDING_REVIEW" },
            { booking: { requiresManualReview: true } },
          ],
        },
        include: {
          booking: {
            select: {
              id: true,
              bookingReference: true,
              status: true,
              requiresManualReview: true,
              issuanceError: true,
              event: { select: { id: true, title: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.journalTransaction.findMany({
        include: {
          entries: {
            include: {
              ledgerAccount: {
                select: { code: true, name: true, accountType: true },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.refund.findMany({
        include: {
          booking: {
            select: {
              id: true,
              bookingReference: true,
              customerName: true,
              customerEmail: true,
              event: { select: { id: true, title: true } },
            },
          },
          organizer: {
            select: { id: true, organizationName: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.auditLog.findMany({
        where: {
          action: {
            in: [
              "PAYMENT_VERIFIED",
              "PAYMENT_AMOUNT_MISMATCH",
              "PAYMENT_AFTER_EXPIRY_ALERT",
              "REFUND_REQUESTED",
              "REFUND_APPROVED",
              "REFUND_REJECTED",
              "REFUND_COMPLETED",
              "REFUND_FAILED",
              "EVENT_CANCELLATION_REFUND_INITIATED",
              "PLATFORM_SETTINGS_UPDATED",
            ],
          },
        },
        include: {
          user: { select: { id: true, email: true, role: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
    ]);

    let grossCompletedKobo = 0n;
    let totalCommissionKobo = 0n;
    let totalPaystackFeesKobo = 0n;
    let totalOrganizerProceedsKobo = 0n;

    for (const p of recentPayments) {
      if (p.status === PaymentStatus.COMPLETED) {
        grossCompletedKobo +=
          p.amountKobo ?? BigInt(toMinorUnits(p.amount.toString()));
        totalCommissionKobo += p.platformCommissionKobo ?? 0n;
        totalPaystackFeesKobo += p.paystackFeeKobo ?? 0n;
        totalOrganizerProceedsKobo += p.organizerProceedsKobo ?? 0n;
      }
    }

    return {
      summary: {
        grossCompletedKobo: grossCompletedKobo.toString(),
        totalCommissionKobo: totalCommissionKobo.toString(),
        totalPaystackFeesKobo: totalPaystackFeesKobo.toString(),
        totalOrganizerProceedsKobo: totalOrganizerProceedsKobo.toString(),
        exceptionCount: failedOrExceptionPayments.length,
        pendingRefundCount: refunds.filter(
          (r) =>
            r.status === RefundStatus.REQUESTED ||
            r.status === RefundStatus.APPROVED ||
            r.status === RefundStatus.PROCESSING
        ).length,
      },
      ledgerAccounts: ledgerAccounts.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        accountType: a.accountType,
        organizerId: a.organizerId,
        balanceKobo: a.balanceKobo.toString(),
      })),
      payments: recentPayments.map((p) => ({
        id: p.id,
        bookingId: p.bookingId,
        bookingReference: p.booking.bookingReference,
        eventTitle: p.booking.event.title,
        organizerName: p.booking.event.organizer.organizationName,
        status: p.status,
        reconciliationStatus: p.reconciliationStatus,
        reconciliationNote: p.reconciliationNote,
        providerReference: p.providerReference,
        subaccountCode: p.subaccountCode,
        amountKobo: (
          p.amountKobo ?? BigInt(toMinorUnits(p.amount.toString()))
        ).toString(),
        platformCommissionKobo: (p.platformCommissionKobo ?? 0n).toString(),
        paystackFeeKobo: (p.paystackFeeKobo ?? 0n).toString(),
        organizerProceedsKobo: (p.organizerProceedsKobo ?? 0n).toString(),
        verifiedAt: p.verifiedAt,
        createdAt: p.createdAt,
      })),
      exceptions: failedOrExceptionPayments.map((p) => ({
        id: p.id,
        bookingId: p.bookingId,
        bookingReference: p.booking.bookingReference,
        eventTitle: p.booking.event.title,
        status: p.status,
        reconciliationStatus: p.reconciliationStatus,
        reconciliationNote: p.reconciliationNote,
        failureReason: p.failureReason,
        requiresManualReview: p.booking.requiresManualReview,
        issuanceError: p.booking.issuanceError,
        providerReference: p.providerReference,
        amountKobo: (
          p.amountKobo ?? BigInt(toMinorUnits(p.amount.toString()))
        ).toString(),
        createdAt: p.createdAt,
      })),
      journalTransactions: journalTransactions.map((tx) => ({
        id: tx.id,
        idempotencyKey: tx.idempotencyKey,
        transactionType: tx.transactionType,
        bookingId: tx.bookingId,
        paymentId: tx.paymentId,
        reversesTransactionId: tx.reversesTransactionId,
        description: tx.description,
        createdAt: tx.createdAt,
        entries: tx.entries.map((e) => ({
          id: e.id,
          direction: e.direction,
          amountKobo: e.amountKobo.toString(),
          accountCode: e.ledgerAccount.code,
          accountName: e.ledgerAccount.name,
          accountType: e.ledgerAccount.accountType,
        })),
      })),
      refunds: refunds.map((r) => ({
        id: r.id,
        bookingId: r.bookingId,
        bookingReference: r.booking.bookingReference,
        eventTitle: r.booking.event.title,
        organizerName: r.organizer.organizationName,
        customerName: r.booking.customerName,
        customerEmail: r.booking.customerEmail,
        amountKobo: r.amountKobo.toString(),
        isPartial: r.isPartial,
        status: r.status,
        reason: r.reason,
        reviewNote: r.reviewNote,
        providerRefundReference: r.providerRefundReference,
        createdAt: r.createdAt,
        processedAt: r.processedAt,
      })),
      auditLogs,
    };
  }
}
