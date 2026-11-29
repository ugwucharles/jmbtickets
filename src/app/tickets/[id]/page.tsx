"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";
import { TicketQrCode } from "@/components/tickets/ticket-qr-code";
import { formatEventDateTime, formatMoney } from "@/lib/format";

interface TicketPass {
  id: string;
  ticketNumber: string;
  keyId: string;
  attendeeName?: string | null;
  attendeeEmail?: string | null;
  pricePaid: string;
  status: "VALID" | "USED" | "CANCELLED" | "REFUNDED";
  activeRefundStatus?: "REQUESTED" | "APPROVED" | "PROCESSING" | null;
  checkedInAt?: string | null;
  qrPayload?: string | null;
  ticketType: {
    id: string;
    name: string;
    description?: string | null;
    currency: string;
  };
  booking: {
    id: string;
    bookingReference: string;
    status: string;
    currency: string;
  };
  event: {
    id: string;
    title: string;
    slug: string;
    startsAt: string;
    endsAt: string;
    venue?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    isOnline: boolean;
    ticketInstructions?: string | null;
  };
}

export default function IndividualTicketPassPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  const ticketId = resolvedParams.id;

  const [ticket, setTicket] = useState<TicketPass | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/tickets/${encodeURIComponent(ticketId)}`)
      .then((res) => {
        if (res.status === 401) {
          window.location.href = `/login?redirect=/tickets/${encodeURIComponent(ticketId)}`;
          return null;
        }
        return res.json();
      })
      .then((json) => {
        if (!json) return;
        if (json.success && json.data) {
          setTicket(json.data);
        } else {
          setError(json.error?.message || "Unable to load ticket.");
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => setLoading(false));
  }, [ticketId]);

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

  if (error || !ticket) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-md mx-auto px-4 py-16 text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-critical">
            Ticket Unavailable
          </h1>
          <p className="text-sm text-ink-muted">
            {error || "Ticket could not be found."}
          </p>
          <Link href="/bookings" className="btn-v2 btn-v2--outline btn-v2--sm">
            ← Back to My Bookings
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 max-w-md mx-auto space-y-6">
        <div className="flex items-center justify-between text-xs text-ink-muted">
          <Link
            href={`/bookings/${ticket.booking.id}`}
            className="hover:text-ink font-semibold"
          >
            ← Back to Booking
          </Link>
          <span className="font-mono font-bold text-ink">
            {ticket.booking.bookingReference}
          </span>
        </div>

        {/* Mobile-Ready Ticket Pass Card */}
        <div className="card-v2 overflow-hidden bg-paper shadow-md border-line-strong">
          <div className="bg-plate text-white p-6 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="badge-v2 badge-v2--amber">
                {ticket.ticketType.name}
              </span>
              <span
                className={`badge-v2 ${
                  ticket.status === "REFUNDED"
                    ? "badge-v2--critical"
                    : ticket.activeRefundStatus === "PROCESSING" ||
                      ticket.activeRefundStatus === "APPROVED"
                    ? "badge-v2--amber"
                    : ticket.activeRefundStatus === "REQUESTED"
                    ? "badge-v2--amber"
                    : ticket.status === "VALID"
                    ? "badge-v2--positive"
                    : "badge-v2--critical"
                }`}
              >
                {ticket.status === "REFUNDED"
                  ? "REFUNDED"
                  : ticket.activeRefundStatus === "PROCESSING" ||
                    ticket.activeRefundStatus === "APPROVED"
                  ? "REFUND PROCESSING"
                  : ticket.activeRefundStatus === "REQUESTED"
                  ? "REFUND REQUESTED"
                  : ticket.status}
              </span>
            </div>
            <h1 className="font-display text-xl font-extrabold text-white leading-tight">
              {ticket.event.title}
            </h1>
            {ticket.activeRefundStatus && ticket.status !== "REFUNDED" && (
              <div className="p-2.5 rounded bg-amber/20 border border-amber/40 text-xs text-amber font-medium">
                {ticket.activeRefundStatus === "REQUESTED"
                  ? "Refund requested — under administrative review."
                  : "Refund approved — currently being processed with Paystack."}
              </div>
            )}
            <p className="text-xs text-plate-soft">
              📅 {formatEventDateTime(ticket.event.startsAt)}
            </p>
            <p className="text-xs text-plate-soft">
              📍{" "}
              {ticket.event.isOnline
                ? "Online Broadcast"
                : [ticket.event.venue, ticket.event.city, ticket.event.country]
                    .filter(Boolean)
                    .join(", ") || "Venue TBA"}
            </p>
          </div>

          <div className="p-6 space-y-5 text-center bg-paper">
            {ticket.qrPayload && ticket.status === "VALID" ? (
              <div className="flex flex-col items-center space-y-2">
                <TicketQrCode
                  payload={ticket.qrPayload}
                  ticketNumber={ticket.ticketNumber}
                  size={230}
                />
                <span className="text-[11px] text-ink-muted">
                  Present this QR code at the event entrance
                </span>
              </div>
            ) : (
              <div className="p-6 rounded-sm bg-critical-soft border border-critical/30 text-xs text-critical font-semibold">
                QR Pass Disabled — Ticket status is {ticket.status}
              </div>
            )}

            <div className="pt-4 border-t border-dashed border-line-strong space-y-2.5 text-xs text-left">
              <div className="flex justify-between">
                <span className="text-ink-muted">Ticket Number</span>
                <span className="font-mono font-bold text-ink">
                  {ticket.ticketNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Attendee</span>
                <span className="font-bold text-ink">
                  {ticket.attendeeName || "Ticket Holder"}
                </span>
              </div>
              {ticket.attendeeEmail && (
                <div className="flex justify-between">
                  <span className="text-ink-muted">Email</span>
                  <span className="text-ink">{ticket.attendeeEmail}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-ink-muted">Price Paid</span>
                <span className="font-bold text-ink">
                  {parseFloat(ticket.pricePaid) === 0
                    ? "Free"
                    : formatMoney(ticket.pricePaid, ticket.booking.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Signing Key ID</span>
                <span className="font-mono text-ink-muted">{ticket.keyId}</span>
              </div>
            </div>

            {ticket.status === "VALID" && (
              <div className="pt-3 border-t border-line flex justify-center">
                <a
                  href={`/api/tickets/${encodeURIComponent(ticket.id)}/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-v2 btn-v2--primary btn-v2--sm w-full justify-center"
                >
                  Download Printable E-Ticket PDF
                </a>
              </div>
            )}

            <div className="p-3.5 rounded-sm bg-paper-warm border border-line text-left space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-ink-muted">
                Important Information
              </p>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-ink-soft">
                {(
                  ticket.event.ticketInstructions?.trim() ||
                  "Present your ticket (digital or printed) at the entrance.\nEach ticket is valid for one entry only, unless otherwise stated.\nEnsure your QR code or Ticket ID is visible and undamaged.\nArrive 30–60 minutes before the event starts."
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
        </div>
      </main>
    </div>
  );
}
