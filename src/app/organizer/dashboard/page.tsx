"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import { BookingDetailModal } from "@/components/bookings/booking-detail-modal";
import { ResendVerificationButton } from "@/components/account/resend-verification-button";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { formatCount, formatEventDateTime, formatMoney } from "@/lib/format";
import {
  canUserManageEvents,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

function formatKoboNgn(koboStr: string | undefined): string {
  const kobo = BigInt(koboStr || "0");
  const naira = Number(kobo) / 100;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(naira);
}

interface EventSalesBreakdown {
  eventId: string;
  title: string;
  slug: string;
  status: string;
  startsAt: string;
  currency: string;
  ticketsSold: number;
  totalCapacity: number;
  availableCapacity: number;
  completedOrders: number;
  grossSalesKobo: string;
  platformCommissionKobo: string;
  organizerProceedsKobo: string;
}

interface DashboardData {
  profile: {
    organizationName: string;
    slug: string;
    isVerified: boolean;
  };
  salesSummary?: {
    totalTicketsSold: number;
    completedOrders: number;
    grossSalesKobo: string;
    platformCommissionKobo: string;
    processingFeesKobo: string;
    organizerProceedsKobo: string;
    completedPaymentCount: number;
    failedPaymentCount: number;
  };
  salesByEvent?: EventSalesBreakdown[];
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
  const BOOKINGS_PAGE_SIZE = DEFAULT_TABLE_PAGE_SIZE;
  const { user, loading: authLoading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const [data, setData] = useState<DashboardData | null>(null);
  const [recentBookings, setRecentBookings] = useState<OrganizerBookingItem[]>([]);
  const [salesPage, setSalesPage] = useState(1);
  const [eventsPage, setEventsPage] = useState(1);
  const [bookingsPage, setBookingsPage] = useState(1);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboardData = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const [dashJson, bookingsJson] = await Promise.all([
          fetch("/api/organizer/dashboard", {
            credentials: "include",
            cache: "no-store",
          }).then((res) => {
            if (res.status === 401) {
              window.location.href = "/login?redirect=/organizer/dashboard";
              return null;
            }
            return res.json();
          }),
          fetch("/api/organizer/bookings", {
            credentials: "include",
            cache: "no-store",
          })
            .then((res) => (res.ok ? res.json() : null))
            .catch(() => null),
        ]);

        if (dashJson) {
          if (dashJson.success) {
            setData(dashJson.data);
          } else if (!silent) {
            setError(
              dashJson.error?.message || "Failed to load dashboard metrics."
            );
          }
        }
        if (bookingsJson?.success && Array.isArray(bookingsJson.data)) {
          setRecentBookings(bookingsJson.data as OrganizerBookingItem[]);
        }
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : "Network error");
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    []
  );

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
    void loadDashboardData(false);
  }, [authLoading, user, canManage, loadDashboardData]);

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

  const pagedSalesByEvent = paginateRows(
    data?.salesByEvent ?? [],
    salesPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
  const pagedRecentEvents = paginateRows(
    data?.stats.recentEvents ?? [],
    eventsPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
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
      description={
        <div className="space-y-1.5">
          <p>
            Monitor your event catalog, ticket capacity allocations, and live publish status.
          </p>
          <Link
            href="/organizer/events/new"
            className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:text-accent-hover hover:underline"
          >
            + Create New Event
          </Link>
        </div>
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

        {/* Metrics Grid — Sales & Events Overview */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 bg-paper-deep rounded-sm border border-line"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                Total Sold (Gross)
              </span>
              <p className="font-display text-2xl sm:text-3xl font-extrabold text-ink mt-2">
                {formatKoboNgn(data?.salesSummary?.grossSalesKobo)}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Commission:{" "}
                {formatKoboNgn(data?.salesSummary?.platformCommissionKobo)}
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-positive block">
                Your Proceeds (Net)
              </span>
              <p className="font-display text-2xl sm:text-3xl font-extrabold text-positive mt-2">
                {formatKoboNgn(data?.salesSummary?.organizerProceedsKobo)}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                All-time across all events
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-accent block">
                Tickets Sold
              </span>
              <p className="font-display text-2xl sm:text-3xl font-extrabold text-ink mt-2">
                {formatCount(data?.salesSummary?.totalTicketsSold ?? 0)}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                {formatCount(data?.salesSummary?.completedOrders ?? 0)} confirmed
                order(s)
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                Events
              </span>
              <p className="font-display text-2xl sm:text-3xl font-extrabold text-ink mt-2">
                {formatCount(data?.stats.totalEvents ?? 0)}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                {formatCount(data?.stats.publishedEvents ?? 0)} live •{" "}
                {formatCount(data?.stats.upcomingEvents ?? 0)} upcoming •{" "}
                {formatCount(data?.stats.draftEvents ?? 0)} draft
              </span>
            </div>
          </div>
        )}

        {/* Sales Breakdown by Event */}
        {!loading && data?.salesByEvent && data.salesByEvent.length > 0 && (
          <div className="card-v2 bg-paper overflow-hidden">
            <div className="p-5 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-ink">
                  Sales by Event
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  All-time tickets sold and revenue totals for each of your events.
                </p>
              </div>
              <Link
                href="/organizer/financials"
                className="text-xs font-bold uppercase tracking-wider text-accent hover:underline"
              >
                Full Transactions →
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-paper-alt text-ink-muted uppercase tracking-wider">
                    <th className="py-3 px-4">Event</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Tickets Sold</th>
                    <th className="py-3 px-4 text-right">Orders</th>
                    <th className="py-3 px-4 text-right">Total Sold</th>
                    <th className="py-3 px-4 text-right">Your Proceeds</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {pagedSalesByEvent.items.map((ev) => (
                    <tr key={ev.eventId} className="hover:bg-paper-alt transition-colors">
                      <td className="py-3 px-4">
                        <Link
                          href={`/organizer/events/${ev.eventId}`}
                          className="font-semibold text-ink hover:text-accent block"
                        >
                          {ev.title}
                        </Link>
                        <span className="text-[11px] text-ink-muted">
                          {formatEventDateTime(ev.startsAt)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className={getStatusBadge(ev.status)}>
                          {ev.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-ink">
                        {formatCount(ev.ticketsSold)}
                        {ev.totalCapacity > 0 && (
                          <span className="font-normal text-ink-muted">
                            {" "}
                            / {formatCount(ev.totalCapacity)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right text-ink-soft">
                        {formatCount(ev.completedOrders)}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-ink">
                        {formatKoboNgn(ev.grossSalesKobo)}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-positive">
                        {formatKoboNgn(ev.organizerProceedsKobo)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <Link
                          href={`/organizer/financials?eventId=${encodeURIComponent(ev.eventId)}`}
                          className="text-xs font-semibold text-accent hover:underline"
                        >
                          View Sales
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={pagedSalesByEvent.page}
              totalPages={pagedSalesByEvent.totalPages}
              total={pagedSalesByEvent.total}
              pageSize={pagedSalesByEvent.pageSize}
              onPageChange={setSalesPage}
              itemLabel="events"
              variant="footer"
            />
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
            <div className="card-v2 overflow-hidden bg-paper">
              <div className="divide-y divide-line">
              {pagedRecentEvents.items.map((event) => {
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
              <TablePagination
                page={pagedRecentEvents.page}
                totalPages={pagedRecentEvents.totalPages}
                total={pagedRecentEvents.total}
                pageSize={pagedRecentEvents.pageSize}
                onPageChange={setEventsPage}
                itemLabel="events"
                variant="footer"
              />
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
          onUpdated={({ bookingId: updatedId, bookingStatus }) => {
            if (bookingStatus) {
              setRecentBookings((prev) =>
                prev.map((b) =>
                  b.id === updatedId ? { ...b, status: bookingStatus } : b
                )
              );
            }
            void loadDashboardData(true);
          }}
        />
    </OrganizerShell>
  );
}
