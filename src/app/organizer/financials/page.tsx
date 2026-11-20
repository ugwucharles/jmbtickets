"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";
import { useAuthSession } from "@/lib/auth/use-auth-session";

function formatKobo(koboStr: string | undefined): string {
  const kobo = BigInt(koboStr || "0");
  const naira = Number(kobo) / 100;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(naira);
}

interface OrganizerFinancialsPayload {
  summary: {
    totalTicketsSold: number;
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

export default function OrganizerFinancialsPage() {
  const { user, loading: authLoading } = useAuthSession();
  const canManage =
    user?.role === "ORGANIZER" ||
    user?.role === "ADMIN" ||
    user?.role === "SUPER_ADMIN";

  const [data, setData] = useState<OrganizerFinancialsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/organizer/financials", {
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
  }, []);

  useEffect(() => {
    if (!authLoading && canManage) {
      void loadData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, canManage, loadData]);

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-10">
          <div className="h-40 card-v2 bg-paper animate-pulse" />
        </main>
      </div>
    );
  }

  if (!user || !canManage) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-12">
          <div className="card-v2 p-8 bg-paper text-center">
            <h1 className="font-display text-xl font-bold text-ink">
              Organizer Access Required
            </h1>
            <p className="text-sm text-ink-muted mt-2">
              Please sign in with an organizer account to view financials.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />
      <main className="flex-1 v2-container py-8 sm:py-12 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
              Organizer Financials
            </h1>
            <p className="text-sm text-ink-muted mt-1">
              Track ticket sales, platform commissions, Paystack processing fees, organizer proceeds, and refunds.
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href="/organizer/payment-accounts"
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              Paystack Subaccounts
            </Link>
            <Link
              href="/organizer/dashboard"
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              ← Dashboard
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}

        {data && (
          <>
            {/* Summary Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="card-v2 p-4 bg-paper">
                <div className="text-xs text-ink-muted">Total Tickets Sold</div>
                <div className="font-display text-2xl font-bold text-ink mt-1">
                  {data.summary.totalTicketsSold}
                </div>
                <div className="text-[11px] text-ink-muted mt-1">
                  {data.summary.completedPaymentCount} completed /{" "}
                  {data.summary.failedPaymentCount} failed
                </div>
              </div>

              <div className="card-v2 p-4 bg-paper">
                <div className="text-xs text-ink-muted">Gross Bookings</div>
                <div className="font-display text-2xl font-bold text-ink mt-1">
                  {formatKobo(data.summary.grossBookingKobo)}
                </div>
                <div className="text-[11px] text-ink-muted mt-1">
                  Commission: {formatKobo(data.summary.platformCommissionKobo)}
                </div>
              </div>

              <div className="card-v2 p-4 bg-paper">
                <div className="text-xs text-ink-muted">Organizer Proceeds</div>
                <div className="font-display text-2xl font-bold text-positive mt-1">
                  {formatKobo(data.summary.organizerProceedsKobo)}
                </div>
                <div className="text-[11px] text-ink-muted mt-1">
                  Ledger Memo: {formatKobo(data.summary.ledgerMemoBalanceKobo)}
                </div>
              </div>

              <div className="card-v2 p-4 bg-paper">
                <div className="text-xs text-ink-muted">
                  Paystack Fees & Refunds
                </div>
                <div className="font-display text-xl font-bold text-ink mt-1">
                  {formatKobo(data.summary.totalRefundedKobo)} refunded
                </div>
                <div className="text-[11px] text-ink-muted mt-1">
                  Gateway Fees: {formatKobo(data.summary.processingFeesKobo)} •{" "}
                  {data.summary.pendingRefundCount} active refund(s)
                </div>
              </div>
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
              <h2 className="font-display text-base font-bold text-ink">
                Transaction History ({data.transactions.length})
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line text-ink-muted uppercase tracking-wider">
                      <th className="py-2 pr-3">Booking</th>
                      <th className="py-2 pr-3">Event</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Gross</th>
                      <th className="py-2 pr-3">Commission</th>
                      <th className="py-2 pr-3">Paystack Fee</th>
                      <th className="py-2 pr-3">Your Proceeds</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.transactions.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 pr-3 font-mono text-ink">
                          {t.bookingReference}
                        </td>
                        <td className="py-2.5 pr-3 text-ink">{t.eventTitle}</td>
                        <td className="py-2.5 pr-3 font-semibold">{t.status}</td>
                        <td className="py-2.5 pr-3">
                          {formatKobo(t.amountKobo)}
                        </td>
                        <td className="py-2.5 pr-3">
                          {formatKobo(t.platformCommissionKobo)}
                        </td>
                        <td className="py-2.5 pr-3">
                          {formatKobo(t.paystackFeeKobo)}
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-positive">
                          {formatKobo(t.organizerProceedsKobo)}
                        </td>
                      </tr>
                    ))}
                    {data.transactions.length === 0 && (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-6 text-center text-ink-muted"
                        >
                          No payment transactions recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Refunds Table */}
            <div className="card-v2 p-5 bg-paper space-y-3">
              <h2 className="font-display text-base font-bold text-ink">
                Refund History ({data.refunds.length})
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
                    {data.refunds.map((r) => (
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
                        <td className="py-2.5 pr-3 font-semibold">{r.status}</td>
                        <td className="py-2.5 pr-3 text-ink-muted">
                          {r.reason}
                        </td>
                      </tr>
                    ))}
                    {data.refunds.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-6 text-center text-ink-muted"
                        >
                          No refunds recorded.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
