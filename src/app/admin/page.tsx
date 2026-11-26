"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import { BookingDetailModal } from "@/components/bookings/booking-detail-modal";

interface DashboardResponse {
  metrics: {
    totalUsers: number;
    totalCustomers: number;
    totalOrganizers: number;
    verifiedOrganizers: number;
    suspendedOrganizers: number;
    totalEvents: number;
    totalEventCategories: number;
    eventsByStatus: {
      published: number;
      draft: number;
      cancelled: number;
      completed: number;
      archived: number;
    };
    totalBookings: number;
    confirmedBookings: number;
    pendingBookings: number;
    manualReviewBookings: number;
    ticketsIssued: number;
    ticketsCheckedIn: number;
    totalTransactions: number;
    grossTransactionVolume: number;
    lifetimeEarning: number;
    totalProfit: number;
    totalTags: number;
    totalTagOrders: number;
    pendingTagOrders: number;
    pendingRefunds: number;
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

interface StatCardDef {
  id: string;
  label: string;
  value: string;
  href: string;
  feature?: boolean;
  icon: React.ReactNode;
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

  const attentionItems = m
    ? [
        {
          id: "pending-bookings",
          count: m.pendingBookings,
          label: "Bookings awaiting payment",
          href: "/admin/bookings?status=PENDING",
        },
        {
          id: "manual-review",
          count: m.manualReviewBookings,
          label: "Bookings in manual review",
          href: "/admin/bookings?reviewOnly=true",
        },
        {
          id: "pending-tags",
          count: m.pendingTagOrders,
          label: "New tag orders to fulfil",
          href: "/admin/tag-orders?status=PENDING",
        },
      ]
    : [];

  const statCards: StatCardDef[] = m
    ? [
        {
          id: "lifetime-earning",
          label: "Lifetime earning",
          value: formatNgn(m.lifetimeEarning ?? m.grossTransactionVolume),
          href: "/admin/financials?tab=payments",
          feature: true,
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          ),
        },
        {
          id: "total-profit",
          label: "Total profit",
          value: formatNgn(m.totalProfit ?? 0),
          href: "/admin/financials?tab=overview",
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
            </svg>
          ),
        },
        {
          id: "events",
          label: "Events",
          value: m.totalEvents.toLocaleString(),
          href: "/admin/events",
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          ),
        },
        {
          id: "event-bookings",
          label: "Event bookings",
          value: m.totalBookings.toLocaleString(),
          href: "/admin/bookings",
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 5v2m0 4v2m0 4v2M5 5a2 2 0 00-2 2v3a2 2 0 110 4v3a2 2 0 002 2h14a2 2 0 002-2v-3a2 2 0 110-4V7a2 2 0 00-2-2H5z" />
            </svg>
          ),
        },
        {
          id: "organizers",
          label: "Organizers",
          value: m.totalOrganizers.toLocaleString(),
          href: "/admin/organizers",
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
            </svg>
          ),
        },
        {
          id: "customers",
          label: "Customers",
          value: (m.totalCustomers ?? 0).toLocaleString(),
          href: "/admin/customers",
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          ),
        },
        {
          id: "transactions",
          label: "Transactions",
          value: (m.totalTransactions ?? 0).toLocaleString(),
          href: "/admin/financials?tab=payments",
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
            </svg>
          ),
        },
        {
          id: "event-categories",
          label: "Event categories",
          value: (m.totalEventCategories ?? 6).toLocaleString(),
          href: "/admin/categories",
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
            </svg>
          ),
        },
        {
          id: "tags",
          label: "Tags",
          value: (m.totalTags ?? 3).toLocaleString(),
          href: "/admin/tags",
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
            </svg>
          ),
        },
        {
          id: "tag-orders",
          label: "Tag orders",
          value: (m.totalTagOrders ?? 0).toLocaleString(),
          href: "/admin/tag-orders",
          icon: (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
            </svg>
          ),
        },
      ]
    : [];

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
      title="Dashboard"
      description="Here is what is happening on JMBTicket. Tap any card to open its full table."
      actions={
        <>
          <Link href="/admin/bookings" className="btn-v2 btn-v2--outline btn-v2--sm">
            Bookings
          </Link>
          <Link href="/admin/events" className="btn-v2 btn-v2--primary btn-v2--sm">
            Events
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
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <div key={n} className="h-28 bg-paper-deep rounded-lg border border-line" />
          ))}
        </div>
      ) : (
        m && (
          <>
            {/* Legacy v2 Needs Attention Strip */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {attentionItems.map((item) => {
                const isHot = item.count > 0;
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    className={`flex items-center gap-3 px-4 py-3 rounded-lg border transition-colors ${
                      isHot
                        ? "bg-notice-soft border-notice/40 hover:border-notice text-ink"
                        : "bg-paper border-line hover:border-ink text-ink-soft"
                    }`}
                  >
                    <span
                      className={`font-display text-2xl font-extrabold tabular-nums ${
                        isHot ? "text-notice" : "text-ink"
                      }`}
                    >
                      {item.count.toLocaleString()}
                    </span>
                    <span className="flex-1 text-sm font-medium leading-snug">
                      {item.label}
                    </span>
                    <svg
                      className="w-4 h-4 shrink-0 text-ink-muted"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.9}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                  </Link>
                );
              })}
            </div>

            {/* Legacy v2 Clickable KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {statCards.map((card) => (
                <Link
                  key={card.id}
                  href={card.href}
                  className={`group rounded-lg border p-5 flex flex-col justify-between gap-3 transition-all ${
                    card.feature
                      ? "bg-ink border-ink text-white hover:opacity-95 shadow-subtle"
                      : "bg-paper border-line text-ink hover:border-ink shadow-subtle"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span
                      className={`text-[11px] font-bold uppercase tracking-[0.14em] ${
                        card.feature ? "text-white/65" : "text-ink-muted"
                      }`}
                    >
                      {card.label}
                    </span>
                    <span
                      className={`w-10 h-10 rounded-md grid place-items-center shrink-0 transition-transform group-hover:scale-105 ${
                        card.feature
                          ? "bg-amber text-ink"
                          : "bg-amber-tint text-accent"
                      }`}
                    >
                      {card.icon}
                    </span>
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <span
                      dir="ltr"
                      className={`font-display text-2xl sm:text-[1.875rem] font-extrabold leading-none tracking-tight tabular-nums ${
                        card.feature ? "text-white" : "text-ink"
                      }`}
                    >
                      {card.value}
                    </span>
                    <span
                      className={`text-xs font-semibold opacity-0 group-hover:opacity-100 transition-opacity ${
                        card.feature ? "text-amber" : "text-accent"
                      }`}
                    >
                      View →
                    </span>
                  </div>
                </Link>
              ))}
            </div>

            {/* Activity & Audit Columns */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <div className="card-v2 p-5 bg-paper space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-ink">
                    Recent Platform Bookings
                  </h2>
                  <div className="flex items-center gap-3">
                    {totalRecentBookings > 0 && (
                      <span className="text-xs text-ink-muted">
                        {bookingsStartIdx + 1}–{Math.min(bookingsStartIdx + PAGE_SIZE, totalRecentBookings)} of{" "}
                        {totalRecentBookings}
                      </span>
                    )}
                    <Link
                      href="/admin/bookings"
                      className="text-xs font-bold text-accent hover:underline"
                    >
                      All Bookings →
                    </Link>
                  </div>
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
                          onClick={() => setBookingsPage((p) => Math.max(1, p - 1))}
                          disabled={safeBookingsPage <= 1}
                          className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
                        >
                          ← Previous
                        </button>
                        <span className="text-ink-muted font-medium">
                          Page {safeBookingsPage} of {bookingsTotalPages}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setBookingsPage((p) => Math.min(bookingsTotalPages, p + 1))
                          }
                          disabled={safeBookingsPage >= bookingsTotalPages}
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
                        <div
                          key={log.id}
                          className="py-3 flex items-start justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-ink break-words">
                              {log.action}
                            </p>
                            <p className="text-xs text-ink-muted truncate">
                              {log.entityType}
                              {log.entityId ? ` #${log.entityId.slice(0, 10)}` : ""} ·{" "}
                              {log.actor ? `${log.actor.email} (${log.actor.role})` : "System"}
                            </p>
                          </div>
                          <span className="text-[11px] text-ink-faint shrink-0">
                            {new Date(log.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>

                    {auditTotalPages > 1 && (
                      <div className="pt-3 border-t border-line flex items-center justify-between text-xs">
                        <button
                          type="button"
                          onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                          disabled={safeAuditPage <= 1}
                          className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
                        >
                          ← Previous
                        </button>
                        <span className="text-ink-muted font-medium">
                          Page {safeAuditPage} of {auditTotalPages}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setAuditPage((p) => Math.min(auditTotalPages, p + 1))
                          }
                          disabled={safeAuditPage >= auditTotalPages}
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

      {selectedBookingId && (
        <BookingDetailModal
          bookingId={selectedBookingId}
          onClose={() => setSelectedBookingId(null)}
        />
      )}
    </AdminShell>
  );
}
