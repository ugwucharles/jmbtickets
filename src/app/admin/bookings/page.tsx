"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import { BookingDetailModal } from "@/components/bookings/booking-detail-modal";
import { formatCount } from "@/lib/format";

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

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const BOOKING_TABS = [
  { key: "ALL", label: "All Bookings", href: "/admin/bookings" },
  { key: "CONFIRMED", label: "Completed Bookings", href: "/admin/bookings?status=CONFIRMED" },
  { key: "PENDING", label: "Pending Bookings", href: "/admin/bookings?status=PENDING" },
  { key: "REJECTED", label: "Rejected Bookings", href: "/admin/bookings?status=REJECTED" },
  { key: "REVIEW", label: "Manual Review Queue", href: "/admin/bookings?reviewOnly=true" },
] as const;

type BookingTabKey = (typeof BOOKING_TABS)[number]["key"];

function resolveActiveTab(searchParams: URLSearchParams): BookingTabKey {
  if (searchParams.get("reviewOnly") === "true") return "REVIEW";
  const status = (searchParams.get("status") || "").trim().toUpperCase();
  if (status === "CONFIRMED" || status === "COMPLETED") return "CONFIRMED";
  if (status === "PENDING") return "PENDING";
  if (status === "REJECTED" || status === "CANCELLED" || status === "REFUNDED" || status === "EXPIRED") {
    return "REJECTED";
  }
  return "ALL";
}

function getStatusBadgeClass(status: string): string {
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

function AdminBookingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = resolveActiveTab(searchParams);

  const [bookings, setBookings] = useState<ReviewBooking[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [activeTab, appliedSearch]);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "25");
      if (activeTab === "REVIEW") {
        params.set("reviewOnly", "true");
      } else {
        params.set("reviewOnly", "false");
        if (activeTab !== "ALL") {
          params.set("status", activeTab);
        }
      }
      if (appliedSearch.trim()) {
        params.set("search", appliedSearch.trim());
      }

      const res = await fetch(`/api/admin/bookings?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setBookings(json.data || []);
        if (json.meta) {
          setPagination({
            page: json.meta.page ?? page,
            pageSize: json.meta.pageSize ?? 25,
            total: json.meta.total ?? (json.data?.length || 0),
            totalPages: json.meta.totalPages ?? 1,
          });
        }
      } else {
        setError(json.error?.message || "Failed to load bookings.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [activeTab, appliedSearch, page]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const currentTabMeta =
    BOOKING_TABS.find((tab) => tab.key === activeTab) || BOOKING_TABS[0];
  const rangeStart =
    pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const rangeEnd = Math.min(pagination.total, pagination.page * pagination.pageSize);

  return (
    <AdminShell
      title={currentTabMeta.label}
      description="Browse platform bookings by status, inspect manual-review flags, or tap any booking to view attendee details and QR codes."
    >
      {/* Status Tabs & Search */}
      <div className="card-v2 p-4 bg-paper space-y-3">
        <div className="flex flex-wrap gap-2">
          {BOOKING_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => router.push(tab.href)}
              className={`px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors ${
                activeTab === tab.key
                  ? "bg-ink text-paper"
                  : "bg-paper-alt text-ink-soft border border-line hover:text-ink hover:bg-paper-deep"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedSearch(searchInput);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="search"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              if (e.target.value === "") setAppliedSearch("");
            }}
            placeholder="Search by booking reference, customer name/email, or event..."
            className="input-v2 flex-1"
          />
          <button type="submit" className="btn-v2 btn-v2--outline btn-v2--sm shrink-0">
            Search
          </button>
        </form>
      </div>

      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 bg-paper-deep rounded-sm border border-line" />
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <div className="card-v2 p-10 bg-paper text-center text-sm text-ink-muted">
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
                  <span className={getStatusBadgeClass(b.status)}>{b.status}</span>
                  {b.requiresManualReview && (
                    <span className="badge-v2 badge-v2--critical">
                      Manual Review
                    </span>
                  )}
                </div>
                <p className="text-xs text-ink-muted mt-1">
                  {b.event.title} · {b.customerName || b.customerEmail || "Guest"} ·{" "}
                  {formatCount(b._count.tickets)} tickets issued
                </p>
                {b.issuanceError && (
                  <p className="text-xs text-critical mt-1">
                    Note: {b.issuanceError}
                  </p>
                )}
              </div>
              <div className="text-left sm:text-right shrink-0">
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

          {pagination.total > 0 && (
            <div className="card-v2 px-4 py-3 bg-paper flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
              <span>
                Showing {formatCount(rangeStart)}–{formatCount(rangeEnd)} of{" "}
                {formatCount(pagination.total)} bookings
              </span>
              {pagination.totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Previous
                  </button>
                  <span className="font-semibold text-ink">
                    Page {pagination.page} of {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= pagination.totalPages}
                    onClick={() =>
                      setPage((p) => Math.min(pagination.totalPages, p + 1))
                    }
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <BookingDetailModal
        bookingId={selectedBookingId}
        onClose={() => setSelectedBookingId(null)}
      />
    </AdminShell>
  );
}

export default function AdminBookingsReviewPage() {
  return (
    <Suspense
      fallback={
        <AdminShell title="All Bookings" description="Loading platform bookings...">
          <div className="h-32 bg-paper-deep rounded-sm animate-pulse" />
        </AdminShell>
      }
    >
      <AdminBookingsContent />
    </Suspense>
  );
}
