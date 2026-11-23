"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import { BookingDetailModal } from "@/components/bookings/booking-detail-modal";

interface DashboardResponse {
  metrics: {
    totalUsers: number;
    totalOrganizers: number;
    verifiedOrganizers: number;
    suspendedOrganizers: number;
    totalEvents: number;
    eventsByStatus: {
      published: number;
      draft: number;
      cancelled: number;
      completed: number;
      archived: number;
    };
    totalBookings: number;
    confirmedBookings: number;
    ticketsIssued: number;
    ticketsCheckedIn: number;
    grossTransactionVolume: number;
    currency: string;
    platformRevenueSupported: boolean;
  };
  recentActivity: Array<{
    id: string;
    bookingReference: string;
    status: string;
    totalAmount: number;
    currency: string;
    customerName: string | null;
    customerEmail: string | null;
    createdAt: string;
    event: { id: string; title: string; slug: string };
  }>;
  recentAuditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    createdAt: string;
    actor: {
      email: string;
      firstName: string;
      lastName: string;
      role: string;
    } | null;
  }>;
}

export default function SuperAdminOverviewPage() {
  const PAGE_SIZE = 10;
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bookingsPage, setBookingsPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/dashboard", { credentials: "include" })
      .then((res) => res.json())
      .then((json) => {
        if (json.success) {
          setData(json.data);
        } else {
          setError(json.error?.message || "Unable to load admin overview.");
        }
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Network error")
      )
      .finally(() => setLoading(false));
  }, []);

  const m = data?.metrics;

  const totalRecentBookings = data?.recentActivity.length ?? 0;
  const bookingsTotalPages = Math.max(1, Math.ceil(totalRecentBookings / PAGE_SIZE));
  const safeBookingsPage = Math.min(bookingsPage, bookingsTotalPages);
  const bookingsStartIdx = (safeBookingsPage - 1) * PAGE_SIZE;
  const visibleBookings = (data?.recentActivity ?? []).slice(
    bookingsStartIdx,
    bookingsStartIdx + PAGE_SIZE
  );

  const totalRecentAuditLogs = data?.recentAuditLogs.length ?? 0;
  const auditTotalPages = Math.max(1, Math.ceil(totalRecentAuditLogs / PAGE_SIZE));
  const safeAuditPage = Math.min(auditPage, auditTotalPages);
  const auditStartIdx = (safeAuditPage - 1) * PAGE_SIZE;
  const visibleAuditLogs = (data?.recentAuditLogs ?? []).slice(
    auditStartIdx,
    auditStartIdx + PAGE_SIZE
  );

  return (
    <AdminShell
      title="Platform Overview"
      description="Platform totals, organizer governance, ticket issuance, and recent activity."
      actions={
        <>
          <Link href="/admin/organizers" className="btn-v2 btn-v2--outline btn-v2--sm">
            Manage Organizers
          </Link>
          <Link href="/admin/analytics" className="btn-v2 btn-v2--primary btn-v2--sm">
            Platform Analytics
          </Link>
        </>
      }
    >
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div key={n} className="h-28 bg-paper-deep rounded-sm border border-line" />
          ))}
        </div>
      ) : (
        m && (
          <>
            {/* Top KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="card-v2 p-5 bg-paper">
                <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                  Registered Users
                </span>
                <p className="font-display text-3xl font-extrabold text-ink mt-2">
                  {m.totalUsers.toLocaleString()}
                </p>
                <span className="text-xs text-ink-muted mt-1 block">
                  Across all platform roles
                </span>
              </div>

              <div className="card-v2 p-5 bg-paper">
                <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                  Organizers
                </span>
                <p className="font-display text-3xl font-extrabold text-ink mt-2">
                  {m.totalOrganizers.toLocaleString()}
                </p>
                <span className="text-xs text-ink-muted mt-1 block">
                  {m.verifiedOrganizers} verified · {m.suspendedOrganizers} suspended
                </span>
              </div>

              <div className="card-v2 p-5 bg-paper">
                <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                  Bookings & Tickets
                </span>
                <p className="font-display text-3xl font-extrabold text-positive mt-2">
                  {m.confirmedBookings.toLocaleString()}
                  <span className="text-base font-semibold text-ink-muted ml-1.5">
                    / {m.totalBookings.toLocaleString()}
                  </span>
                </p>
                <span className="text-xs text-ink-muted mt-1 block">
                  Confirmed vs total · {m.ticketsIssued.toLocaleString()} issued ·{" "}
                  {m.ticketsCheckedIn.toLocaleString()} checked in
                </span>
              </div>

              <div className="plate rounded-sm p-5">
                <span className="text-xs font-bold uppercase tracking-wider text-amber block">
                  Gross Transaction Volume
                </span>
                <p className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-2">
                  {formatNgn(m.grossTransactionVolume)}
                </p>
                <span className="text-xs text-plate-soft mt-1 block">
                  Gross settled payments (excludes platform fee calculation)
                </span>
              </div>
            </div>

            {/* Event Status Breakdown */}
            <div className="card-v2 p-5 bg-paper space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-ink">
                  Event Catalog ({m.totalEvents.toLocaleString()} total)
                </h2>
                <div className="flex items-center gap-4">
                  <Link
                    href="/admin/events"
                    className="text-xs font-bold uppercase tracking-wider text-ink hover:text-accent hover:underline"
                  >
                    Manage All Events →
                  </Link>
                  <Link
                    href="/admin/staff"
                    className="text-xs font-bold uppercase tracking-wider text-accent hover:underline"
                  >
                    Assign Scanner Staff →
                  </Link>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3 rounded-sm bg-paper-alt border border-line">
                  <span className="text-[11px] font-bold uppercase text-positive block">
                    Published
                  </span>
                  <span className="font-display text-2xl font-bold text-ink">
                    {m.eventsByStatus.published}
                  </span>
                </div>
                <div className="p-3 rounded-sm bg-paper-alt border border-line">
                  <span className="text-[11px] font-bold uppercase text-notice block">
                    Draft
                  </span>
                  <span className="font-display text-2xl font-bold text-ink">
                    {m.eventsByStatus.draft}
                  </span>
                </div>
                <div className="p-3 rounded-sm bg-paper-alt border border-line">
                  <span className="text-[11px] font-bold uppercase text-critical block">
                    Cancelled
                  </span>
                  <span className="font-display text-2xl font-bold text-ink">
                    {m.eventsByStatus.cancelled}
                  </span>
                </div>
                <div className="p-3 rounded-sm bg-paper-alt border border-line">
                  <span className="text-[11px] font-bold uppercase text-ink-muted block">
                    Archived
                  </span>
                  <span className="font-display text-2xl font-bold text-ink">
                    {m.eventsByStatus.archived}
                  </span>
                </div>
                <div className="p-3 rounded-sm bg-paper-alt border border-line">
                  <span className="text-[11px] font-bold uppercase text-accent block">
                    Completed
                  </span>
                  <span className="font-display text-2xl font-bold text-ink">
                    {m.eventsByStatus.completed}
                  </span>
                </div>
              </div>
            </div>

            {/* Activity & Audit Columns */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <div className="card-v2 p-5 bg-paper space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-ink">
                    Recent Platform Bookings
                  </h2>
                  {totalRecentBookings > 0 && (
                    <span className="text-xs text-ink-muted">
                      {bookingsStartIdx + 1}–{Math.min(bookingsStartIdx + PAGE_SIZE, totalRecentBookings)} of{" "}
                      {totalRecentBookings}
                    </span>
                  )}
                </div>
                {totalRecentBookings === 0 ? (
                  <p className="text-sm text-ink-muted">No bookings recorded yet.</p>
                ) : (
                  <>
                    <div className="divide-y divide-line">
                      {visibleBookings.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedBookingId(item.id)}
                          className="w-full text-left py-3 px-2 -mx-2 rounded-sm flex items-center justify-between gap-3 text-sm hover:bg-paper-alt transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-ink truncate">
                              {item.event.title}
                            </p>
                            <p className="text-xs text-ink-muted truncate">
                              {item.bookingReference} ·{" "}
                              {item.customerName || item.customerEmail || "Guest"}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-bold text-ink">
                              {formatNgn(item.totalAmount)}
                            </p>
                            <span className="text-[11px] font-semibold text-accent uppercase">
                              {item.status} · View →
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>

                    {bookingsTotalPages > 1 && (
                      <div className="pt-3 border-t border-line flex items-center justify-between text-xs">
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
                  </>
                )}
              </div>

              <div className="card-v2 p-5 bg-paper space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-ink">
                    Recent Audit Logs
                  </h2>
                  {totalRecentAuditLogs > 0 && (
                    <span className="text-xs text-ink-muted">
                      {auditStartIdx + 1}–{Math.min(auditStartIdx + PAGE_SIZE, totalRecentAuditLogs)} of{" "}
                      {totalRecentAuditLogs}
                    </span>
                  )}
                </div>
                {totalRecentAuditLogs === 0 ? (
                  <p className="text-sm text-ink-muted">No audit entries recorded yet.</p>
                ) : (
                  <>
                    <div className="divide-y divide-line">
                      {visibleAuditLogs.map((log) => (
                        <div key={log.id} className="py-3 space-y-1 text-sm">
                          <div className="flex items-center justify-between gap-2">
                            <span className="badge-v2 badge-v2--neutral text-[11px]">
                              {log.action}
                            </span>
                            <span className="text-xs text-ink-muted">
                              {new Date(log.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-xs text-ink-muted">
                            {log.entityType}
                            {log.entityId ? ` (${log.entityId})` : ""}
                            {log.actor ? ` · by ${log.actor.email}` : ""}
                          </p>
                        </div>
                      ))}
                    </div>

                    {auditTotalPages > 1 && (
                      <div className="pt-3 border-t border-line flex items-center justify-between text-xs">
                        <button
                          type="button"
                          disabled={safeAuditPage <= 1}
                          onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                          className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
                        >
                          ← Previous
                        </button>
                        <span className="text-ink-muted font-medium">
                          Page {safeAuditPage} of {auditTotalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeAuditPage >= auditTotalPages}
                          onClick={() =>
                            setAuditPage((p) => Math.min(auditTotalPages, p + 1))
                          }
                          className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
                        >
                          Next →
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </>
        )
      )}

      <BookingDetailModal
        bookingId={selectedBookingId}
        onClose={() => setSelectedBookingId(null)}
      />
    </AdminShell>
  );
}
