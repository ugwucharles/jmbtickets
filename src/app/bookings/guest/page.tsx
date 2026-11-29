"use client";

import { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Navbar } from "@/components/navigation/navbar";
import { TicketQrCode } from "@/components/tickets/ticket-qr-code";
import { PurchaseSuccessAnimation } from "@/components/ui/purchase-success-animation";
import { formatEventDateTime, formatMoney } from "@/lib/format";

interface GuestBookingTicket {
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

interface GuestBookingDetail {
  id: string;
  bookingReference: string;
  guestAccessToken?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  totalAmount: string;
  currency: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | "REFUNDED";
  expectedTicketCount: number;
  ticketsIssued: boolean;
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
    ticketInstructions?: string | null;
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
  tickets: GuestBookingTicket[];
}

function GuestBookingContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";

  const [booking, setBooking] = useState<GuestBookingDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);
  const [showCelebration, setShowCelebration] = useState(false);

  const loadBooking = useCallback(() => {
    if (!token) {
      setError("Missing guest access token. Please use the link sent to your email or look up your booking.");
      setLoading(false);
      return;
    }

    setLoading(true);
    fetch(`/api/bookings/guest?token=${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data) {
          setBooking(json.data);
          setError(null);
        } else {
          setError(json.error?.message || "Unable to find booking with this access token.");
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Network error loading booking.");
      })
      .finally(() => setLoading(false));
  }, [token]);

  const verifyPaymentReference = useCallback(
    async (reference: string) => {
      if (!token) return;
      setActionLoading(true);
      setFeedback({
        type: "info",
        message: "Verifying your Paystack payment...",
      });

      try {
        const res = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reference,
            provider: "PAYSTACK",
            guestAccessToken: token,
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
            message: "Payment verified! Your tickets have been issued below and emailed to you.",
          });
          setShowCelebration(true);
        } else if (outcome === "PENDING") {
          setFeedback({
            type: "info",
            message: "Payment is still processing. Please refresh shortly.",
          });
        } else {
          setFeedback({
            type: "error",
            message: json.data?.failureReason || "Payment could not be completed.",
          });
        }
        loadBooking();
      } catch (err) {
        setFeedback({
          type: "error",
          message: err instanceof Error ? err.message : "Verification error.",
        });
      } finally {
        setActionLoading(false);
      }
    },
    [token, loadBooking]
  );

  useEffect(() => {
    loadBooking();
  }, [loadBooking]);

  useEffect(() => {
    const verifyFlag = searchParams.get("verify");
    const ref = searchParams.get("reference") || searchParams.get("trxref");
    if (verifyFlag === "1" && ref && token) {
      void verifyPaymentReference(ref);
    }
  }, [searchParams, token, verifyPaymentReference]);

  useEffect(() => {
    if (booking && booking.status === "CONFIRMED" && booking.ticketsIssued) {
      if (
        searchParams.get("justConfirmed") === "1" ||
        searchParams.get("justBooked") === "1"
      ) {
        setShowCelebration(true);
      }
    }
  }, [booking, searchParams]);

  const handlePayWithPaystack = async () => {
    if (!booking || !token) return;
    setActionLoading(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/payments/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
          guestAccessToken: token,
          provider: "PAYSTACK",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to initialize Paystack checkout.");
      }

      if (json.data?.checkoutUrl) {
        window.location.href = json.data.checkoutUrl;
      } else {
        throw new Error("Paystack did not return a checkout URL.");
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Payment initialization failed.",
      });
      setActionLoading(false);
    }
  };

  const handleConfirmFree = async () => {
    if (!booking || !token) return;
    setActionLoading(true);
    setFeedback(null);

    try {
      const res = await fetch(
        `/api/bookings/${encodeURIComponent(booking.id)}/confirm-free?token=${encodeURIComponent(token)}`,
        { method: "POST" }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to confirm free tickets.");
      }
      setFeedback({
        type: "success",
        message: "Free tickets confirmed and issued!",
      });
      setShowCelebration(true);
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
    if (!booking || !token) return;
    if (!confirm("Cancel this pending reservation and release your tickets?")) return;

    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/bookings/${encodeURIComponent(booking.id)}?token=${encodeURIComponent(token)}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to cancel booking.");
      }
      setFeedback({
        type: "info",
        message: "Reservation cancelled and tickets released.",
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

  if (loading) {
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
          <h1 className="font-display text-2xl font-bold text-ink">
            Booking Not Found
          </h1>
          <p className="text-sm text-ink-muted">{error || "Invalid booking token."}</p>
          <div className="flex items-center justify-center gap-3 pt-4">
            <Link href="/bookings/lookup" className="btn-v2 btn-v2--primary">
              Find My Tickets
            </Link>
            <Link href="/events" className="btn-v2 btn-v2--outline">
              Browse Events
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const isFree = Number(booking.totalAmount) <= 0;

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-ink-muted uppercase tracking-wider">
              Booking Reference: {booking.bookingReference}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink mt-1">
              {booking.event.title}
            </h1>
          </div>

          <span
            className={`badge-v2 ${
              booking.status === "CONFIRMED"
                ? "badge-v2--positive"
                : booking.status === "PENDING"
                ? "badge-v2--amber"
                : "badge-v2--critical"
            }`}
          >
            {booking.status}
          </span>
        </div>

        {feedback && (
          <div
            className={`p-4 rounded-sm border text-sm ${
              feedback.type === "success"
                ? "bg-positive/10 border-positive/30 text-positive"
                : feedback.type === "error"
                ? "bg-critical/10 border-critical/30 text-critical"
                : "bg-amber/10 border-amber/30 text-ink"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* Order Summary Card */}
        <div className="card-v2 p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <p className="text-ink-muted">Attendee / Buyer</p>
              <p className="font-bold text-ink text-sm">{booking.customerName}</p>
              <p className="text-ink-soft">{booking.customerEmail}</p>
              {booking.customerPhone && (
                <p className="text-ink-soft">{booking.customerPhone}</p>
              )}
            </div>
            <div>
              <p className="text-ink-muted">Event Date & Venue</p>
              <p className="font-bold text-ink text-sm">
                {formatEventDateTime(booking.event.startsAt)}
              </p>
              <p className="text-ink-soft">
                {booking.event.isOnline
                  ? "Online Event"
                  : [booking.event.venue, booking.event.city, booking.event.country]
                      .filter(Boolean)
                      .join(", ")}
              </p>
            </div>
          </div>

          <div className="border-t border-line pt-4 space-y-2 text-xs">
            {booking.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between">
                <span>
                  {item.quantity} × {item.ticketType.name}
                </span>
                <span className="font-bold text-ink">
                  {Number(item.subtotal) === 0
                    ? "Free"
                    : formatMoney(item.subtotal, item.currency)}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between text-sm font-extrabold text-ink pt-2 border-t border-line">
              <span>Total</span>
              <span>
                {isFree
                  ? "Free"
                  : formatMoney(booking.totalAmount, booking.currency)}
              </span>
            </div>
          </div>

          {booking.status === "PENDING" && (
            <div className="pt-4 border-t border-line flex flex-wrap items-center gap-3">
              {isFree ? (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => void handleConfirmFree()}
                  className="btn-v2 btn-v2--primary"
                >
                  {actionLoading ? "Confirming..." : "Confirm Free Tickets"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => void handlePayWithPaystack()}
                  className="btn-v2 btn-v2--primary"
                >
                  {actionLoading ? "Redirecting to Paystack..." : "Pay Now with Paystack"}
                </button>
              )}

              <button
                type="button"
                disabled={actionLoading}
                onClick={() => void handleCancelBooking()}
                className="btn-v2 btn-v2--outline text-critical border-critical/40"
              >
                Cancel Reservation
              </button>
            </div>
          )}
        </div>

        {/* Issued Tickets */}
        {booking.status === "CONFIRMED" && booking.tickets.length > 0 && (
          <div id="tickets-section" className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-ink">
                Your Digital Tickets ({booking.tickets.length})
              </h2>
              <button
                type="button"
                onClick={() => window.print()}
                className="btn-v2 btn-v2--outline btn-v2--sm"
              >
                Print / Save Tickets
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {booking.tickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="card-v2 p-5 bg-paper space-y-4 flex flex-col justify-between"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-mono text-ink-muted">
                        {ticket.ticketNumber}
                      </span>
                      <h3 className="font-display text-base font-bold text-ink">
                        {ticket.ticketType.name}
                      </h3>
                      <p className="text-xs text-ink-muted">
                        {ticket.attendeeName || booking.customerName}
                      </p>
                    </div>
                    <span
                      className={`badge-v2 ${
                        ticket.status === "VALID"
                          ? "badge-v2--positive"
                          : ticket.status === "USED"
                          ? "badge-v2--neutral"
                          : "badge-v2--critical"
                      }`}
                    >
                      {ticket.status}
                    </span>
                  </div>

                  {ticket.qrPayload && ticket.status === "VALID" && (
                    <div className="flex justify-center p-3 bg-white rounded-sm border border-line">
                      <TicketQrCode
                        payload={ticket.qrPayload}
                        ticketNumber={ticket.ticketNumber}
                        size={180}
                      />
                    </div>
                  )}

                  {ticket.status === "VALID" && (
                    <div className="pt-3 border-t border-line flex justify-end">
                      <a
                        href={`/api/tickets/${encodeURIComponent(ticket.id)}/pdf?token=${encodeURIComponent(token)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-v2 btn-v2--primary btn-v2--sm py-1.5 px-3 text-xs"
                      >
                        Download E-Ticket PDF
                      </a>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="card-v2 bg-paper-warm p-5 space-y-2 border border-line">
              <p className="text-[11px] font-bold uppercase tracking-widest text-ink-muted">
                Important Information — Event Ticket Instructions
              </p>
              <ul className="list-disc pl-5 space-y-1 text-xs text-ink-soft">
                {(
                  booking.event.ticketInstructions?.trim() ||
                  "Present your ticket (digital or printed) at the entrance.\nEach ticket is valid for one entry only, unless otherwise stated.\nEnsure your QR code or Ticket ID is visible and undamaged.\nArrive 30–60 minutes before the event starts.\nTickets are non-transferable and non-refundable, except where permitted by the organiser."
                )
                  .split(/\r?\n/)
                  .map((line) => line.replace(/^[•*\-\s]+/, "").trim())
                  .filter(Boolean)
                  .map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
              </ul>
            </div>
          </div>
        )}
      </main>

      {booking && (
        <PurchaseSuccessAnimation
          show={showCelebration}
          onClose={() => setShowCelebration(false)}
          eventTitle={booking.event.title}
          bookingReference={booking.bookingReference}
          ticketCount={booking.tickets.length || booking.expectedTicketCount}
          isFree={isFree}
          customerEmail={booking.customerEmail || undefined}
          targetScrollId="tickets-section"
        />
      )}
    </div>
  );
}

export default function GuestBookingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-paper flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <GuestBookingContent />
    </Suspense>
  );
}
