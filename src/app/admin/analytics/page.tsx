"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { formatCount } from "@/lib/format";

interface AnalyticsResponse {
  filter: {
    range: string;
    label: string;
    startDate: string | null;
    endDate: string;
  };
  summary: {
    grossTransactionVolume: number;
    refundedVolume: number;
    netSettledGrossVolume: number;
    currency: string;
    platformRevenueSupported: boolean;
    platformCommissionRevenue?: number;
    paystackFeeTotal?: number;
    platformNetFeeRevenue?: number;
    platformRevenueNote: string;
    totalBookings: number;
    confirmedBookings: number;
    issuedTickets: number;
    checkedInTickets: number;
    attendanceRatePercent: number;
  };
  dailySeries: Array<{
    date: string;
    totalBookings: number;
    confirmedBookings: number;
    ticketsSold: number;
    grossVolume: number;
  }>;
  bookingStatusBreakdown: Record<string, number>;
  paymentStatusBreakdown: Record<string, { count: number; totalAmount: number }>;
  eventPerformance: Array<{
    eventId: string;
    title: string;
    organizerName: string;
    status: string;
    bookings: number;
    confirmedBookings: number;
    ticketsSold: number;
    ticketsCheckedIn: number;
    attendanceRatePercent: number;
    grossVolume: number;
  }>;
  organizerPerformance: Array<{
    organizerId: string;
    organizationName: string;
    isVerified: boolean;
    isSuspended: boolean;
    eventCount: number;
    confirmedBookings: number;
    ticketsSold: number;
    grossVolume: number;
  }>;
}

export default function AdminAnalyticsPage() {
  const [range, setRange] = useState<"7d" | "30d" | "90d" | "all">("30d");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [eventPerfPage, setEventPerfPage] = useState(1);
  const [orgPerfPage, setOrgPerfPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ range });
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);

      const res = await fetch(`/api/admin/analytics?${params.toString()}`, {
        credentials: "include",
      });
      const json = await res.json();
      if (json.success) {
        setData(json.data);
      } else {
        setError(json.error?.message || "Unable to load analytics.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const maxDailyVolume = useMemo(() => {
    if (!data?.dailySeries.length) return 1;
    return Math.max(1, ...data.dailySeries.map((d) => d.grossVolume));
  }, [data]);

  return (
    <AdminShell
      title="Platform Analytics"
      description="Sales trends, booking funnels, attendance rates, and organizer performance."
    >
      {/* Date Filter Bar */}
      <div className="card-v2 p-4 bg-paper flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          {(["7d", "30d", "90d", "all"] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRange(r);
                setStartDate("");
                setEndDate("");
              }}
              className={`btn-v2 btn-v2--sm ${
                range === r && !startDate && !endDate
                  ? "btn-v2--primary"
                  : "btn-v2--outline"
              }`}
            >
              {r === "all" ? "All Time" : `Last ${r}`}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-[155px]">
            <label className="text-[11px] font-semibold text-ink-muted block mb-1">
              From
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input-v2 h-9 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="w-full sm:w-[155px]">
            <label className="text-[11px] font-semibold text-ink-muted block mb-1">
              To
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="input-v2 h-9 px-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="btn-v2 btn-v2--ink btn-v2--sm h-9"
          >
            Apply
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {loading || !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-paper-deep rounded-sm border border-line" />
          ))}
        </div>
      ) : (
        <>
          {/* Revenue Distinction Notice */}
          <div className="p-4 rounded-sm bg-amber/15 border border-amber/40 text-xs text-ink">
            <strong>Accounting Distinction ({data.filter.label}):</strong>{" "}
            {data.summary.platformRevenueNote}
          </div>

          {/* Summary Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="plate rounded-sm p-5">
              <span className="text-xs font-bold uppercase tracking-wider text-amber block">
                Gross Transaction Volume
              </span>
              <p className="font-display text-2xl font-extrabold text-white mt-2">
                {formatNgn(data.summary.grossTransactionVolume)}
              </p>
              <span className="text-xs text-plate-soft mt-1 block">
                Refunded: {formatNgn(data.summary.refundedVolume)} · Net settled:{" "}
                {formatNgn(data.summary.netSettledGrossVolume)}
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                Booking Funnel
              </span>
              <p className="font-display text-2xl font-extrabold text-ink mt-2">
                {data.summary.confirmedBookings} / {data.summary.totalBookings}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Confirmed bookings out of total reservations
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                Attendance & Check-In
              </span>
              <p className="font-display text-2xl font-extrabold text-positive mt-2">
                {data.summary.attendanceRatePercent}%
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                {data.summary.checkedInTickets} checked in / {data.summary.issuedTickets}{" "}
                valid tickets issued
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                Platform Net Fee Revenue
              </span>
              <p className="font-display text-2xl font-extrabold text-ink mt-2">
                {formatNgn(data.summary.platformNetFeeRevenue ?? 0)}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Commission: {formatNgn(data.summary.platformCommissionRevenue ?? 0)} · Paystack:{" "}
                {formatNgn(data.summary.paystackFeeTotal ?? 0)}
              </span>
            </div>
          </div>

          {/* Daily Sales & Booking Trends */}
          <div className="card-v2 p-5 bg-paper space-y-4">
            <h2 className="font-display text-lg font-bold text-ink">
              Daily Ticket Sales & Booking Trends
            </h2>
            {data.dailySeries.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No booking activity in the selected window.
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.dailySeries.map((day) => {
                  const pct = Math.max(
                    4,
                    Math.round((day.grossVolume / maxDailyVolume) * 100)
                  );
                  return (
                    <div key={day.date} className="space-y-1 text-xs">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-mono font-semibold text-ink">
                          {day.date}
                        </span>
                        <span className="text-ink-muted">
                          {formatCount(day.confirmedBookings)}/{formatCount(day.totalBookings)} bookings ·{" "}
                          {formatCount(day.ticketsSold)} tickets ·{" "}
                          <strong className="text-ink">
                            {formatNgn(day.grossVolume)}
                          </strong>
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-paper-deep rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-amber"
                          style={{ width: `${day.grossVolume > 0 ? pct : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Payment & Booking Status Breakdowns */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="card-v2 p-5 bg-paper space-y-3">
              <h2 className="font-display text-lg font-bold text-ink">
                Payment Status Breakdown
              </h2>
              <div className="divide-y divide-line text-sm">
                {Object.entries(data.paymentStatusBreakdown).map(([status, row]) => (
                  <div key={status} className="py-2.5 flex justify-between items-center">
                    <div>
                      <span className="font-semibold text-ink">{status}</span>
                      <span className="text-xs text-ink-muted ml-2">
                        ({formatCount(row.count)} payments)
                      </span>
                    </div>
                    <span className="font-bold text-ink">
                      {formatNgn(row.totalAmount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card-v2 p-5 bg-paper space-y-3">
              <h2 className="font-display text-lg font-bold text-ink">
                Booking Status Breakdown
              </h2>
              <div className="divide-y divide-line text-sm">
                {Object.entries(data.bookingStatusBreakdown).map(([status, count]) => (
                  <div key={status} className="py-2.5 flex justify-between items-center">
                    <span className="font-semibold text-ink">{status}</span>
                    <span className="font-bold text-ink">{formatCount(count)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Event & Organizer Performance */}
          {(() => {
            const pagedEventPerf = paginateRows(
              data.eventPerformance,
              eventPerfPage,
              DEFAULT_TABLE_PAGE_SIZE
            );
            const pagedOrgPerf = paginateRows(
              data.organizerPerformance,
              orgPerfPage,
              DEFAULT_TABLE_PAGE_SIZE
            );
            return (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="card-v2 p-5 bg-paper space-y-3">
                  <h2 className="font-display text-lg font-bold text-ink">
                    Event Performance
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-line text-ink-muted uppercase">
                          <th className="py-2 pr-3">Event</th>
                          <th className="py-2 pr-3">Sold</th>
                          <th className="py-2 pr-3">Check-In</th>
                          <th className="py-2 text-right">Gross Volume</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {pagedEventPerf.items.map((ev) => (
                          <tr key={ev.eventId}>
                            <td className="py-2.5 pr-3">
                              <p className="font-semibold text-ink">{ev.title}</p>
                              <p className="text-ink-muted">{ev.organizerName}</p>
                            </td>
                            <td className="py-2.5 pr-3">
                              {formatCount(ev.ticketsSold)}
                            </td>
                            <td className="py-2.5 pr-3">
                              {formatCount(ev.ticketsCheckedIn)} (
                              {ev.attendanceRatePercent}%)
                            </td>
                            <td className="py-2.5 text-right font-bold text-ink">
                              {formatNgn(ev.grossVolume)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    page={pagedEventPerf.page}
                    totalPages={pagedEventPerf.totalPages}
                    total={pagedEventPerf.total}
                    pageSize={pagedEventPerf.pageSize}
                    onPageChange={setEventPerfPage}
                    itemLabel="events"
                    variant="inline"
                  />
                </div>

                <div className="card-v2 p-5 bg-paper space-y-3">
                  <h2 className="font-display text-lg font-bold text-ink">
                    Organizer Performance
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-line text-ink-muted uppercase">
                          <th className="py-2 pr-3">Organizer</th>
                          <th className="py-2 pr-3">Events</th>
                          <th className="py-2 pr-3">Tickets</th>
                          <th className="py-2 text-right">Gross Volume</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {pagedOrgPerf.items.map((org) => (
                          <tr key={org.organizerId}>
                            <td className="py-2.5 pr-3">
                              <p className="font-semibold text-ink">
                                {org.organizationName}
                              </p>
                              <p className="text-ink-muted">
                                {org.isSuspended
                                  ? "Suspended"
                                  : org.isVerified
                                  ? "Verified"
                                  : "Unverified"}
                              </p>
                            </td>
                            <td className="py-2.5 pr-3">
                              {formatCount(org.eventCount)}
                            </td>
                            <td className="py-2.5 pr-3">
                              {formatCount(org.ticketsSold)}
                            </td>
                            <td className="py-2.5 text-right font-bold text-ink">
                              {formatNgn(org.grossVolume)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    page={pagedOrgPerf.page}
                    totalPages={pagedOrgPerf.totalPages}
                    total={pagedOrgPerf.total}
                    pageSize={pagedOrgPerf.pageSize}
                    onPageChange={setOrgPerfPage}
                    itemLabel="organizers"
                    variant="inline"
                  />
                </div>
              </div>
            );
          })()}
        </>
      )}
    </AdminShell>
  );
}
