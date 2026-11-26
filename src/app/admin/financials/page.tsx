"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { useAuthSession } from "@/lib/auth/use-auth-session";

type FinancialTab =
  | "overview"
  | "payments"
  | "exceptions"
  | "journals"
  | "refunds"
  | "audit";

const VALID_TABS: readonly FinancialTab[] = [
  "overview",
  "payments",
  "exceptions",
  "journals",
  "refunds",
  "audit",
];

function parseTab(value: string | null): FinancialTab {
  if (value && (VALID_TABS as readonly string[]).includes(value)) {
    return value as FinancialTab;
  }
  return "overview";
}

function formatKobo(koboStr: string | undefined): string {
  const kobo = BigInt(koboStr || "0");
  const naira = Number(kobo) / 100;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(naira);
}

interface AdminFinancialOverview {
  summary: {
    grossCompletedKobo: string;
    totalCommissionKobo: string;
    totalPaystackFeesKobo: string;
    totalOrganizerProceedsKobo: string;
    exceptionCount: number;
    pendingRefundCount: number;
  };
  ledgerAccounts: Array<{
    id: string;
    code: string;
    name: string;
    accountType: string;
    balanceKobo: string;
  }>;
  payments: Array<{
    id: string;
    bookingReference: string;
    eventTitle: string;
    organizerName: string;
    status: string;
    reconciliationStatus: string;
    providerReference: string | null;
    amountKobo: string;
    platformCommissionKobo: string;
    paystackFeeKobo: string;
    organizerProceedsKobo: string;
    createdAt: string;
  }>;
  exceptions: Array<{
    id: string;
    bookingReference: string;
    eventTitle: string;
    status: string;
    reconciliationStatus: string;
    reconciliationNote: string | null;
    failureReason: string | null;
    issuanceError: string | null;
    amountKobo: string;
  }>;
  journalTransactions: Array<{
    id: string;
    transactionType: string;
    description: string;
    reversesTransactionId: string | null;
    createdAt: string;
    entries: Array<{
      id: string;
      direction: string;
      amountKobo: string;
      accountCode: string;
      accountName: string;
    }>;
  }>;
  refunds: Array<{
    id: string;
    bookingReference: string;
    eventTitle: string;
    organizerName: string;
    customerName: string | null;
    amountKobo: string;
    isPartial: boolean;
    status: string;
    reason: string;
    providerRefundReference: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    createdAt: string;
    user: { email: string; role: string } | null;
  }>;
}

function AdminFinancialsContent() {
  const { user, loading: authLoading } = useAuthSession();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");

  const [tab, setTab] = useState<FinancialTab>(() => parseTab(requestedTab));
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    "ALL" | "PENDING" | "COMPLETED" | "FAILED"
  >("ALL");

  useEffect(() => {
    setTab(parseTab(requestedTab));
  }, [requestedTab]);

  const handleTabChange = (nextTab: FinancialTab) => {
    setTab(nextTab);
    const params = new URLSearchParams(searchParams.toString());
    if (nextTab === "overview") {
      params.delete("tab");
    } else {
      params.set("tab", nextTab);
    }
    const query = params.toString();
    router.replace(query ? `/admin/financials?${query}` : "/admin/financials", {
      scroll: false,
    });
  };
  const [ledgerPage, setLedgerPage] = useState(1);
  const [paymentsPage, setPaymentsPage] = useState(1);
  const [exceptionsPage, setExceptionsPage] = useState(1);
  const [journalsPage, setJournalsPage] = useState(1);
  const [refundsPage, setRefundsPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [data, setData] = useState<AdminFinancialOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    type: "success" | "info" | "error";
    message: string;
  } | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/financials", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to load financials.");
      }
      setData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  const handleVerifyPayment = async (reference: string) => {
    setVerifyingRef(reference);
    setVerifyFeedback(null);
    try {
      const res = await fetch("/api/payments/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference, provider: "PAYSTACK" }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to verify payment with Paystack.");
      }
      const outcome = json.data?.outcome;
      if (outcome === "CONFIRMED_AND_ISSUED") {
        setVerifyFeedback({
          type: "success",
          message: `Payment ${reference} verified PAID on Paystack — booking confirmed and tickets issued.`,
        });
      } else if (outcome === "FAILED") {
        setVerifyFeedback({
          type: "info",
          message: `Payment ${reference} marked FAILED (${json.data?.failureReason || "abandoned/unpaid on Paystack"}) and reserved seats released.`,
        });
      } else {
        setVerifyFeedback({
          type: "info",
          message: `Payment ${reference} is still pending on Paystack (customer has not completed payment).`,
        });
      }
      await loadOverview();
    } catch (err) {
      setVerifyFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Verification error",
      });
    } finally {
      setVerifyingRef(null);
    }
  };

  const paymentCounts = useMemo(() => {
    const payments = data?.payments ?? [];
    return {
      all: payments.length,
      pending: payments.filter((p) => p.status === "PENDING").length,
      completed: payments.filter((p) => p.status === "COMPLETED").length,
      failed: payments.filter(
        (p) => p.status !== "PENDING" && p.status !== "COMPLETED"
      ).length,
    };
  }, [data]);

  const filteredPayments = useMemo(() => {
    const payments = data?.payments ?? [];
    if (paymentStatusFilter === "ALL") return payments;
    if (paymentStatusFilter === "FAILED") {
      return payments.filter(
        (p) => p.status !== "PENDING" && p.status !== "COMPLETED"
      );
    }
    return payments.filter((p) => p.status === paymentStatusFilter);
  }, [data, paymentStatusFilter]);

  useEffect(() => {
    setPaymentsPage(1);
  }, [paymentStatusFilter]);

  const pagedLedgerAccounts = paginateRows(
    data?.ledgerAccounts ?? [],
    ledgerPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
  const pagedPayments = paginateRows(
    filteredPayments,
    paymentsPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
  const pagedExceptions = paginateRows(
    data?.exceptions ?? [],
    exceptionsPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
  const pagedJournals = paginateRows(
    data?.journalTransactions ?? [],
    journalsPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
  const pagedRefunds = paginateRows(
    data?.refunds ?? [],
    refundsPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
  const pagedAuditLogs = paginateRows(
    data?.auditLogs ?? [],
    auditPage,
    DEFAULT_TABLE_PAGE_SIZE
  );

  useEffect(() => {
    if (!authLoading && isSuperAdmin) {
      void loadOverview();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, isSuperAdmin, loadOverview]);

  return (
    <AdminShell
      title="Platform Financial Management"
      description="Paystack payment monitoring, ledger accounts, reconciliation exceptions, double-entry journals, and refund approvals."
    >
      {!isSuperAdmin && !authLoading ? (
        <div className="p-5 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          Access denied: SUPER_ADMIN privileges required.
        </div>
      ) : (
        <div className="space-y-6">
          {error && (
            <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
              {error}
            </div>
          )}

          {/* Section & Filter Selectors */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-line pb-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3 w-full sm:w-auto">
              <div className="w-full sm:w-72">
                <label
                  htmlFor="financials-section-select"
                  className="block text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-1.5"
                >
                  Financial View
                </label>
                <div className="relative">
                  <select
                    id="financials-section-select"
                    value={tab}
                    onChange={(e) => handleTabChange(parseTab(e.target.value))}
                    className="field-v2 bg-paper pr-9 appearance-none cursor-pointer font-semibold text-ink"
                  >
                    <option value="overview">Ledger &amp; Summary</option>
                    <option value="payments">
                      Payments{data ? ` (${paymentCounts.all})` : ""}
                    </option>
                    <option value="exceptions">
                      Exceptions ({data?.summary.exceptionCount ?? 0})
                    </option>
                    <option value="journals">
                      Journal Entries
                      {data ? ` (${data.journalTransactions.length})` : ""}
                    </option>
                    <option value="refunds">
                      Refunds ({data?.summary.pendingRefundCount ?? 0} pending)
                    </option>
                    <option value="audit">
                      Financial Audit{data ? ` (${data.auditLogs.length})` : ""}
                    </option>
                  </select>
                  <svg
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </div>
              </div>

              {tab === "payments" && (
                <div className="w-full sm:w-52">
                  <label
                    htmlFor="payments-status-select"
                    className="block text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-1.5"
                  >
                    Payment Status
                  </label>
                  <div className="relative">
                    <select
                      id="payments-status-select"
                      value={paymentStatusFilter}
                      onChange={(e) =>
                        setPaymentStatusFilter(
                          e.target.value as
                            | "ALL"
                            | "PENDING"
                            | "COMPLETED"
                            | "FAILED"
                        )
                      }
                      className="field-v2 bg-paper pr-9 appearance-none cursor-pointer font-medium text-ink"
                    >
                      <option value="ALL">
                        All Statuses ({paymentCounts.all})
                      </option>
                      <option value="PENDING">
                        Pending ({paymentCounts.pending})
                      </option>
                      <option value="COMPLETED">
                        Completed ({paymentCounts.completed})
                      </option>
                      <option value="FAILED">
                        Failed / Other ({paymentCounts.failed})
                      </option>
                    </select>
                    <svg
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M19 9l-7 7-7-7"
                      />
                    </svg>
                  </div>
                </div>
              )}
            </div>
          </div>

          {loading || !data ? (
            <div className="h-40 card-v2 bg-paper animate-pulse" />
          ) : (
            <>
              {tab === "overview" && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="card-v2 p-4 bg-paper">
                      <div className="text-xs text-ink-muted">
                        Completed Volume
                      </div>
                      <div className="font-display text-xl font-bold text-ink mt-1">
                        {formatKobo(data.summary.grossCompletedKobo)}
                      </div>
                    </div>
                    <div className="card-v2 p-4 bg-paper">
                      <div className="text-xs text-ink-muted">
                        Platform Commission
                      </div>
                      <div className="font-display text-xl font-bold text-positive mt-1">
                        {formatKobo(data.summary.totalCommissionKobo)}
                      </div>
                    </div>
                    <div className="card-v2 p-4 bg-paper">
                      <div className="text-xs text-ink-muted">
                        Paystack Fees Recorded
                      </div>
                      <div className="font-display text-xl font-bold text-ink mt-1">
                        {formatKobo(data.summary.totalPaystackFeesKobo)}
                      </div>
                    </div>
                    <div className="card-v2 p-4 bg-paper">
                      <div className="text-xs text-ink-muted">
                        Organizer Proceeds
                      </div>
                      <div className="font-display text-xl font-bold text-ink mt-1">
                        {formatKobo(data.summary.totalOrganizerProceedsKobo)}
                      </div>
                    </div>
                  </div>

                  <div className="card-v2 p-5 bg-paper space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-display text-base font-bold text-ink">
                        Ledger Accounts ({data.ledgerAccounts.length})
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-line text-ink-muted uppercase">
                            <th className="py-2 pr-3">Code</th>
                            <th className="py-2 pr-3">Name</th>
                            <th className="py-2 pr-3">Type</th>
                            <th className="py-2 pr-3">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {pagedLedgerAccounts.items.map((a) => (
                            <tr key={a.id}>
                              <td className="py-2 pr-3 font-mono text-ink">
                                {a.code}
                              </td>
                              <td className="py-2 pr-3">{a.name}</td>
                              <td className="py-2 pr-3 font-semibold">
                                {a.accountType}
                              </td>
                              <td className="py-2 pr-3 font-bold text-ink">
                                {formatKobo(a.balanceKobo)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      page={pagedLedgerAccounts.page}
                      totalPages={pagedLedgerAccounts.totalPages}
                      total={pagedLedgerAccounts.total}
                      pageSize={pagedLedgerAccounts.pageSize}
                      onPageChange={setLedgerPage}
                      itemLabel="ledger accounts"
                      variant="inline"
                    />
                  </div>
                </div>
              )}

              {tab === "payments" && (
                <div className="space-y-4">
                  {verifyFeedback && (
                    <div
                      className={`p-3.5 rounded-sm border text-xs font-medium ${
                        verifyFeedback.type === "success"
                          ? "bg-positive-soft border-positive/30 text-positive"
                          : verifyFeedback.type === "error"
                          ? "bg-critical-soft border-critical/30 text-critical"
                          : "bg-notice-soft border-notice/30 text-notice"
                      }`}
                    >
                      {verifyFeedback.message}
                    </div>
                  )}
                  <div className="card-v2 p-5 bg-paper space-y-3">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-line text-ink-muted uppercase">
                            <th className="py-2 pr-3">Ref</th>
                            <th className="py-2 pr-3">Organizer / Event</th>
                            <th className="py-2 pr-3">Status</th>
                            <th className="py-2 pr-3">Gross</th>
                            <th className="py-2 pr-3">Commission</th>
                            <th className="py-2 pr-3">Paystack Fee</th>
                            <th className="py-2 pr-3">Recon</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {pagedPayments.items.length === 0 ? (
                            <tr>
                              <td
                                colSpan={7}
                                className="py-8 text-center text-ink-muted"
                              >
                                No payments match the selected status filter.
                              </td>
                            </tr>
                          ) : (
                            pagedPayments.items.map((p) => {
                              const ref = p.providerReference || p.bookingReference;
                              return (
                                <tr key={p.id}>
                                  <td className="py-2.5 pr-3 font-mono">{ref}</td>
                                  <td className="py-2.5 pr-3">
                                    <div className="font-semibold text-ink">
                                      {p.eventTitle}
                                    </div>
                                    <div className="text-ink-muted">
                                      {p.organizerName}
                                    </div>
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span
                                        className={`font-semibold ${
                                          p.status === "COMPLETED"
                                            ? "text-positive"
                                            : p.status === "PENDING"
                                            ? "text-notice"
                                            : "text-critical"
                                        }`}
                                      >
                                        {p.status}
                                      </span>
                                      {p.status === "PENDING" &&
                                        p.providerReference && (
                                          <button
                                            type="button"
                                            disabled={
                                              verifyingRef === p.providerReference
                                            }
                                            onClick={() =>
                                              void handleVerifyPayment(
                                                p.providerReference!
                                              )
                                            }
                                            className="btn-v2 btn-v2--primary py-1 px-2 text-[11px] disabled:opacity-50 whitespace-nowrap"
                                          >
                                            {verifyingRef === p.providerReference
                                              ? "Checking..."
                                              : "Verify Paystack"}
                                          </button>
                                        )}
                                    </div>
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    {formatKobo(p.amountKobo)}
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    {formatKobo(p.platformCommissionKobo)}
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    {formatKobo(p.paystackFeeKobo)}
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    {p.reconciliationStatus}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      page={pagedPayments.page}
                      totalPages={pagedPayments.totalPages}
                      total={pagedPayments.total}
                      pageSize={pagedPayments.pageSize}
                      onPageChange={setPaymentsPage}
                      itemLabel="payments"
                      variant="inline"
                    />
                  </div>
                </div>
              )}

              {tab === "exceptions" && (
                <div className="card-v2 p-5 bg-paper space-y-3">
                  <h2 className="font-display text-base font-bold text-ink">
                    Failed Payments & Reconciliation Exceptions
                  </h2>
                  {data.exceptions.length === 0 ? (
                    <p className="text-xs text-ink-muted">
                      No failed payments or reconciliation exceptions.
                    </p>
                  ) : (
                    <>
                      <div className="space-y-2">
                        {pagedExceptions.items.map((ex) => (
                          <div
                            key={ex.id}
                            className="p-3 rounded-sm border border-line bg-paper-alt text-xs space-y-1"
                          >
                            <div className="flex justify-between font-bold text-ink">
                              <span>
                                {ex.bookingReference} — {ex.eventTitle}
                              </span>
                              <span>
                                {ex.status} / {ex.reconciliationStatus} (
                                {formatKobo(ex.amountKobo)})
                              </span>
                            </div>
                            {(ex.reconciliationNote ||
                              ex.failureReason ||
                              ex.issuanceError) && (
                              <p className="text-ink-muted">
                                {ex.reconciliationNote ||
                                  ex.failureReason ||
                                  ex.issuanceError}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                      <TablePagination
                        page={pagedExceptions.page}
                        totalPages={pagedExceptions.totalPages}
                        total={pagedExceptions.total}
                        pageSize={pagedExceptions.pageSize}
                        onPageChange={setExceptionsPage}
                        itemLabel="exceptions"
                        variant="inline"
                      />
                    </>
                  )}
                </div>
              )}

              {tab === "journals" && (
                <div className="space-y-3">
                  {pagedJournals.items.map((tx) => (
                    <div
                      key={tx.id}
                      className="card-v2 p-4 bg-paper text-xs space-y-2"
                    >
                      <div className="flex justify-between font-bold text-ink">
                        <span>
                          {tx.transactionType} — {tx.description}
                        </span>
                        <span className="font-mono text-ink-muted">{tx.id}</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {tx.entries.map((e) => (
                          <div
                            key={e.id}
                            className="flex justify-between px-2 py-1 rounded-sm bg-paper-alt border border-line"
                          >
                            <span>
                              {e.direction} {e.accountCode}
                            </span>
                            <span className="font-bold">
                              {formatKobo(e.amountKobo)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  <TablePagination
                    page={pagedJournals.page}
                    totalPages={pagedJournals.totalPages}
                    total={pagedJournals.total}
                    pageSize={pagedJournals.pageSize}
                    onPageChange={setJournalsPage}
                    itemLabel="journal entries"
                    variant="card"
                  />
                </div>
              )}

              {tab === "refunds" && (
                <div className="space-y-3">
                  {error && (
                    <div className="p-3.5 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical font-medium">
                      {error}
                    </div>
                  )}
                  {pagedRefunds.items.map((r) => (
                    <div
                      key={r.id}
                      className="card-v2 p-4 bg-paper text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="font-bold text-ink">
                          {r.bookingReference} — {r.eventTitle} (
                          {formatKobo(r.amountKobo)} •{" "}
                          {r.isPartial ? "Partial" : "Full"})
                        </div>
                        <div className="text-ink-muted">
                          Status: <strong>{r.status}</strong> • Organizer:{" "}
                          {r.organizerName} • Reason: {r.reason}
                        </div>
                        {r.providerRefundReference && (
                          <div className="text-[11px] text-ink-muted mt-1 bg-paper-subtle p-2 rounded-sm border border-line">
                            <span className="font-mono font-medium text-ink">
                              Paystack Ref: #{r.providerRefundReference}
                            </span>{" "}
                            • Gateway Status:{" "}
                            <span
                              className={`font-semibold ${
                                r.status === "PROCESSING"
                                  ? "text-amber"
                                  : r.status === "COMPLETED"
                                  ? "text-positive"
                                  : "text-critical"
                              }`}
                            >
                              {r.status === "PROCESSING"
                                ? "Processing (Funds deducted; awaiting bank settlement)"
                                : r.status}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center">
                        <span className="badge-v2 badge-v2--neutral text-[11px]">
                          Historical Record (Refunds Disabled)
                        </span>
                      </div>
                    </div>
                  ))}
                  {data.refunds.length === 0 ? (
                    <div className="card-v2 p-6 bg-paper text-center text-xs text-ink-muted">
                      No historical refund records found. Active refunds are disabled on JMBTickets.
                    </div>
                  ) : (
                    <TablePagination
                      page={pagedRefunds.page}
                      totalPages={pagedRefunds.totalPages}
                      total={pagedRefunds.total}
                      pageSize={pagedRefunds.pageSize}
                      onPageChange={setRefundsPage}
                      itemLabel="refund records"
                      variant="card"
                    />
                  )}
                </div>
              )}

              {tab === "audit" && (
                <div className="card-v2 p-5 bg-paper space-y-3">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-line text-ink-muted uppercase">
                          <th className="py-2 pr-3">Action</th>
                          <th className="py-2 pr-3">Entity</th>
                          <th className="py-2 pr-3">Actor</th>
                          <th className="py-2 pr-3">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {pagedAuditLogs.items.map((log) => (
                          <tr key={log.id}>
                            <td className="py-2 pr-3 font-mono font-bold text-ink">
                              {log.action}
                            </td>
                            <td className="py-2 pr-3">
                              {log.entityType} {log.entityId || ""}
                            </td>
                            <td className="py-2 pr-3">
                              {log.user?.email || "System"}
                            </td>
                            <td className="py-2 pr-3 text-ink-muted">
                              {new Date(log.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    page={pagedAuditLogs.page}
                    totalPages={pagedAuditLogs.totalPages}
                    total={pagedAuditLogs.total}
                    pageSize={pagedAuditLogs.pageSize}
                    onPageChange={setAuditPage}
                    itemLabel="audit logs"
                    variant="inline"
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </AdminShell>
  );
}

export default function AdminFinancialsPage() {
  return (
    <Suspense
      fallback={
        <AdminShell
          title="Platform Financial Management"
          description="Paystack payment monitoring, ledger accounts, reconciliation exceptions, double-entry journals, and refund approvals."
        >
          <div className="h-40 card-v2 bg-paper animate-pulse" />
        </AdminShell>
      }
    >
      <AdminFinancialsContent />
    </Suspense>
  );
}
