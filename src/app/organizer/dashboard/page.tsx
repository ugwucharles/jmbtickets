"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import { BookingDetailModal } from "@/components/bookings/booking-detail-modal";
import { ResendVerificationButton } from "@/components/account/resend-verification-button";
import { formatCount, formatEventDateTime, formatMoney } from "@/lib/format";
import {
  canUserManageEvents,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

interface DashboardData {
  profile: {
    organizationName: string;
    slug: string;
    isVerified: boolean;
  };
  stats: {
    totalEvents: number;
    publishedEvents: number;
    draftEvents: number;
    upcomingEvents: number;
    recentEvents: Array<{
      id: string;
      title: string;
      slug: string;
      startsAt: string;
      status: "DRAFT" | "PUBLISHED" | "SUSPENDED" | "CANCELLED" | "COMPLETED";
      venue?: string | null;
      city?: string | null;
      currency: string;
      ticketTypes: Array<{
        totalCapacity: number;
        availableCapacity: number;
        price: string;
      }>;
    }>;
  };
}

interface OrganizerBookingItem {
  id: string;
  bookingReference: string;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  totalAmount: string;
  currency: string;
  status: string;
  expectedTicketCount: number;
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

export default function OrganizerDashboardPage() {
  const BOOKINGS_PAGE_SIZE = 10;
  const { user, loading: authLoading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const [data, setData] = useState<DashboardData | null>(null);
  const [recentBookings, setRecentBookings] = useState<OrganizerBookingItem[]>([]);
  const [bookingsPage, setBookingsPage] = useState(1);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      window.location.href = "/login?redirect=/organizer/dashboard";
      return;
    }
    if (!canManage) {
      setLoading(false);
      return;
    }

    Promise.all([
      fetch("/api/organizer/dashboard", { credentials: "include", cache: "no-store" }).then(
        (res) => {
          if (res.status === 401) {
            window.location.href = "/login?redirect=/organizer/dashboard";
            return null;
          }
          return res.json();
        }
      ),
      fetch("/api/organizer/bookings", { credentials: "include", cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ])
      .then(([dashJson, bookingsJson]) => {
        if (dashJson) {
          if (dashJson.success) {
            setData(dashJson.data);
          } else {
            setError(dashJson.error?.message || "Failed to load dashboard metrics.");
          }
        }
        if (bookingsJson?.success && Array.isArray(bookingsJson.data)) {
          setRecentBookings(bookingsJson.data as OrganizerBookingItem[]);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => setLoading(false));
  }, [authLoading, user, canManage]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PUBLISHED":
        return "badge-v2 badge-v2--positive";
      case "DRAFT":
        return "badge-v2 badge-v2--notice";
      case "CANCELLED":
        return "badge-v2 badge-v2--critical";
      default:
        return "badge-v2 badge-v2--neutral";
    }
  };

  const totalBookings = recentBookings.length;
  const bookingsTotalPages = Math.max(1, Math.ceil(totalBookings / BOOKINGS_PAGE_SIZE));
  const safeBookingsPage = Math.min(bookingsPage, bookingsTotalPages);
  const bookingsStartIdx = (safeBookingsPage - 1) * BOOKINGS_PAGE_SIZE;
  const visibleBookings = recentBookings.slice(
    bookingsStartIdx,
    bookingsStartIdx + BOOKINGS_PAGE_SIZE
  );

  return (
    <OrganizerShell
      title={data?.profile.organizationName || "Organizer Dashboard"}
      description="Monitor your event catalog, ticket capacity allocations, and live publish status."
      actions={
        <Link
          href="/organizer/events/new"
          className="btn-v2 btn-v2--primary btn-v2--sm"
        >
          + Create New Event
        </Link>
      }
    >
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {!loading &&
        user &&
        (!user.emailVerified || (data && !data.profile.isVerified)) && (
          <div className="card-v2 bg-amber-tint border-amber/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-sm sm:text-base font-bold text-ink">
                We have sent an email to verify your account
              </h2>
              <p className="text-xs sm:text-sm text-ink-soft">
                Check <strong className="text-ink">{user.email}</strong> (and your spam
                folder) to verify your account and unlock event creation, payouts, and
                team management.{" "}
                <strong className="text-ink">The verification link expires in 10 minutes.</strong>
              </p>
            </div>
            <div className="shrink-0">
              <ResendVerificationButton variant="primary" />
            </div>
          </div>
        )}

        {/* Metrics Grid */}
        {loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 bg-paper-deep rounded-sm border border-line"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                Total Events
              </span>
              <p className="font-display text-3xl font-extrabold text-ink mt-2">
                {data?.stats.totalEvents ?? 0}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Created all-time
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-positive block">
                Published
              </span>
              <p className="font-display text-3xl font-extrabold text-positive mt-2">
                {data?.stats.publishedEvents ?? 0}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Live & discoverable
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-notice block">
                Drafts
              </span>
              <p className="font-display text-3xl font-extrabold text-notice mt-2">
                {data?.stats.draftEvents ?? 0}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Preparation stage
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-accent block">
                Upcoming
              </span>
              <p className="font-display text-3xl font-extrabold text-accent mt-2">
                {data?.stats.upcomingEvents ?? 0}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Scheduled future dates
              </span>
            </div>
          </div>
        )}

        {/* Recent Events Section */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-ink">
              Recent Events
            </h2>
            <Link
              href="/organizer/events"
              className="text-xs font-bold uppercase tracking-wider text-accent hover:underline"
            >
              View all events →
            </Link>
          </div>

          {loading ? (
            <div className="space-y-3 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-20 bg-paper-deep rounded-sm border border-line"
                />
              ))}
            </div>
          ) : data?.stats.recentEvents && data.stats.recentEvents.length > 0 ? (
            <div className="card-v2 overflow-hidden bg-paper divide-y divide-line">
              {data.stats.recentEvents.map((event) => {
                const totalCap = event.ticketTypes.reduce(
                  (acc, t) => acc + t.totalCapacity,
                  0
                );
                const availCap = event.ticketTypes.reduce(
                  (acc, t) => acc + t.availableCapacity,
                  0
                );

                return (
                  <div
                    key={event.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-paper-alt transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-3">
                        <Link
                          href={`/organizer/events/${event.id}`}
                          className="font-display font-bold text-ink hover:text-accent text-base transition-colors"
                        >
                          {event.title}
                        </Link>
                        <span className={getStatusBadge(event.status)}>
                          {event.status}
                        </span>
                      </div>

                      <div className="text-xs text-ink-muted flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>
                          📅 {formatEventDateTime(event.startsAt)}
                        </span>
                        {(event.venue || event.city) && (
                          <span>
                            📍{" "}
                            {[event.venue, event.city]
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        )}
                        <span>
                          🎟️ {formatCount(availCap)} / {formatCount(totalCap)} tickets available
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center">
                      <Link
                        href={`/organizer/events/${event.id}`}
                        className="btn-v2 btn-v2--outline btn-v2--sm"
                      >
                        Details
                      </Link>
                      <Link
                        href={`/organizer/events/${event.id}/edit`}
                        className="btn-v2 btn-v2--ghost btn-v2--sm"
                      >
                        Edit
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-12 px-4 card-v2 bg-paper-alt border-dashed">
              <div className="text-3xl mb-3">🎪</div>
              <h3 className="font-display text-base font-bold text-ink">
                No events created yet
              </h3>
              <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
                Ready to organize your next concert, conference, or workshop? Create your first event now.
              </p>
              <div className="mt-4">
                <Link
                  href="/organizer/events/new"
                  className="btn-v2 btn-v2--primary btn-v2--sm"
                >
                  Create Event
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Recent Bookings Section (Organizer's Own Events Only) */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold text-ink">
                Recent Bookings
              </h2>
              <p className="text-xs text-ink-muted">
                Tap any booking to view buyer details, phone number, event info, and QR tickets.
              </p>
            </div>
            {totalBookings > 0 && (
              <span className="text-xs text-ink-muted shrink-0">
                {bookingsStartIdx + 1}–{Math.min(bookingsStartIdx + BOOKINGS_PAGE_SIZE, totalBookings)} of{" "}
                {formatCount(totalBookings)}
              </span>
            )}
          </div>

          {loading ? (
            <div className="space-y-3 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-18 bg-paper-deep rounded-sm border border-line"
                />
              ))}
            </div>
          ) : totalBookings > 0 ? (
            <div className="card-v2 bg-paper overflow-hidden">
              <div className="divide-y divide-line">
                {visibleBookings.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBookingId(b.id)}
                    className="w-full text-left p-4 sm:px-5 flex items-center justify-between gap-3 text-sm hover:bg-paper-alt transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-semibold text-ink truncate">
                        {b.event.title}
                      </p>
                      <p className="text-xs text-ink-muted truncate">
                        <span className="font-mono">{b.bookingReference}</span> ·{" "}
                        {b.customerName || b.customerEmail || "Guest"}
                        {b.customerPhone ? ` · ${b.customerPhone}` : ""}
                      </p>
                      <p className="text-[11px] text-ink-faint">
                        {formatCount(b._count.tickets || b.expectedTicketCount)} ticket
                        {(b._count.tickets || b.expectedTicketCount) === 1 ? "" : "s"} ·{" "}
                        {formatEventDateTime(b.createdAt)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-bold text-ink">
                        {Number(b.totalAmount) === 0
                          ? "Free"
                          : formatMoney(b.totalAmount, b.currency)}
                      </p>
                      <span className="text-[11px] font-semibold text-accent uppercase">
                        {b.status} · View →
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              {bookingsTotalPages > 1 && (
                <div className="px-4 sm:px-5 py-3 border-t border-line bg-paper-alt flex items-center justify-between text-xs">
                  <button
                    type="button"
                    disabled={safeBookingsPage <= 1}
                    onClick={() => setBookingsPage((p) => Math.max(1, p - 1))}
                    className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
                  >
                    ← Previous
                  </button>
                  <span className="text-ink-muted font-medium">
                    Page {safeBookingsPage} of {bookingsTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeBookingsPage >= bookingsTotalPages}
                    onClick={() =>
                      setBookingsPage((p) => Math.min(bookingsTotalPages, p + 1))
                    }
                    className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
                  >
                    Next →
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-10 px-4 card-v2 bg-paper-alt border-dashed">
              <p className="text-sm font-semibold text-ink">No bookings yet</p>
              <p className="text-xs text-ink-muted mt-1">
                Ticket purchases for your published events will appear here automatically.
              </p>
            </div>
          )}
        </div>

        <BookingDetailModal
          bookingId={selectedBookingId}
          onClose={() => setSelectedBookingId(null)}
        />
    </OrganizerShell>
  );
}
