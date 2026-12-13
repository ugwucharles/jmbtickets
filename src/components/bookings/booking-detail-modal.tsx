"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TicketQrCode } from "@/components/tickets/ticket-qr-code";
import {
  formatAmount,
  formatCount,
  formatEventDateTime,
  formatEventTime,
  formatMoney,
} from "@/lib/format";

interface BookingDetailTicket {
  id: string;
  ticketNumber: string;
  attendeeName?: string | null;
  attendeeEmail?: string | null;
  pricePaid: string;
  status: "VALID" | "USED" | "CANCELLED" | "REFUNDED";
  checkedInAt?: string | null;
  qrPayload?: string | null;
  ticketType: {
    id: string;
    name: string;
  };
}

interface BookingDetailPayment {
  id: string;
  provider: string;
  providerReference?: string | null;
  amount: string;
  currency: string;
  status: string;
  paymentMethod?: string | null;
  verifiedAt?: string | null;
  createdAt: string;
}

interface BookingDetailPayload {
  id: string;
  bookingReference: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | "REFUNDED";
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  totalAmount: string;
  platformFeeKobo?: string | null;
  feePayer?: "CUSTOMER_PAYS" | "ORGANIZER_PAYS" | null;
  currency: string;
  expectedTicketCount: number;
  requiresManualReview: boolean;
  issuanceError?: string | null;
  notes?: string | null;
  createdAt: string;
  confirmedAt?: string | null;
  event: {
    id: string;
    title: string;
    slug: string;
    startsAt: string;
    endsAt?: string | null;
    venue?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    isOnline: boolean;
    organizer?: {
      organizationName: string;
    };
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
  payments: BookingDetailPayment[];
  tickets: BookingDetailTicket[];
}

interface BookingDetailModalProps {
  bookingId: string | null;
  allowAdminRecovery?: boolean;
  onClose: () => void;
  onUpdated?: (info: { bookingId: string; bookingStatus?: string }) => void;
}

function getBookingBadge(status: string) {
  switch (status) {
    case "CONFIRMED":
      return "badge-v2 badge-v2--positive";
    case "PENDING":
      return "badge-v2 badge-v2--amber";
    case "CANCELLED":
    case "EXPIRED":
    case "REFUNDED":
      return "badge-v2 badge-v2--critical";
    default:
      return "badge-v2 badge-v2--neutral";
  }
}

function getTicketBadge(status: string) {
  switch (status) {
    case "VALID":
      return "badge-v2 badge-v2--positive";
    case "USED":
      return "badge-v2 badge-v2--amber";
    case "CANCELLED":
    case "REFUNDED":
      return "badge-v2 badge-v2--critical";
    default:
      return "badge-v2 badge-v2--neutral";
  }
}

export function BookingDetailModal({
  bookingId,
  allowAdminRecovery = false,
  onClose,
  onUpdated,
}: BookingDetailModalProps) {
  const [booking, setBooking] = useState<BookingDetailPayload | null>(null);
  const [loading, setLoading] = useState(Boolean(bookingId));
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [confirmRecover, setConfirmRecover] = useState(false);
  const [manualPaystackRef, setManualPaystackRef] = useState("");
  const [verifyMsg, setVerifyMsg] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    setBooking(null);
    setError(null);
    setVerifyMsg(null);
    setConfirmRecover(false);
    setManualPaystackRef("");
    setReloadTick(0);
  }, [bookingId]);

  // Lock background page scroll while modal is open
  useEffect(() => {
    if (!bookingId) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [bookingId, onClose]);

  useEffect(() => {
    if (!bookingId) {
      setBooking(null);
      setError(null);
      setVerifyMsg(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/bookings/${encodeURIComponent(bookingId)}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (cancelled) return;
        if (!ok || !json.success || !json.data) {
          throw new Error(
            json?.error?.message || "Unable to load booking details."
          );
        }
        setBooking(json.data as BookingDetailPayload);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load booking."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bookingId, reloadTick]);

  const handleVerifyWithPaystack = async (reference: string) => {
    setVerifying(true);
    setVerifyMsg(null);
    try {
      const res = await fetch("/api/payments/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference, provider: "PAYSTACK" }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || "Paystack verification failed.");
      }
      const outcome = json.data?.outcome;
      if (outcome === "CONFIRMED_AND_ISSUED") {
        setVerifyMsg({
          type: "success",
          text: "Verified PAID on Paystack — booking confirmed and tickets issued.",
        });
      } else if (outcome === "FAILED") {
        setVerifyMsg({
          type: "info",
          text: `Paystack reports ${json.data?.failureReason || "abandoned/unpaid"} — marked FAILED and seats released.`,
        });
      } else {
        setVerifyMsg({
          type: "info",
          text: "Paystack reports this payment is still pending (customer has not completed payment).",
        });
      }
      setReloadTick((t) => t + 1);
      if (bookingId) {
        onUpdated?.({
          bookingId: json.data?.bookingId || bookingId,
          bookingStatus:
            typeof json.data?.bookingStatus === "string"
              ? json.data.bookingStatus
              : undefined,
        });
      }
    } catch (err) {
      setVerifyMsg({
        type: "error",
        text: err instanceof Error ? err.message : "Verification error.",
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleRecoverTickets = async () => {
    if (!booking) return;
    const isManualRefRequired =
      booking.status === "CONFIRMED" &&
      !booking.payments.some((p) => p.status === "COMPLETED") &&
      Number(booking.totalAmount) > 0;
    const cleanManualRef = manualPaystackRef.trim();

    if (isManualRefRequired && cleanManualRef.length < 5) {
      setVerifyMsg({
        type: "error",
        text: "Enter the verified Paystack transaction reference from your Paystack Dashboard (e.g. T308110569325021).",
      });
      return;
    }

    setRecovering(true);
    setVerifyMsg(null);
    try {
      const res = await fetch(
        `/api/admin/bookings/${encodeURIComponent(booking.id)}/recover-tickets`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isManualRefRequired
              ? {
                  manualPaystackReference: cleanManualRef,
                  reactivateCancelled: true,
                  forceResendEmail: true,
                }
              : {}
          ),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json?.error?.message || "Failed to recover and issue tickets."
        );
      }

      const issuedCount = Array.isArray(json.data?.tickets)
        ? json.data.tickets.length
        : booking.expectedTicketCount;
      const emailStatus = json.data?.emailDispatch?.status;
      const emailNote =
        emailStatus === "SENT" && booking.customerEmail
          ? ` Confirmation email sent to ${booking.customerEmail}.`
          : emailStatus === "FAILED"
          ? " Ticket created, but email delivery failed (you can retry email from the mail logs or resend)."
          : "";

      setVerifyMsg({
        type: "success",
        text: `Booking confirmed and ${formatCount(issuedCount)} QR ticket(s) issued.${emailNote}`,
      });
      setConfirmRecover(false);
      setReloadTick((t) => t + 1);
      onUpdated?.({
        bookingId: booking.id,
        bookingStatus: "CONFIRMED",
      });
    } catch (err) {
      setVerifyMsg({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Ticket recovery failed.",
      });
    } finally {
      setRecovering(false);
    }
  };

  if (!bookingId) return null;

  const isFetching = loading || (!error && booking?.id !== bookingId);
  const isFree = booking ? Number(booking.totalAmount) <= 0 : false;
  const hasCompletedPayment =
    booking?.payments.some((p) => p.status === "COMPLETED") ?? false;
  const missingTickets = booking
    ? booking.tickets.length < booking.expectedTicketCount
    : false;
  const hasCancelledTicket =
    booking?.tickets.some((t) => t.status === "CANCELLED") ?? false;
  const needsManualPaystackRef = Boolean(
    booking &&
      booking.status === "CONFIRMED" &&
      !hasCompletedPayment &&
      !isFree &&
      (booking.requiresManualReview || hasCancelledTicket || missingTickets)
  );
  const canAdminRecover =
    Boolean(allowAdminRecovery) &&
    Boolean(booking) &&
    booking!.status !== "REFUNDED" &&
    (missingTickets || booking!.requiresManualReview || hasCancelledTicket) &&
    (booking!.status === "CONFIRMED"
      ? hasCompletedPayment || isFree || needsManualPaystackRef
      : hasCompletedPayment);
  const venueLabel = booking
    ? booking.event.isOnline
      ? "Online Event"
      : [
          booking.event.venue,
          booking.event.address,
          booking.event.city,
          booking.event.country,
        ]
          .filter(Boolean)
          .join(", ") || "Venue TBA"
    : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Booking details"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs touch-none"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Panel */}
      <div className="relative z-10 w-full max-w-2xl max-h-[90vh] flex flex-col card-v2 bg-paper shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line bg-paper-alt flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
              Booking Details
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <h2 className="font-mono text-base sm:text-lg font-extrabold text-ink truncate">
                {booking?.bookingReference || "Loading..."}
              </h2>
              {booking && (
                <span className={getBookingBadge(booking.status)}>
                  {booking.status}
                </span>
              )}
              {booking?.requiresManualReview && (
                <span className="badge-v2 badge-v2--critical">
                  Manual Review
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking details"
            className="w-8 h-8 rounded-lg border border-line bg-paper text-ink-muted hover:text-ink hover:border-line-strong flex items-center justify-center shrink-0 font-bold"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5">
          {isFetching ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-24 bg-paper-deep rounded-sm border border-line" />
              <div className="h-28 bg-paper-deep rounded-sm border border-line" />
              <div className="h-44 bg-paper-deep rounded-sm border border-line" />
            </div>
          ) : error || !booking ? (
            <div className="p-5 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical text-center">
              {error || "Booking details could not be loaded."}
            </div>
          ) : (
            <>
              {/* Buyer & Event Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-2 text-xs">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                    Buyer Information
                  </h3>
                  <div>
                    <span className="text-ink-muted block">Full Name</span>
                    <span className="text-sm font-bold text-ink">
                      {booking.customerName || "Guest Attendee"}
                    </span>
                  </div>
                  <div>
                    <span className="text-ink-muted block">Email</span>
                    {booking.customerEmail ? (
                      <a
                        href={`mailto:${booking.customerEmail}`}
                        className="font-semibold text-accent hover:underline break-all"
                      >
                        {booking.customerEmail}
                      </a>
                    ) : (
                      <span className="text-ink-soft">Not provided</span>
                    )}
                  </div>
                  <div>
                    <span className="text-ink-muted block">Phone Number</span>
                    {booking.customerPhone ? (
                      <a
                        href={`tel:${booking.customerPhone}`}
                        className="font-bold text-ink hover:text-accent hover:underline"
                      >
                        {booking.customerPhone}
                      </a>
                    ) : (
                      <span className="text-ink-soft">Not provided</span>
                    )}
                  </div>
                  <div className="pt-1 border-t border-line/70 text-[11px] text-ink-muted">
                    Booked: {formatEventDateTime(booking.createdAt)} (WAT)
                  </div>
                </div>

                <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-2 text-xs">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                    Event Information
                  </h3>
                  <div>
                    <Link
                      href={`/events/${booking.event.slug}`}
                      target="_blank"
                      className="font-display text-sm font-bold text-ink hover:text-accent hover:underline"
                    >
                      {booking.event.title}
                    </Link>
                    {booking.event.organizer?.organizationName && (
                      <span className="block text-[11px] text-ink-muted mt-0.5">
                        Hosted by {booking.event.organizer.organizationName}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-ink-muted block">Date & Time</span>
                    <span className="font-semibold text-ink">
                      {formatEventDateTime(booking.event.startsAt)}
                      {booking.event.endsAt
                        ? ` – ${formatEventTime(booking.event.endsAt)}`
                        : ""}{" "}
                      (WAT)
                    </span>
                  </div>
                  <div>
                    <span className="text-ink-muted block">Venue</span>
                    <span className="text-ink">{venueLabel}</span>
                  </div>
                </div>
              </div>

              {/* Order & Payment Breakdown */}
              <div className="rounded-sm border border-line bg-paper overflow-hidden text-xs">
                <div className="px-4 py-2.5 bg-paper-alt border-b border-line flex items-center justify-between">
                  <span className="font-bold uppercase tracking-wider text-ink-muted text-[11px]">
                    Order Summary ({formatCount(booking.expectedTicketCount)} ticket
                    {booking.expectedTicketCount === 1 ? "" : "s"})
                  </span>
                  <span className="font-extrabold text-sm text-ink">
                    {isFree
                      ? "Free"
                      : formatMoney(booking.totalAmount, booking.currency)}
                  </span>
                </div>
                <div className="divide-y divide-line">
                  {booking.items.map((item) => (
                    <div
                      key={item.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-bold text-ink">
                          {formatCount(item.quantity)} × {item.ticketType.name}
                        </span>
                        <span className="text-ink-muted ml-1.5">
                          ({formatMoney(item.unitPrice, item.currency)} each)
                        </span>
                      </div>
                      <span className="font-bold text-ink whitespace-nowrap">
                        {Number(item.subtotal) === 0
                          ? "Free"
                          : formatMoney(item.subtotal, item.currency)}
                      </span>
                    </div>
                  ))}
                  {booking.platformFeeKobo &&
                    BigInt(booking.platformFeeKobo) > 0n &&
                    booking.feePayer === "CUSTOMER_PAYS" && (
                      <div className="px-4 py-2.5 flex items-center justify-between text-ink-muted">
                        <span>Platform Service Fee</span>
                        <span className="font-semibold text-ink">
                          {booking.currency}{" "}
                          {formatAmount(Number(booking.platformFeeKobo) / 100)}
                        </span>
                      </div>
                    )}
                </div>

                {booking.payments.length > 0 ? (
                  <div className="px-4 py-2.5 bg-paper-alt/60 border-t border-line flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>
                        Payment:{" "}
                        <strong className="text-ink">
                          {booking.payments[0].provider}
                        </strong>{" "}
                        ({booking.payments[0].status})
                      </span>
                      {booking.payments[0].providerReference && (
                        <span className="font-mono">
                          Ref: {booking.payments[0].providerReference}
                        </span>
                      )}
                    </div>
                    {booking.payments[0].status === "PENDING" &&
                      booking.payments[0].providerReference && (
                        <button
                          type="button"
                          disabled={verifying}
                          onClick={() =>
                            void handleVerifyWithPaystack(
                              booking.payments[0].providerReference!
                            )
                          }
                          className="btn-v2 btn-v2--primary py-1 px-2.5 text-[11px] disabled:opacity-50"
                        >
                          {verifying ? "Checking Paystack..." : "Verify Paystack"}
                        </button>
                      )}
                  </div>
                ) : (
                  booking.status === "PENDING" && (
                    <div className="px-4 py-2.5 bg-notice-soft border-t border-notice/25 text-[11px] text-notice font-medium">
                      No Paystack payment was initiated yet — customer reserved tickets
                      but never clicked Pay with Paystack.
                    </div>
                  )
                )}
              </div>

              {verifyMsg && (
                <div
                  className={`p-3 rounded-sm border text-xs font-medium ${
                    verifyMsg.type === "success"
                      ? "bg-positive-soft border-positive/30 text-positive"
                      : verifyMsg.type === "error"
                      ? "bg-critical-soft border-critical/30 text-critical"
                      : "bg-notice-soft border-notice/30 text-notice"
                  }`}
                >
                  {verifyMsg.text}
                </div>
              )}

              {booking.issuanceError && (
                <div
                  data-no-toast="true"
                  className="p-3 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical"
                >
                  Issuance note: {booking.issuanceError}
                </div>
              )}

              {canAdminRecover && (
                <div className="p-4 rounded-sm bg-notice-soft border border-notice/30 space-y-3 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="font-bold text-ink">
                        Manual Ticket Issuance Available
                      </p>
                      <p className="text-ink-soft">
                        {booking.status === "CONFIRMED"
                          ? `This confirmed booking still needs ${formatCount(
                              Math.max(
                                1,
                                booking.expectedTicketCount -
                                  booking.tickets.length
                              )
                            )} QR ticket(s) issued and emailed.`
                          : `Payment is COMPLETED, while booking status is ${booking.status}. Approving will confirm the booking, reclaim seat capacity (if available), post ledger entries, issue QR ticket(s), and email ${
                              booking.customerEmail || "the buyer"
                            }.`}
                      </p>
                    </div>

                    {!confirmRecover && (
                      <button
                        type="button"
                        disabled={recovering}
                        onClick={() => setConfirmRecover(true)}
                        className="btn-v2 btn-v2--primary btn-v2--sm shrink-0 disabled:opacity-50"
                      >
                        Approve &amp; Issue Tickets
                      </button>
                    )}
                  </div>

                  {confirmRecover && (
                    <div className="pt-2 border-t border-notice/25 space-y-2.5">
                      {needsManualPaystackRef && (
                        <div>
                          <label
                            htmlFor="manual-paystack-ref"
                            className="block text-[11px] font-semibold text-ink mb-1"
                          >
                            Verified Paystack Reference (from Paystack Dashboard)
                          </label>
                          <input
                            id="manual-paystack-ref"
                            type="text"
                            value={manualPaystackRef}
                            onChange={(e) => setManualPaystackRef(e.target.value)}
                            placeholder="e.g. T308110569325021"
                            className="input-v2 w-full bg-paper text-xs font-mono"
                          />
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-ink">
                          Confirm activating/issuing {formatCount(booking.expectedTicketCount)}{" "}
                          ticket{booking.expectedTicketCount === 1 ? "" : "s"} &amp; emailing{" "}
                          {booking.customerEmail || booking.customerName || "buyer"}?
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={recovering}
                            onClick={() => setConfirmRecover(false)}
                            className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-50"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={recovering}
                            onClick={() => void handleRecoverTickets()}
                            className="btn-v2 btn-v2--primary btn-v2--sm disabled:opacity-50"
                          >
                            {recovering
                              ? "Issuing Tickets..."
                              : "Confirm & Issue Now"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Issued Tickets & QR Codes */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                  Tickets &amp; QR Passes ({formatCount(booking.tickets.length)})
                </h3>

                {booking.tickets.length === 0 ? (
                  <div className="p-4 rounded-sm bg-paper-alt border border-line text-xs text-ink-muted text-center">
                    No individual tickets have been issued for this booking yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {booking.tickets.map((ticket, index) => (
                      <div
                        key={ticket.id}
                        className="p-4 rounded-sm border border-line bg-paper-alt flex flex-col sm:flex-row items-center sm:items-start gap-4"
                      >
                        {/* QR Code */}
                        <div className="shrink-0 flex flex-col items-center">
                          {ticket.qrPayload ? (
                            <TicketQrCode
                              payload={ticket.qrPayload}
                              ticketNumber={ticket.ticketNumber}
                              size={148}
                            />
                          ) : (
                            <div className="w-[148px] h-[148px] rounded-sm border border-dashed border-line-strong bg-paper flex flex-col items-center justify-center text-center p-3">
                              <span className="text-xs font-bold text-critical uppercase">
                                {ticket.status}
                              </span>
                              <span className="text-[11px] text-ink-muted mt-1">
                                QR code unavailable
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Ticket Metadata */}
                        <div className="flex-1 min-w-0 w-full space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-bold text-ink text-sm">
                              #{index + 1} · {ticket.ticketNumber}
                            </span>
                            <span className={getTicketBadge(ticket.status)}>
                              {ticket.status}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-ink-soft">
                            <div>
                              <span className="text-ink-muted">Tier: </span>
                              <strong className="text-ink">
                                {ticket.ticketType.name}
                              </strong>
                            </div>
                            <div>
                              <span className="text-ink-muted">Price: </span>
                              <strong className="text-ink">
                                {Number(ticket.pricePaid) === 0
                                  ? "Free"
                                  : formatMoney(
                                      ticket.pricePaid,
                                      booking.currency
                                    )}
                              </strong>
                            </div>
                            <div>
                              <span className="text-ink-muted">Holder: </span>
                              <strong className="text-ink">
                                {ticket.attendeeName ||
                                  booking.customerName ||
                                  "Guest"}
                              </strong>
                            </div>
                            {ticket.checkedInAt && (
                              <div>
                                <span className="text-ink-muted">
                                  Checked in:{" "}
                                </span>
                                <strong className="text-positive">
                                  {formatEventDateTime(ticket.checkedInAt)}
                                </strong>
                              </div>
                            )}
                          </div>

                          {booking.status === "CONFIRMED" &&
                            !booking.requiresManualReview &&
                            ticket.status !== "CANCELLED" &&
                            ticket.status !== "REFUNDED" && (
                              <div className="pt-2 flex flex-wrap gap-2">
                                <a
                                  href={`/api/tickets/${encodeURIComponent(ticket.id)}/pdf`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn-v2 btn-v2--outline btn-v2--sm py-1 px-2.5 text-xs"
                                >
                                  Download PDF Ticket
                                </a>
                              </div>
                            )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-line bg-paper-alt flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="btn-v2 btn-v2--primary btn-v2--sm"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
