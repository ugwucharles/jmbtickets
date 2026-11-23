"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import { BookingDetailModal } from "@/components/bookings/booking-detail-modal";

interface ReviewBooking {
  id: string;
  bookingReference: string;
  status: string;
  totalAmount: string;
  currency: string;
  customerName: string | null;
  customerEmail: string | null;
  requiresManualReview: boolean;
  issuanceError: string | null;
  createdAt: string;
  event: { id: string; title: string; slug: string };
  _count: { tickets: number };
}

export default function AdminBookingsReviewPage() {
  const [reviewOnly, setReviewOnly] = useState(true);
  const [bookings, setBookings] = useState<ReviewBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/bookings?reviewOnly=${reviewOnly ? "true" : "false"}`,
        { credentials: "include" }
      );
      const json = await res.json();
      if (json.success) {
        setBookings(json.data);
      } else {
        setError(json.error?.message || "Failed to load bookings.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [reviewOnly]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  return (
    <AdminShell
      title="Booking Review Queue"
      description="Inspect bookings flagged for manual review or browse recent platform transactions."
      actions={
        <button
          type="button"
          onClick={() => setReviewOnly((prev) => !prev)}
          className="btn-v2 btn-v2--outline btn-v2--sm"
        >
          {reviewOnly ? "Show All Bookings" : "Show Review Queue Only"}
        </button>
      }
    >
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-32 bg-paper-deep rounded-sm animate-pulse" />
      ) : bookings.length === 0 ? (
        <div className="card-v2 p-10 text-center text-sm text-ink-muted">
          No bookings found for the current filter.
        </div>
      ) : (
        <div className="space-y-3">
          {bookings.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setSelectedBookingId(b.id)}
              className="w-full text-left card-v2 p-4 bg-paper hover:bg-paper-alt hover:border-line-strong transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm cursor-pointer"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-ink">
                    {b.bookingReference}
                  </span>
                  <span className="badge-v2 badge-v2--neutral">{b.status}</span>
                  {b.requiresManualReview && (
                    <span className="badge-v2 badge-v2--critical">
                      Manual Review
                    </span>
                  )}
                </div>
                <p className="text-xs text-ink-muted mt-1">
                  {b.event.title} · {b.customerName || b.customerEmail || "Guest"} ·{" "}
                  {b._count.tickets} tickets issued
                </p>
                {b.issuanceError && (
                  <p className="text-xs text-critical mt-1">
                    Note: {b.issuanceError}
                  </p>
                )}
              </div>
              <div className="text-right shrink-0">
                <p className="font-bold text-ink">
                  {formatNgn(Number(b.totalAmount))}
                </p>
                <p className="text-xs text-ink-muted">
                  {new Date(b.createdAt).toLocaleString()}
                </p>
                <span className="text-[11px] font-semibold text-accent">
                  View details &amp; QR →
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      <BookingDetailModal
        bookingId={selectedBookingId}
        onClose={() => setSelectedBookingId(null)}
      />
    </AdminShell>
  );
}
