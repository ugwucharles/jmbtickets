"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { useAuthSession } from "@/lib/auth/use-auth-session";
import { formatCount, formatEventDateTime } from "@/lib/format";

function formatKobo(koboStr: string | undefined): string {
  const kobo = BigInt(koboStr || "0");
  const naira = Number(kobo) / 100;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(naira);
}

interface EventSalesRow {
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

interface OrganizerFinancialsPayload {
  selectedEventId: string | null;
  totalTransactionCount: number;
  summary: {
    totalTicketsSold: number;
    completedOrders: number;
    grossBookingKobo: string;
    platformCommissionKobo: string;
    processingFeesKobo: string;
    organizerProceedsKobo: string;
    totalRefundedKobo: string;
    ledgerMemoBalanceKobo: string;
    completedPaymentCount: number;
    failedPaymentCount: number;
    pendingRefundCount: number;
  };
  salesByEvent: EventSalesRow[];
  settlementAccounts: Array<{
    id: string;
    providerAccountId: string;
    accountName: string | null;
    accountNumberLast4: string | null;
    bankName: string | null;
    isVerified: boolean;
    isPayoutEligible: boolean;
    isDefault: boolean;
  }>;
  transactions: Array<{
    id: string;
    bookingReference: string;
    eventTitle: string;
    customerName: string | null;
    status: string;
    providerReference: string | null;
    subaccountCode: string | null;
    ticketCount: number;
    amountKobo: string;
    platformCommissionKobo: string;
    paystackFeeKobo: string;
    organizerProceedsKobo: string;
    feePayer: string | null;
    verifiedAt: string | null;
    createdAt: string;
  }>;
  refunds: Array<{
    id: string;
    bookingReference: string;
    eventTitle: string;
    amountKobo: string;
    isPartial: boolean;
    status: string;
    reason: string;
    reviewNote: string | null;
    providerRefundReference: string | null;
    createdAt: string;
  }>;
}

function getStatusBadge(status: string) {
  switch (status) {
    case "PUBLISHED":
      return "badge-v2 badge-v2--positive";
    case "DRAFT":
      return "badge-v2 badge-v2--notice";
    case "CANCELLED":
    case "SUSPENDED":
      return "badge-v2 badge-v2--critical";
    default:
      return "badge-v2 badge-v2--neutral";
  }
}

function OrganizerFinancialsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedEventId = searchParams.get("eventId")?.trim() || "";

  const { user, loading: authLoading } = useAuthSession();
  const canManage =
    user?.role === "ORGANIZER" ||
    user?.role === "ADMIN" ||
    user?.role === "SUPER_ADMIN";

  const [data, setData] = useState<OrganizerFinancialsPayload | null>(null);
  const [eventsPage, setEventsPage] = useState(1);
  const [txPage, setTxPage] = useState(1);
  const [refundsPage, setRefundsPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = selectedEventId
        ? `/api/organizer/financials?eventId=${encodeURIComponent(selectedEventId)}`
        : "/api/organizer/financials";
      const res = await fetch(url, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Failed to load organizer financials."
        );
      }
      setData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [selectedEventId]);

  useEffect(() => {
    if (!authLoading && canManage) {
      void loadData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, canManage, loadData]);

  const handleSelectEvent = (nextEventId: string) => {
    setTxPage(1);
    setRefundsPage(1);
    if (nextEventId) {
      router.replace(`/organizer/financials?eventId=${encodeURIComponent(nextEventId)}`);
    } else {
      router.replace("/organizer/financials");
    }
  };

  const pagedSalesByEvent = paginateRows(
    data?.salesByEvent ?? [],
    eventsPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
  const pagedTransactions = paginateRows(
    data?.transactions ?? [],
    txPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
  const pagedRefunds = paginateRows(
    data?.refunds ?? [],
    refundsPage,
    DEFAULT_TABLE_PAGE_SIZE
  );

  const activeEventRow = selectedEventId
    ? data?.salesByEvent.find((e) => e.eventId === selectedEventId) ?? null
    : null;

  return (
    <OrganizerShell
      title="Transactions & Sales"
      description="All-time ticket sales, revenue breakdown per event, platform commissions, and Paystack settlement proceeds."
      actions={
        <Link
          href="/organizer/payment-accounts"
          className="btn-v2 btn-v2--primary btn-v2--sm"
        >
          Paystack Subaccounts
        </Link>
      }
    >
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-4 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 card-v2 bg-paper" />
            ))}
          </div>
          <div className="h-48 card-v2 bg-paper" />
        </div>
      ) : (
        data && (
          <div className="space-y-6">
            {/* Event Filter Bar */}
            {data.salesByEvent.length > 0 && (
              <div className="card-v2 p-4 bg-paper flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-ink-soft">
                  Showing all-time totals for:{" "}
                  <strong className="text-ink">
                    {activeEventRow ? activeEventRow.title : "All Events"}
                  </strong>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Filter transactions by event"
                    value={selectedEventId}
                    onChange={(e) => handleSelectEvent(e.target.value)}
                    className="field-v2 bg-paper text-xs py-1.5 min-w-[220px]"
                  >
                    <option value="">All Events ({data.salesByEvent.length})</option>
                    {data.salesByEvent.map((ev) => (
                      <option key={ev.eventId} value={ev.eventId}>
                        {ev.title} ({formatCount(ev.ticketsSold)} sold)
                      </option>
                    ))}
                  </select>
                  {selectedEventId && (
                    <button
                      type="button"
                      onClick={() => handleSelectEvent("")}
                      className="btn-v2 btn-v2--ghost btn-v2--sm"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Summary Metrics (All-Time — No 100-Payment Cap) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="card-v2 p-4 bg-paper">
                <div className="text-xs text-ink-muted">Total Tickets Sold</div>
                <div className="font-display text-2xl font-bold text-ink mt-1">
                  {formatCount(data.summary.totalTicketsSold)}
                </div>
                <div className="text-[11px] text-ink-muted mt-1">
                  {formatCount(data.summary.completedOrders)} order(s) •{" "}
                  {formatCount(data.summary.failedPaymentCount)} failed
                </div>
              </div>

              <div className="card-v2 p-4 bg-paper">
                <div className="text-xs text-ink-muted">Total Sold (Gross)</div>
                <div className="font-display text-2xl font-bold text-ink mt-1">
                  {formatKobo(data.summary.grossBookingKobo)}
                </div>
                <div className="text-[11px] text-ink-muted mt-1">
                  Commission: {formatKobo(data.summary.platformCommissionKobo)}
                </div>
              </div>

              <div className="card-v2 p-4 bg-paper">
                <div className="text-xs text-ink-muted">Your Proceeds (Net)</div>
                <div className="font-display text-2xl font-bold text-positive mt-1">
                  {formatKobo(data.summary.organizerProceedsKobo)}
                </div>
                <div className="text-[11px] text-ink-muted mt-1">
                  Direct Paystack split earnings
                </div>
              </div>

              <div className="card-v2 p-4 bg-paper">
                <div className="text-xs text-ink-muted">
                  Gateway Fees & Refunds
                </div>
                <div className="font-display text-xl font-bold text-ink mt-1">
                  {formatKobo(data.summary.processingFeesKobo)}
                </div>
                <div className="text-[11px] text-ink-muted mt-1">
                  Refunded: {formatKobo(data.summary.totalRefundedKobo)}
                </div>
              </div>
            </div>

            {/* Per-Event Sales Breakdown */}
            <div className="card-v2 p-5 bg-paper space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-ink">
                    Sales Breakdown by Event ({data.salesByEvent.length})
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Exact all-time tickets sold and amount sold for every event.
                  </p>
                </div>
                {selectedEventId && (
                  <button
                    type="button"
                    onClick={() => handleSelectEvent("")}
                    className="text-xs font-semibold text-accent hover:underline self-start sm:self-center"
                  >
                    Show all events
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line text-ink-muted uppercase tracking-wider">
                      <th className="py-2.5 pr-3">Event</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 pr-3 text-right">Tickets Sold</th>
                      <th className="py-2.5 pr-3 text-right">Orders</th>
                      <th className="py-2.5 pr-3 text-right">Total Sold</th>
                      <th className="py-2.5 pr-3 text-right">Commission</th>
                      <th className="py-2.5 pr-3 text-right">Your Proceeds</th>
                      <th className="py-2.5 text-right">Filter</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pagedSalesByEvent.items.map((ev) => {
                      const isSelected = selectedEventId === ev.eventId;
                      return (
                        <tr
                          key={ev.eventId}
                          className={
                            isSelected ? "bg-amber-tint/70" : "hover:bg-paper-alt"
                          }
                        >
                          <td className="py-3 pr-3">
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
                          <td className="py-3 pr-3">
                            <span className={getStatusBadge(ev.status)}>
                              {ev.status}
                            </span>
                          </td>
                          <td className="py-3 pr-3 text-right font-bold text-ink">
                            {formatCount(ev.ticketsSold)}
                            {ev.totalCapacity > 0 && (
                              <span className="font-normal text-ink-muted">
                                {" "}
                                / {formatCount(ev.totalCapacity)}
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-3 text-right text-ink-soft">
                            {formatCount(ev.completedOrders)}
                          </td>
                          <td className="py-3 pr-3 text-right font-semibold text-ink">
                            {formatKobo(ev.grossSalesKobo)}
                          </td>
                          <td className="py-3 pr-3 text-right text-ink-muted">
                            {formatKobo(ev.platformCommissionKobo)}
                          </td>
                          <td className="py-3 pr-3 text-right font-bold text-positive">
                            {formatKobo(ev.organizerProceedsKobo)}
                          </td>
                          <td className="py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                handleSelectEvent(isSelected ? "" : ev.eventId)
                              }
                              className="text-xs font-semibold text-accent hover:underline"
                            >
                              {isSelected ? "Showing" : "Filter"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {data.salesByEvent.length === 0 && (
                      <tr>
                        <td
                          colSpan={8}
                          className="py-6 text-center text-ink-muted"
                        >
                          No events created yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                page={pagedSalesByEvent.page}
                totalPages={pagedSalesByEvent.totalPages}
                total={pagedSalesByEvent.total}
                pageSize={pagedSalesByEvent.pageSize}
                onPageChange={setEventsPage}
                itemLabel="events"
                variant="inline"
              />
            </div>

            {/* Settlement Subaccounts */}
            <div className="card-v2 p-5 bg-paper space-y-3">
              <h2 className="font-display text-base font-bold text-ink">
                Paystack Settlement Subaccounts
              </h2>
              {data.settlementAccounts.length === 0 ? (
                <p className="text-xs text-ink-muted">
                  No verified Paystack subaccount configured yet.{" "}
                  <Link
                    href="/organizer/payment-accounts"
                    className="underline text-ink"
                  >
                    Connect one now
                  </Link>
                  .
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {data.settlementAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="p-3 rounded-sm border border-line bg-paper-alt text-xs flex items-center justify-between"
                    >
                      <div>
                        <div className="font-bold text-ink">
                          {acc.accountName || acc.providerAccountId}
                        </div>
                        <div className="text-ink-muted">
                          {acc.bankName || "Bank"} ••••{" "}
                          {acc.accountNumberLast4 || "----"} (
                          {acc.providerAccountId})
                        </div>
                      </div>
                      <span
                        className={`badge-v2 ${
                          acc.isVerified
                            ? "badge-v2--positive"
                            : "badge-v2--amber"
                        }`}
                      >
                        {acc.isVerified ? "Verified" : "Unverified"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Transactions Table */}
            <div className="card-v2 p-5 bg-paper space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-display text-base font-bold text-ink">
                  Transaction History ({formatCount(data.totalTransactionCount)})
                </h2>
                {data.totalTransactionCount > data.transactions.length && (
                  <span className="text-xs text-ink-muted">
                    Showing latest {formatCount(data.transactions.length)} of{" "}
                    {formatCount(data.totalTransactionCount)} (summary totals include all-time sales)
                  </span>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line text-ink-muted uppercase tracking-wider">
                      <th className="py-2 pr-3">Booking</th>
                      <th className="py-2 pr-3">Event</th>
                      <th className="py-2 pr-3 text-right">Tickets</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3 text-right">Gross</th>
                      <th className="py-2 pr-3 text-right">Commission</th>
                      <th className="py-2 pr-3 text-right">Paystack Fee</th>
                      <th className="py-2 text-right">Your Proceeds</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pagedTransactions.items.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 pr-3 font-mono text-ink">
                          {t.bookingReference}
                        </td>
                        <td className="py-2.5 pr-3 text-ink">{t.eventTitle}</td>
                        <td className="py-2.5 pr-3 text-right text-ink">
                          {formatCount(t.ticketCount)}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold">{t.status}</td>
                        <td className="py-2.5 pr-3 text-right">
                          {formatKobo(t.amountKobo)}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {formatKobo(t.platformCommissionKobo)}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {formatKobo(t.paystackFeeKobo)}
                        </td>
                        <td className="py-2.5 text-right font-bold text-positive">
                          {formatKobo(t.organizerProceedsKobo)}
                        </td>
                      </tr>
                    ))}
                    {data.transactions.length === 0 && (
                      <tr>
                        <td
                          colSpan={8}
                          className="py-6 text-center text-ink-muted"
                        >
                          No payment transactions recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                page={pagedTransactions.page}
                totalPages={pagedTransactions.totalPages}
                total={pagedTransactions.total}
                pageSize={pagedTransactions.pageSize}
                onPageChange={setTxPage}
                itemLabel="transactions"
                variant="inline"
              />
            </div>

            {/* Historical Refunds Table (only show if any historical refund records exist) */}
            {data.refunds.length > 0 && (
              <div className="card-v2 p-5 bg-paper space-y-3">
                <h2 className="font-display text-base font-bold text-ink">
                  Historical Refund Records ({data.refunds.length})
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-line text-ink-muted uppercase tracking-wider">
                        <th className="py-2 pr-3">Booking</th>
                        <th className="py-2 pr-3">Event</th>
                        <th className="py-2 pr-3">Amount</th>
                        <th className="py-2 pr-3">Type</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {pagedRefunds.items.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2.5 pr-3 font-mono text-ink">
                            {r.bookingReference}
                          </td>
                          <td className="py-2.5 pr-3">{r.eventTitle}</td>
                          <td className="py-2.5 pr-3 font-bold">
                            {formatKobo(r.amountKobo)}
                          </td>
                          <td className="py-2.5 pr-3">
                            {r.isPartial ? "Partial" : "Full"}
                          </td>
                          <td className="py-2.5 pr-3 font-semibold">
                            {r.status}
                          </td>
                          <td className="py-2.5 pr-3 text-ink-muted">
                            {r.reason}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  page={pagedRefunds.page}
                  totalPages={pagedRefunds.totalPages}
                  total={pagedRefunds.total}
                  pageSize={pagedRefunds.pageSize}
                  onPageChange={setRefundsPage}
                  itemLabel="refund records"
                  variant="inline"
                />
              </div>
            )}
          </div>
        )
      )}
    </OrganizerShell>
  );
}

export default function OrganizerFinancialsPage() {
  return (
    <Suspense
      fallback={
        <OrganizerShell
          title="Transactions & Sales"
          description="Loading organizer sales and transactions..."
        >
          <div className="h-40 card-v2 bg-paper animate-pulse" />
        </OrganizerShell>
      }
    >
      <OrganizerFinancialsContent />
    </Suspense>
  );
}
