"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import { BookingDetailModal } from "@/components/bookings/booking-detail-modal";
import { formatCount, formatEventDateTime, formatMoney } from "@/lib/format";
import {
  canUserManageEvents,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

interface OrganizerBookingItem {
  id: string;
  bookingReference: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  totalAmount: string;
  currency: string;
  status: string;
  expectedTicketCount: number;
  requiresManualReview: boolean;
  createdAt: string;
  event: {
    id: string;
    title: string;
    slug: string;
  };
  _count: {
    tickets: number;
  };
}

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const BOOKING_TABS = [
  { key: "ALL", label: "All Bookings", queryValue: "" },
  { key: "CONFIRMED", label: "Completed Bookings", queryValue: "CONFIRMED" },
  { key: "PENDING", label: "Pending Bookings", queryValue: "PENDING" },
  { key: "REJECTED", label: "Rejected Bookings", queryValue: "REJECTED" },
] as const;

type BookingTabKey = (typeof BOOKING_TABS)[number]["key"];

function normalizeStatusParam(raw: string | null): BookingTabKey {
  const upper = (raw || "").trim().toUpperCase();
  if (upper === "CONFIRMED" || upper === "COMPLETED") return "CONFIRMED";
  if (upper === "PENDING") return "PENDING";
  if (upper === "REJECTED" || upper === "CANCELLED" || upper === "REFUNDED" || upper === "EXPIRED") {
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

function OrganizerBookingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const activeStatus = normalizeStatusParam(searchParams.get("status"));
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [bookings, setBookings] = useState<OrganizerBookingItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [activeStatus, appliedSearch]);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "10");
      if (activeStatus !== "ALL") {
        params.set("status", activeStatus);
      }
      if (appliedSearch.trim()) {
        params.set("search", appliedSearch.trim());
      }

      const res = await fetch(`/api/organizer/bookings?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401) {
        window.location.href = "/login?redirect=/organizer/bookings";
        return;
      }
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error?.message || "Failed to load organizer bookings.");
        return;
      }
      setBookings(json.data || []);
      if (json.meta) {
        setPagination({
          page: json.meta.page ?? page,
          pageSize: json.meta.pageSize ?? 10,
          total: json.meta.total ?? (json.data?.length || 0),
          totalPages: json.meta.totalPages ?? 1,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [activeStatus, appliedSearch, page]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      window.location.href = "/login?redirect=/organizer/bookings";
      return;
    }
    if (!canManage) {
      setLoading(false);
      return;
    }
    void loadBookings();
  }, [authLoading, user, canManage, loadBookings]);

  const selectTab = (tab: (typeof BOOKING_TABS)[number]) => {
    const nextUrl = tab.queryValue
      ? `/organizer/bookings?status=${tab.queryValue}`
      : "/organizer/bookings";
    router.push(nextUrl);
  };

  const activeTabMeta = BOOKING_TABS.find((t) => t.key === activeStatus) || BOOKING_TABS[0];
  const rangeStart =
    pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const rangeEnd = Math.min(pagination.total, pagination.page * pagination.pageSize);

  return (
    <OrganizerShell
      title={activeTabMeta.label}
      description="Inspect attendee bookings across your events. Tap any booking to view attendee details, payment summary, and issued QR tickets."
    >
      {/* Status Tabs & Search */}
      <div className="card-v2 p-4 bg-paper space-y-3">
        <div className="flex flex-wrap gap-2">
          {BOOKING_TABS.map((tab) => {
            const isActive = tab.key === activeStatus;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => selectTab(tab)}
                className={`px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors ${
                  isActive
                    ? "bg-ink text-paper"
                    : "bg-paper-alt text-ink-soft border border-line hover:text-ink hover:bg-paper-deep"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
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
            placeholder="Search by reference, attendee name, email, or event..."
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
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-20 bg-paper-deep rounded-sm border border-line"
            />
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <div className="card-v2 p-10 bg-paper text-center space-y-2">
          <p className="font-display text-base font-bold text-ink">
            No bookings found
          </p>
          <p className="text-xs text-ink-muted">
            No bookings match the selected status or search filter for your events.
          </p>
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
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-ink">
                    {b.bookingReference}
                  </span>
                  <span className={getStatusBadgeClass(b.status)}>
                    {b.status}
                  </span>
                </div>
                <p className="text-xs font-medium text-ink truncate">
                  {b.event.title}
                </p>
                <p className="text-xs text-ink-muted truncate">
                  {b.customerName || "Attendee"}
                  {b.customerEmail ? ` (${b.customerEmail})` : ""} ·{" "}
                  {formatCount(b._count.tickets || b.expectedTicketCount)} ticket
                  {(b._count.tickets || b.expectedTicketCount) === 1 ? "" : "s"}
                </p>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <p className="font-bold text-ink">
                  {formatMoney(Number(b.totalAmount), b.currency)}
                </p>
                <p className="text-xs text-ink-muted">
                  {formatEventDateTime(b.createdAt)}
                </p>
                <span className="text-[11px] font-semibold text-accent">
                  View details &amp; QR →
                </span>
              </div>
            </button>
          ))}

          {/* Pagination */}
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
    </OrganizerShell>
  );
}

export default function OrganizerBookingsPage() {
  return (
    <Suspense
      fallback={
        <OrganizerShell title="Event Bookings" description="Loading bookings...">
          <div className="h-32 bg-paper-deep rounded-sm animate-pulse" />
        </OrganizerShell>
      }
    >
      <OrganizerBookingsContent />
    </Suspense>
  );
}
