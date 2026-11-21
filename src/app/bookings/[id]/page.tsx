"use client";

import { useEffect, useState, useCallback, use, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Navbar } from "@/components/navigation/navbar";
import { TicketQrCode } from "@/components/tickets/ticket-qr-code";

interface BookingTicket {
  id: string;
  ticketNumber: string;
  attendeeName?: string | null;
  attendeeEmail?: string | null;
  pricePaid: string;
  status: "VALID" | "USED" | "CANCELLED" | "REFUNDED";
  qrPayload?: string | null;
  ticketType: {
    id: string;
    name: string;
  };
}

interface BookingDetail {
  id: string;
  bookingReference: string;
  customerName?: string | null;
  customerEmail?: string | null;
  totalAmount: string;
  ticketSubtotalKobo?: string | null;
  platformFeeKobo?: string | null;
  customerTotalKobo?: string | null;
  feePayer?: "CUSTOMER_PAYS" | "ORGANIZER_PAYS" | null;
  currency: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | "REFUNDED";
  expectedTicketCount: number;
  ticketsIssued: boolean;
  issuanceError?: string | null;
  requiresManualReview: boolean;
  expiresAt?: string | null;
  confirmedAt?: string | null;
  event: {
    id: string;
    title: string;
    slug: string;
    startsAt: string;
    endsAt: string;
    venue?: string | null;
    city?: string | null;
    country?: string | null;
    isOnline: boolean;
  };
  items: Array<{
    id: string;
    quantity: number;
    unitPrice: string;
    subtotal: string;
    currency: string;
    ticketType: {
      id: string;
      name: string;
    };
  }>;
  payments: Array<{
    id: string;
    provider: string;
    providerReference?: string | null;
    amount: string;
    currency: string;
    status: string;
    paymentMethod?: string | null;
    failureReason?: string | null;
    verifiedAt?: string | null;
  }>;
  tickets: BookingTicket[];
  emailOutbox: Array<{
    id: string;
    status: string;
    attempts: number;
    lastError?: string | null;
  }>;
  refunds?: Array<{
    id: string;
    status: "REQUESTED" | "APPROVED" | "PROCESSING" | "COMPLETED" | "REJECTED" | "FAILED";
    amountKobo: string | bigint;
    currency: string;
    reason: string;
    reviewNote?: string | null;
    providerRefundReference?: string | null;
    ticketIds?: string[] | null;
    createdAt: string;
    processedAt?: string | null;
  }>;
}

function BookingDetailContent({ bookingId }: { bookingId: string }) {
  const searchParams = useSearchParams();

  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  const [selectedProvider] = useState<"PAYSTACK">("PAYSTACK");
  const [actionLoading, setActionLoading] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [refundOpen, setRefundOpen] = useState(false);

  const loadBooking = useCallback(() => {
    setLoading(true);
    fetch(`/api/bookings/${encodeURIComponent(bookingId)}`)
      .then((res) => {
        if (res.status === 401) {
          window.location.href = `/login?redirect=/bookings/${encodeURIComponent(bookingId)}`;
          return null;
        }
        return res.json();
      })
      .then((json) => {
        if (!json) return;
        if (json.success && json.data) {
          setBooking(json.data);
        } else {
          setError(json.error?.message || "Failed to load booking.");
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => setLoading(false));
  }, [bookingId]);

  const verifyPaymentReference = useCallback(
    async (reference: string, provider?: string, transactionId?: string) => {
      setActionLoading(true);
      setFeedback({
        type: "info",
        message: "Verifying payment with gateway server...",
      });

      try {
        const res = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reference,
            ...(provider === "PAYSTACK" ? { provider } : {}),
            ...(transactionId ? { transactionId } : {}),
            bookingId,
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error?.message || "Payment verification failed.");
        }

        const outcome = json.data?.outcome;
        if (outcome === "CONFIRMED_AND_ISSUED") {
          setFeedback({
            type: "success",
            message: "Payment verified! Your individual QR tickets have been issued.",
          });
        } else if (outcome === "PENDING") {
          setFeedback({
            type: "info",
            message: "Payment is still pending confirmation from the gateway.",
          });
        } else if (outcome === "PAYMENT_AFTER_EXPIRY") {
          setFeedback({
            type: "error",
            message:
              json.data?.message ||
              "Payment arrived after booking expiration and has been flagged for administrator review/refund.",
          });
        } else {
          setFeedback({
            type: "error",
            message: json.data?.failureReason || "Payment did not succeed.",
          });
        }

        loadBooking();
      } catch (err) {
        setFeedback({
          type: "error",
          message:
            err instanceof Error ? err.message : "Payment verification failed.",
        });
      } finally {
        setActionLoading(false);
      }
    },
    [bookingId, loadBooking]
  );

  useEffect(() => {
    loadBooking();
  }, [loadBooking]);

  // Auto-verify on provider callback redirect (never trusting URL query params as proof)
  useEffect(() => {
    const ref =
      searchParams.get("reference") ||
      searchParams.get("trxref") ||
      searchParams.get("tx_ref");
    const providerParam = searchParams.get("provider")?.toUpperCase();
    const txId = searchParams.get("transaction_id") || undefined;

    if (ref && searchParams.get("verify") === "1") {
      verifyPaymentReference(ref, providerParam, txId);
    }
  }, [searchParams, verifyPaymentReference]);

  const handlePayNow = async () => {
    if (!booking) return;
    setActionLoading(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/payments/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
          provider: selectedProvider,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Failed to initialize payment checkout."
        );
      }

      if (json.data?.checkoutUrl) {
        window.location.href = json.data.checkoutUrl;
      } else {
        throw new Error("No checkout URL returned by payment gateway.");
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Payment initialization failed.",
      });
      setActionLoading(false);
    }
  };

  const handleConfirmFree = async () => {
    if (!booking) return;
    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/bookings/${encodeURIComponent(booking.id)}/confirm-free`,
        { method: "POST" }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to confirm tickets.");
      }
      setFeedback({
        type: "success",
        message: "Free tickets confirmed and issued!",
      });
      loadBooking();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Confirmation failed.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelBooking = async () => {
    if (!booking) return;
    if (!confirm("Cancel this pending reservation and release your tickets?")) {
      return;
    }
    setActionLoading(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(booking.id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to cancel booking.");
      }
      setFeedback({
        type: "info",
        message: "Booking cancelled and reserved inventory released.",
      });
      loadBooking();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Cancellation failed.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRetryEmail = async () => {
    if (!booking) return;
    setActionLoading(true);
    try {
      const res = await fetch(
        `/api/bookings/${encodeURIComponent(booking.id)}/retry-email`,
        { method: "POST" }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to resend ticket email.");
      }
      setFeedback({
        type: json.data?.status === "SENT" ? "success" : "error",
        message:
          json.data?.status === "SENT"
            ? "Ticket confirmation email dispatched!"
            : `Email delivery failed: ${json.data?.error || "Unknown error"}`,
      });
      loadBooking();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to retry email.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  if (loading && !booking) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-xl mx-auto px-4 py-16 text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-critical">
            Booking Unavailable
          </h1>
          <p className="text-sm text-ink-muted">
            {error || "This booking could not be loaded."}
          </p>
          <Link href="/bookings" className="btn-v2 btn-v2--outline btn-v2--sm">
            ← Back to My Bookings
          </Link>
        </main>
      </div>
    );
  }

  const latestPendingPayment = booking.payments.find(
    (p) => p.status === "PENDING" && p.providerReference
  );
  const latestEmail = booking.emailOutbox[0];
  const isFree = parseFloat(booking.totalAmount) === 0;

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4 text-xs text-ink-muted">
          <Link href="/bookings" className="hover:text-ink font-semibold">
            ← My Bookings & Tickets
          </Link>
          <span className="font-mono font-bold text-ink">
            Ref: {booking.bookingReference}
          </span>
        </div>

        {feedback && (
          <div
            role="status"
            className={`p-4 rounded-sm text-xs border ${
              feedback.type === "success"
                ? "bg-positive/10 border-positive/30 text-positive"
                : feedback.type === "info"
                ? "bg-amber-tint border-amber/30 text-ink"
                : "bg-critical/10 border-critical/30 text-critical"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* Booking Header Card */}
        <div className="card-v2 p-6 sm:p-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-line">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`badge-v2 ${
                    booking.status === "CONFIRMED"
                      ? "badge-v2--positive"
                      : booking.status === "PENDING"
                      ? "badge-v2--notice"
                      : "badge-v2--critical"
                  }`}
                >
                  {booking.status}
                </span>
                {booking.status === "CONFIRMED" && booking.ticketsIssued && (
                  <span className="badge-v2 badge-v2--amber">
                    ✓ {booking.tickets.length} Tickets Issued
                  </span>
                )}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-ink">
                {booking.event.title}
              </h1>
              <p className="text-xs text-ink-muted">
                📅 {new Date(booking.event.startsAt).toLocaleString()} •{" "}
                {booking.event.isOnline
                  ? "Virtual Broadcast"
                  : [booking.event.venue, booking.event.city]
                      .filter(Boolean)
                      .join(", ") || "Venue TBA"}
              </p>
            </div>

            <div className="text-left sm:text-right">
              <span className="text-xs text-ink-muted block">Total Amount</span>
              <span className="font-display text-2xl font-extrabold text-ink">
                {isFree
                  ? "Free"
                  : `${booking.currency} ${parseFloat(booking.totalAmount).toFixed(2)}`}
              </span>
            </div>
          </div>

          {/* Itemized Breakdown */}
          <div className="space-y-2 text-xs">
            <h2 className="font-bold text-ink uppercase tracking-wider">
              Order Summary ({booking.expectedTicketCount} Tickets)
            </h2>
            <div className="divide-y divide-line border border-line rounded-sm bg-paper-alt">
              {booking.items.map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-3 flex items-center justify-between"
                >
                  <div>
                    <span className="font-bold text-ink">
                      {item.quantity} × {item.ticketType.name}
                    </span>
                    <span className="text-ink-muted ml-2">
                      ({item.currency} {parseFloat(item.unitPrice).toFixed(2)} each)
                    </span>
                  </div>
                  <span className="font-bold text-ink">
                    {parseFloat(item.subtotal) === 0
                      ? "Free"
                      : `${item.currency} ${parseFloat(item.subtotal).toFixed(2)}`}
                  </span>
                </div>
              ))}
              {booking.platformFeeKobo &&
                BigInt(booking.platformFeeKobo) > 0n &&
                booking.feePayer === "CUSTOMER_PAYS" && (
                  <div className="px-4 py-3 flex items-center justify-between bg-paper">
                    <span className="text-ink-muted">Platform Service Fee</span>
                    <span className="font-bold text-ink">
                      {booking.currency}{" "}
                      {(Number(booking.platformFeeKobo) / 100).toFixed(2)}
                    </span>
                  </div>
                )}
              {booking.feePayer === "ORGANIZER_PAYS" && !isFree && (
                <div className="px-4 py-2 flex items-center justify-between bg-paper text-[11px] text-ink-muted">
                  <span>Platform service fee</span>
                  <span>Included in ticket price</span>
                </div>
              )}
            </div>
          </div>

          {/* PENDING Checkout Actions */}
          {booking.status === "PENDING" && (
            <div className="p-5 rounded-sm bg-amber-tint border border-amber/30 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-ink text-base">
                    Complete Your Payment
                  </h3>
                  <p className="text-xs text-ink-soft">
                    Your tickets are reserved until{" "}
                    <strong>
                      {booking.expiresAt
                        ? new Date(booking.expiresAt).toLocaleTimeString()
                        : "hold expiration"}
                    </strong>
                    .
                  </p>
                </div>
              </div>

              {isFree ? (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={handleConfirmFree}
                    className="btn-v2 btn-v2--primary"
                  >
                    {actionLoading ? "Issuing Tickets..." : "Confirm Free Tickets"}
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={handleCancelBooking}
                    className="btn-v2 btn-v2--ghost text-critical"
                  >
                    Cancel Reservation
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-sm border bg-paper border-ink ring-1 ring-ink text-left">
                    <div className="font-bold text-ink text-sm">Paystack</div>
                    <div className="text-[11px] text-ink-muted">
                      Cards, Bank Transfer, USSD (NGN) — Secured server-side verification
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handlePayNow}
                      className="btn-v2 btn-v2--primary"
                    >
                      {actionLoading
                        ? "Connecting to Paystack..."
                        : `Pay ${booking.currency} ${parseFloat(booking.totalAmount).toFixed(2)} with Paystack`}
                    </button>

                    {latestPendingPayment?.providerReference && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() =>
                          verifyPaymentReference(
                            latestPendingPayment.providerReference!,
                            latestPendingPayment.provider
                          )
                        }
                        className="btn-v2 btn-v2--outline btn-v2--sm"
                      >
                        Check Payment Status
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handleCancelBooking}
                      className="btn-v2 btn-v2--ghost btn-v2--sm text-critical"
                    >
                      Cancel Reservation
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CONFIRMED but Tickets Not Yet Issued (Recovery Pending) */}
          {booking.status === "CONFIRMED" && !booking.ticketsIssued && (
            <div className="p-4 rounded-sm bg-notice-soft border border-notice/30 text-xs text-ink space-y-2">
              <p className="font-bold">
                Payment Received — Finalizing Ticket Issuance
              </p>
              <p>
                Your payment has been confirmed, and ticket generation is pending recovery. Please click below to retry ticket generation or contact support with reference{" "}
                <strong className="font-mono">{booking.bookingReference}</strong>.
              </p>
              {booking.payments[0]?.providerReference && (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() =>
                    verifyPaymentReference(
                      booking.payments[0].providerReference!,
                      booking.payments[0].provider
                    )
                  }
                  className="btn-v2 btn-v2--primary btn-v2--sm"
                >
                  Retry Ticket Issuance
                </button>
              )}
            </div>
          )}

          {/* EXPIRED / CANCELLED / REFUNDED Notices */}
          {(booking.status === "EXPIRED" ||
            booking.status === "CANCELLED" ||
            booking.status === "REFUNDED") && (
            <div className="p-4 rounded-sm bg-critical-soft border border-critical/30 text-xs text-critical space-y-1.5">
              <p className="font-bold">
                Booking {booking.status}
              </p>
              <p>
                {booking.requiresManualReview && booking.issuanceError
                  ? booking.issuanceError
                  : booking.status === "REFUNDED"
                  ? "This booking has been refunded and all associated tickets are no longer valid."
                  : "This reservation is no longer active and its reserved inventory has been released."}
              </p>
            </div>
          )}
        </div>

        {/* Issued Individual QR Tickets Section */}
        {booking.status === "CONFIRMED" &&
          booking.ticketsIssued &&
          booking.tickets.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl font-bold text-ink">
                    Your Individual Tickets ({booking.tickets.length})
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Each ticket has a unique number and cryptographically signed QR code for venue entry.
                  </p>
                </div>

                {latestEmail && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-ink-muted">
                      Email:{" "}
                      <strong
                        className={
                          latestEmail.status === "SENT"
                            ? "text-positive"
                            : "text-notice"
                        }
                      >
                        {latestEmail.status}
                      </strong>
                    </span>
                    {latestEmail.status !== "SENT" && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={handleRetryEmail}
                        className="btn-v2 btn-v2--outline btn-v2--sm py-1 px-2.5 text-xs"
                      >
                        Resend Email
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {booking.tickets.map((ticket, idx) => (
                  <div
                    key={ticket.id}
                    className="card-v2 bg-paper p-5 flex flex-col justify-between space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                          Ticket #{idx + 1} of {booking.tickets.length}
                        </span>
                        <h3 className="font-display font-bold text-ink text-base">
                          {ticket.ticketType.name}
                        </h3>
                        <p className="font-mono text-xs text-accent font-bold">
                          {ticket.ticketNumber}
                        </p>
                      </div>
                      {(() => {
                        const activeRefund = booking.refunds?.find((r) => {
                          if (
                            r.status !== "REQUESTED" &&
                            r.status !== "APPROVED" &&
                            r.status !== "PROCESSING"
                          ) {
                            return false;
                          }
                          const list = Array.isArray(r.ticketIds)
                            ? (r.ticketIds as string[])
                            : [];
                          return list.length === 0 || list.includes(ticket.id);
                        });
                        return (
                          <span
                            className={`badge-v2 ${
                              ticket.status === "REFUNDED"
                                ? "badge-v2--critical"
                                : activeRefund?.status === "PROCESSING" ||
                                  activeRefund?.status === "APPROVED"
                                ? "badge-v2--amber"
                                : activeRefund?.status === "REQUESTED"
                                ? "badge-v2--amber"
                                : ticket.status === "VALID"
                                ? "badge-v2--positive"
                                : "badge-v2--critical"
                            }`}
                          >
                            {ticket.status === "REFUNDED"
                              ? "REFUNDED"
                              : activeRefund?.status === "PROCESSING" ||
                                activeRefund?.status === "APPROVED"
                              ? "REFUND PROCESSING"
                              : activeRefund?.status === "REQUESTED"
                              ? "REFUND REQUESTED"
                              : ticket.status}
                          </span>
                        );
                      })()}
                    </div>

                    {ticket.qrPayload && (
                      <div className="flex justify-center py-2 bg-paper-alt rounded-sm border border-line">
                        <TicketQrCode
                          payload={ticket.qrPayload}
                          ticketNumber={ticket.ticketNumber}
                          size={180}
                        />
                      </div>
                    )}

                    <div className="pt-3 border-t border-line flex items-center justify-between text-xs">
                      <div className="text-ink-muted truncate max-w-[60%]">
                        {ticket.attendeeName || booking.customerName || "Attendee"}
                      </div>
                      <Link
                        href={`/tickets/${ticket.id}`}
                        className="btn-v2 btn-v2--outline btn-v2--sm py-1 px-3 text-xs"
                      >
                        Open Pass →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        {/* Request Refund or Active Refund Status for CONFIRMED Paid Bookings */}
        {booking.status === "CONFIRMED" && !isFree && (() => {
          const activeRefund = booking.refunds?.find(
            (r) =>
              r.status === "REQUESTED" ||
              r.status === "APPROVED" ||
              r.status === "PROCESSING"
          );
          if (activeRefund) {
            const isProcessing =
              activeRefund.status === "PROCESSING" ||
              activeRefund.status === "APPROVED";
            return (
              <div className="card-v2 p-6 bg-paper border border-line space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="badge-v2 badge-v2--amber font-bold">
                    {isProcessing ? "REFUND PROCESSING" : "REFUND REQUESTED"}
                  </span>
                  <span className="text-xs text-ink-muted">
                    {new Date(activeRefund.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-ink">
                    {isProcessing
                      ? "Paystack is processing your refund"
                      : "Refund request under review"}
                  </h3>
                  <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                    {isProcessing
                      ? `Your refund of ${booking.currency} ${(Number(activeRefund.amountKobo) / 100).toFixed(2)} has been approved and dispatched to Paystack${activeRefund.providerRefundReference ? ` (Ref: #${activeRefund.providerRefundReference})` : ""}. Funds will be credited back to your original payment method upon final bank settlement.`
                      : `Your refund request for ${booking.currency} ${(Number(activeRefund.amountKobo) / 100).toFixed(2)} ("${activeRefund.reason}") has been received and is waiting for administrative review.`}
                  </p>
                </div>
                {activeRefund.providerRefundReference && (
                  <div className="pt-2 border-t border-line text-[11px] text-ink-muted font-mono">
                    Gateway Reference: #{activeRefund.providerRefundReference}
                  </div>
                )}
              </div>
            );
          }
          return (
            <div className="card-v2 p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-ink">
                    Need a Refund?
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Unscanned tickets can be submitted for refund review before the event starts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRefundOpen((v) => !v)}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  {refundOpen ? "Close" : "Request Refund"}
                </button>
              </div>
              {refundOpen && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setActionLoading(true);
                    setFeedback(null);
                    try {
                      const res = await fetch("/api/refunds", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          bookingId: booking.id,
                          reason: refundReason,
                        }),
                      });
                      const json = await res.json();
                      if (!res.ok || !json.success) {
                        setFeedback({
                          type: "error",
                          message:
                            json.error?.message || "Failed to submit refund request.",
                        });
                      } else {
                        setFeedback({
                          type: "success",
                          message:
                            "Refund request submitted and queued for review.",
                        });
                        setRefundReason("");
                        setRefundOpen(false);
                        loadBooking();
                      }
                    } catch (err) {
                      setFeedback({
                        type: "error",
                        message:
                          err instanceof Error ? err.message : "Network error",
                      });
                    } finally {
                      setActionLoading(false);
                    }
                  }}
                  className="space-y-3 pt-2 border-t border-line"
                >
                  <textarea
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    required
                    minLength={5}
                    maxLength={500}
                    rows={2}
                    placeholder="Briefly explain why you are requesting a refund..."
                    className="input-v2 w-full"
                  />
                  <button
                    type="submit"
                    disabled={actionLoading}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    {actionLoading ? "Submitting..." : "Submit Refund Request"}
                  </button>
                </form>
              )}
            </div>
          );
        })()}

        {/* Payment Attempts History */}
        {booking.payments.length > 0 && (
          <div className="card-v2 p-6 space-y-3">
            <h2 className="font-display text-base font-bold text-ink">
              Payment Records
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-ink-muted uppercase tracking-wider">
                    <th className="pb-2">Reference</th>
                    <th className="pb-2">Gateway</th>
                    <th className="pb-2">Amount</th>
                    <th className="pb-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {booking.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 font-mono text-ink">
                        {p.providerReference || p.id}
                      </td>
                      <td className="py-2.5 font-semibold text-ink">
                        {p.provider}
                      </td>
                      <td className="py-2.5 font-bold text-ink">
                        {p.currency} {parseFloat(p.amount).toFixed(2)}
                      </td>
                      <td className="py-2.5">
                        <span
                          className={`badge-v2 ${
                            p.status === "COMPLETED"
                              ? "badge-v2--positive"
                              : p.status === "PENDING"
                              ? "badge-v2--notice"
                              : "badge-v2--critical"
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function BookingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
          <Navbar />
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
          </div>
        </div>
      }
    >
      <BookingDetailContent bookingId={resolvedParams.id} />
    </Suspense>
  );
}
