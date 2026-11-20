"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";
import {
  canUserManageEvents,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

interface PaymentAccountItem {
  id: string;
  provider: "PAYSTACK";
  providerAccountId: string;
  accountName: string | null;
  accountNumberLast4: string | null;
  bankName: string | null;
  currency: string;
  isVerified: boolean;
  isPayoutEligible: boolean;
  isDefault: boolean;
  providerVerification?: {
    checked: boolean;
    verified: boolean;
    message?: string;
  };
}

export default function OrganizerPaymentAccountsPage() {
  const { user, loading: authLoading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const [accounts, setAccounts] = useState<PaymentAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [provider, setProvider] = useState<"PAYSTACK">("PAYSTACK");
  const [providerAccountId, setProviderAccountId] = useState("");
  const [accountName, setAccountName] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumberLast4, setAccountNumberLast4] = useState("");
  const [isDefault, setIsDefault] = useState(true);
  const [verifyWithProvider, setVerifyWithProvider] = useState(true);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/organizer/payment-accounts", {
        credentials: "include",
      });
      if (res.status === 401) {
        window.location.href = "/login?redirect=/organizer/payment-accounts";
        return;
      }
      const json = await res.json();
      if (json.success) {
        setAccounts(json.data);
      } else {
        setError(json.error?.message || "Failed to load payment accounts.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      window.location.href = "/login?redirect=/organizer/payment-accounts";
      return;
    }
    if (!canManage) {
      setLoading(false);
      return;
    }
    void loadAccounts();
  }, [authLoading, user, canManage, loadAccounts]);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/organizer/payment-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          provider,
          providerAccountId: providerAccountId.trim(),
          ...(accountName.trim() ? { accountName: accountName.trim() } : {}),
          ...(bankName.trim() ? { bankName: bankName.trim() } : {}),
          ...(accountNumberLast4.trim()
            ? { accountNumberLast4: accountNumberLast4.trim() }
            : {}),
          currency: "NGN",
          isDefault,
          verifyWithProvider,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Unable to add payment account.");
        return;
      }
      setSuccessMsg(
        json.data?.providerVerification?.message ||
          "Payment account configuration saved."
      );
      setProviderAccountId("");
      setAccountName("");
      setBankName("");
      setAccountNumberLast4("");
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async (
    accountId: string,
    payload: { isDefault?: boolean; verifyWithProvider?: boolean }
  ) => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/organizer/payment-accounts/${accountId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Failed to update payment account.");
        return;
      }
      setSuccessMsg(
        json.data?.providerVerification?.message || "Payment account updated."
      );
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (accountId: string) => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/organizer/payment-accounts/${accountId}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Unable to remove payment account.");
        return;
      }
      setSuccessMsg("Payment account removed.");
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-12">
          <div className="card-v2 p-8 bg-paper animate-pulse h-40" />
        </main>
      </div>
    );
  }

  if (user && !canManage) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-16">
          <div className="max-w-lg mx-auto card-v2 p-8 bg-paper text-center space-y-4 border-critical/40">
            <span className="badge-v2 badge-v2--critical">403 Access Denied</span>
            <h1 className="font-display text-2xl font-bold text-ink">
              Organizer Access Required
            </h1>
            <p className="text-sm text-ink-muted">
              Payment account configuration is only available to event organizers
              and administrators.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              {user.role === "STAFF_SCANNER" ? (
                <Link href="/scanner" className="btn-v2 btn-v2--primary btn-v2--sm">
                  Go to QR Scanner
                </Link>
              ) : (
                <Link href="/events" className="btn-v2 btn-v2--primary btn-v2--sm">
                  Browse Events
                </Link>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />
      <main className="flex-1 v2-container py-8 sm:py-12 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
              Payment Accounts
            </h1>
            <p className="text-sm text-ink-muted mt-1">
              Manage your NGN Paystack subaccount configurations.
            </p>
          </div>
          <Link
            href="/organizer/dashboard"
            className="btn-v2 btn-v2--outline btn-v2--sm"
          >
            ← Dashboard
          </Link>
        </div>

        {error && (
          <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="p-4 rounded-sm bg-positive/10 border border-positive/30 text-sm text-positive">
            {successMsg}
          </div>
        )}

        <form
          onSubmit={handleAddAccount}
          className="card-v2 p-5 bg-paper space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-ink">
            Connect Payment Account
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                Provider
              </label>
              <select
                value={provider}
                onChange={(e) =>
                  setProvider(e.target.value as "PAYSTACK")
                }
                className="input-v2 w-full"
              >
                <option value="PAYSTACK">Paystack (NGN)</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                Subaccount Code / ID
              </label>
              <input
                type="text"
                value={providerAccountId}
                onChange={(e) => setProviderAccountId(e.target.value)}
                placeholder="ACCT_xxxx"
                className="input-v2 w-full"
                required
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                Account Name
              </label>
              <input
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="Business Settlement Account"
                className="input-v2 w-full"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                Bank Name
              </label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Access Bank"
                className="input-v2 w-full"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                Last 4 Digits
              </label>
              <input
                type="text"
                maxLength={4}
                value={accountNumberLast4}
                onChange={(e) => setAccountNumberLast4(e.target.value)}
                placeholder="1234"
                className="input-v2 w-full"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 text-xs text-ink">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              Set as default payment account
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={verifyWithProvider}
                onChange={(e) => setVerifyWithProvider(e.target.checked)}
              />
              Verify subaccount with payment provider
            </label>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="btn-v2 btn-v2--primary btn-v2--sm"
          >
            {busy ? "Connecting..." : "Save Payment Account"}
          </button>
        </form>

        <div className="card-v2 p-5 bg-paper space-y-3">
          <h2 className="font-display text-lg font-bold text-ink">
            Connected Accounts ({accounts.length})
          </h2>
          {loading ? (
            <div className="h-24 bg-paper-deep rounded-sm animate-pulse" />
          ) : accounts.length === 0 ? (
            <p className="text-sm text-ink-muted">
              No payment accounts configured yet.
            </p>
          ) : (
            <div className="divide-y divide-line">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-ink">{acc.provider}</span>
                      <span className="font-mono text-xs bg-paper-alt px-2 py-0.5 border border-line rounded-sm">
                        {acc.providerAccountId}
                      </span>
                      {acc.isDefault && (
                        <span className="badge-v2 badge-v2--notice">Default</span>
                      )}
                      {acc.isVerified ? (
                        <span className="badge-v2 badge-v2--positive">
                          Verified
                        </span>
                      ) : (
                        <span className="badge-v2 badge-v2--neutral">
                          Pending Verification
                        </span>
                      )}
                      {acc.isPayoutEligible ? (
                        <span className="badge-v2 badge-v2--positive">
                          Payout Eligible
                        </span>
                      ) : (
                        <span className="badge-v2 badge-v2--neutral">
                          Not Payout Eligible
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-muted mt-1">
                      {acc.accountName || "Unnamed Account"} ·{" "}
                      {acc.bankName || "Bank N/A"}{" "}
                      {acc.accountNumberLast4
                        ? `•••• ${acc.accountNumberLast4}`
                        : ""}{" "}
                      · {acc.currency}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    {!acc.isDefault && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleUpdate(acc.id, { isDefault: true })
                        }
                        className="btn-v2 btn-v2--outline btn-v2--sm"
                      >
                        Set Default
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleUpdate(acc.id, { verifyWithProvider: true })
                      }
                      className="btn-v2 btn-v2--outline btn-v2--sm"
                    >
                      Verify Status
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemove(acc.id)}
                      className="btn-v2 btn-v2--outline btn-v2--sm text-critical border-critical/40"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
