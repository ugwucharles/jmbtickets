"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { formatCount, formatEventDateTime, formatMoney } from "@/lib/format";

interface BookingSummary {
  id: string;
  bookingReference: string;
  totalAmount: string;
  currency: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | "REFUNDED";
  expectedTicketCount: number;
  ticketsIssued: boolean;
  requiresManualReview: boolean;
  expiresAt?: string | null;
  createdAt: string;
  event: {
    id: string;
    title: string;
    slug: string;
    startsAt: string;
    venue?: string | null;
    city?: string | null;
    isOnline: boolean;
  };
  _count: {
    tickets: number;
  };
}

export default function CustomerBookingsPage() {
  const [bookings, setBookings] = useState<BookingSummary[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/bookings")
      .then((res) => {
        if (res.status === 401) {
          window.location.href = "/login?redirect=/bookings";
          return null;
        }
        return res.json();
      })
      .then((json) => {
        if (!json) return;
        if (json.success) {
          setBookings(json.data || []);
        } else {
          setError(json.error?.message || "Failed to load bookings.");
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => setLoading(false));
  }, []);

  const getBadge = (status: string) => {
    switch (status) {
      case "CONFIRMED":
        return "badge-v2 badge-v2--positive";
      case "PENDING":
        return "badge-v2 badge-v2--notice";
      case "REFUNDED":
        return "badge-v2 badge-v2--neutral";
      default:
        return "badge-v2 badge-v2--critical";
    }
  };

  const pagedBookings = paginateRows(bookings, page, DEFAULT_TABLE_PAGE_SIZE);

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-line">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
              My Bookings & Tickets
            </h1>
            <p className="text-sm text-ink-muted mt-1">
              View payment confirmations, complete pending reservations, and open your QR ticket passes.
            </p>
          </div>
          <Link href="/events" className="btn-v2 btn-v2--outline btn-v2--sm">
            Explore Events
          </Link>
        </div>

        {error && (
          <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 bg-paper-deep rounded-sm border border-line"
              />
            ))}
          </div>
        ) : bookings.length > 0 ? (
          <div className="space-y-4">
            {pagedBookings.items.map((b) => (
              <Link
                key={b.id}
                href={`/bookings/${b.id}`}
                className="card-v2 card-v2--interactive p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 block"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-accent">
                      {b.bookingReference}
                    </span>
                    <span className={getBadge(b.status)}>{b.status}</span>
                    {b.status === "CONFIRMED" && b.ticketsIssued && (
                      <span className="badge-v2 badge-v2--amber">
                        {b._count.tickets} QR Tickets Ready
                      </span>
                    )}
                    {b.requiresManualReview && (
                      <span className="badge-v2 badge-v2--critical">
                        Needs Review
                      </span>
                    )}
                  </div>
                  <h2 className="font-display text-lg font-bold text-ink">
                    {b.event.title}
                  </h2>
                  <div className="text-xs text-ink-muted flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      📅 {formatEventDateTime(b.event.startsAt)}
                    </span>
                    <span>
                      📍{" "}
                      {b.event.isOnline
                        ? "Virtual Broadcast"
                        : [b.event.venue, b.event.city]
                            .filter(Boolean)
                            .join(", ") || "Venue TBA"}
                    </span>
                    <span>
                      🎟️ {formatCount(b.expectedTicketCount)} ticket(s)
                    </span>
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2">
                  <span className="font-extrabold text-ink text-base">
                    {parseFloat(b.totalAmount) === 0
                      ? "Free"
                      : formatMoney(b.totalAmount, b.currency)}
                  </span>
                  <span className="btn-v2 btn-v2--outline btn-v2--sm">
                    {b.status === "PENDING" ? "Complete Payment →" : "View Tickets →"}
                  </span>
                </div>
              </Link>
            ))}
            <TablePagination
              page={pagedBookings.page}
              totalPages={pagedBookings.totalPages}
              total={pagedBookings.total}
              pageSize={pagedBookings.pageSize}
              onPageChange={setPage}
              itemLabel="bookings"
              variant="card"
            />
          </div>
        ) : (
          <div className="text-center py-16 px-4 card-v2 bg-paper-alt border-dashed space-y-3">
            <div className="text-4xl">🎟️</div>
            <h2 className="font-display text-lg font-bold text-ink">
              No Bookings Yet
            </h2>
            <p className="text-xs text-ink-muted max-w-sm mx-auto">
              You have not reserved or purchased any event tickets yet.
            </p>
            <Link href="/events" className="btn-v2 btn-v2--primary btn-v2--sm">
              Browse Upcoming Events
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
