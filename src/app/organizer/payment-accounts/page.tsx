"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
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
}

interface NigerianBank {
  name: string;
  code: string;
  slug: string;
}

interface ResolvedAccount {
  accountNumber: string;
  accountName: string;
  bankCode: string;
  bankName: string;
}

export default function OrganizerPaymentAccountsPage() {
  const { user, loading: authLoading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const [accounts, setAccounts] = useState<PaymentAccountItem[]>([]);
  const [accountSearch, setAccountSearch] = useState("");
  const [accountsPage, setAccountsPage] = useState(1);
  const [banks, setBanks] = useState<NigerianBank[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Bank verification wizard state
  const [selectedBankCode, setSelectedBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [resolved, setResolved] = useState<ResolvedAccount | null>(null);
  const [isDefault, setIsDefault] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [accRes, banksRes] = await Promise.all([
        fetch("/api/organizer/payment-accounts", { credentials: "include" }),
        fetch("/api/organizer/bank-accounts/banks", { credentials: "include" }),
      ]);

      if (accRes.status === 401) {
        window.location.href = "/login?redirect=/organizer/payment-accounts";
        return;
      }

      const accJson = await accRes.json();
      if (accJson.success) {
        setAccounts(accJson.data);
      } else {
        setError(accJson.error?.message || "Failed to load payment accounts.");
      }

      if (banksRes.ok) {
        const banksJson = await banksRes.json();
        if (banksJson.success && Array.isArray(banksJson.data?.banks)) {
          setBanks(banksJson.data.banks);
        }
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
    void loadData();
  }, [authLoading, user, canManage, loadData]);

  const handleVerifyAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setResolved(null);

    const bank = banks.find((b) => b.code === selectedBankCode);
    if (!bank) {
      setError("Please select a Nigerian bank.");
      return;
    }

    const cleanedAcct = accountNumber.replace(/\D/g, "");
    if (!/^\d{10}$/.test(cleanedAcct)) {
      setError("Account number must be exactly 10 digits.");
      return;
    }

    setResolving(true);
    try {
      const res = await fetch("/api/organizer/bank-accounts/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          bankCode: bank.code,
          accountNumber: cleanedAcct,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Unable to verify bank account with Paystack."
        );
      }

      setResolved({
        accountNumber: json.data.accountNumber,
        accountName: json.data.accountName,
        bankCode: bank.code,
        bankName: bank.name,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Bank account verification failed."
      );
    } finally {
      setResolving(false);
    }
  };

  const handleConfirmAccount = async () => {
    if (!resolved) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await fetch("/api/organizer/bank-accounts/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          bankCode: resolved.bankCode,
          bankName: resolved.bankName,
          accountNumber: resolved.accountNumber,
          accountName: resolved.accountName,
          isDefault,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Failed to link bank account."
        );
      }

      setSuccessMsg(
        `Bank account verified and linked (${resolved.accountName} — ${resolved.bankName}).`
      );
      setResolved(null);
      setSelectedBankCode("");
      setAccountNumber("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save account.");
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async (
    accountId: string,
    payload: Record<string, unknown>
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
        setError(json.error?.message || "Failed to update account.");
        return;
      }
      setSuccessMsg("Payment account updated.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (accountId: string) => {
    if (!confirm("Remove this payout bank account?")) return;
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
        setError(json.error?.message || "Failed to remove account.");
        return;
      }
      setSuccessMsg("Payment account removed.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const bankOptions = useMemo(
    () =>
      banks.map((bank) => ({
        value: bank.code,
        label: bank.name,
        keywords: `${bank.name} ${bank.slug} ${bank.code}`,
      })),
    [banks]
  );

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((acc) =>
      [
        acc.accountName ?? "",
        acc.bankName ?? "",
        acc.accountNumberLast4 ?? "",
        acc.providerAccountId ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [accounts, accountSearch]);

  return (
    <OrganizerShell
      title="Payout Bank Accounts"
      description="Verify your Nigerian bank account to receive ticket sales payouts automatically via Paystack."
    >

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

        {/* Step-by-step Nigerian Bank Account Verification */}
        <div className="card-v2 p-6 bg-paper space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              Add Nigerian Bank Account
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Select your bank and enter your 10-digit NUBAN account number. We will verify the account holder name via Paystack before linking.
            </p>
          </div>

          <form onSubmit={handleVerifyAccount} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="bankSelect"
                  className="text-xs font-semibold text-ink block mb-1"
                >
                  1. Select Nigerian Bank *
                </label>
                <SearchableSelect
                  id="bankSelect"
                  value={selectedBankCode}
                  onChange={(nextCode) => {
                    setSelectedBankCode(nextCode);
                    setResolved(null);
                  }}
                  options={bankOptions}
                  loading={loading && banks.length === 0}
                  loadingText="Loading Nigerian banks..."
                  placeholder="Search or choose bank (e.g. OPay, GTBank, Access)..."
                  searchPlaceholder="Type bank name (e.g. OPay, Moniepoint, Kuda, GTBank)..."
                  emptyMessage="No Nigerian banks matched your search."
                  itemNoun="banks"
                />
              </div>

              <div>
                <label
                  htmlFor="accountNumberInput"
                  className="text-xs font-semibold text-ink block mb-1"
                >
                  2. Account Number (10 digits) *
                </label>
                <input
                  id="accountNumberInput"
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  value={accountNumber}
                  onChange={(e) => {
                    setAccountNumber(e.target.value.replace(/\D/g, ""));
                    setResolved(null);
                  }}
                  placeholder="0123456789"
                  className="input-v2 w-full font-mono"
                  required
                />
              </div>
            </div>

            {!resolved && (
              <button
                type="submit"
                disabled={resolving || !selectedBankCode || accountNumber.length !== 10}
                className="btn-v2 btn-v2--ink btn-v2--sm"
              >
                {resolving ? "Verifying with Paystack..." : "Verify Account"}
              </button>
            )}
          </form>

          {/* Account Holder Confirmation Box */}
          {resolved && (
            <div className="p-4 rounded-sm bg-positive/10 border border-positive/30 space-y-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-positive uppercase tracking-wider">
                  Account Holder Verified
                </p>
                <p className="font-display text-lg font-bold text-ink">
                  {resolved.accountName}
                </p>
                <p className="text-xs text-ink-soft">
                  {resolved.bankName} · •••• {resolved.accountNumber.slice(-4)} (NGN)
                </p>
              </div>

              <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                />
                Set as default payout account for my events
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmAccount()}
                  className="btn-v2 btn-v2--primary btn-v2--sm"
                >
                  {busy ? "Linking Account..." : "Confirm & Link Bank Account"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setResolved(null)}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Change Details
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Connected Accounts List */}
        <div className="card-v2 p-5 bg-paper space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-ink">
              Connected Payout Accounts ({accounts.length})
            </h2>
            {accounts.length > 0 && (
              <div className="w-full sm:w-72">
                <input
                  type="search"
                  value={accountSearch}
                  onChange={(e) => {
                    setAccountSearch(e.target.value);
                    setAccountsPage(1);
                  }}
                  placeholder="Search saved bank, name, or last 4 digits..."
                  aria-label="Search connected payout accounts"
                  className="input-v2 w-full text-xs py-2"
                />
              </div>
            )}
          </div>
          {loading ? (
            <div className="h-24 bg-paper-deep rounded-sm animate-pulse" />
          ) : accounts.length === 0 ? (
            <p className="text-sm text-ink-muted">
              No bank accounts linked yet. Verify your Nigerian bank account above to get started.
            </p>
          ) : filteredAccounts.length === 0 ? (
            <p className="text-sm text-ink-muted">
              No connected payout accounts match &ldquo;{accountSearch}&rdquo;.
            </p>
          ) : (
            (() => {
              const pagedAccounts = paginateRows(
                filteredAccounts,
                accountsPage,
                DEFAULT_TABLE_PAGE_SIZE
              );
              return (
                <>
                  <div className="divide-y divide-line">
                    {pagedAccounts.items.map((acc) => (
                      <div
                        key={acc.id}
                        className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-sm"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-ink">
                              {acc.accountName || "Verified Account"}
                            </span>
                            {acc.isDefault && (
                              <span className="badge-v2 badge-v2--notice">
                                Default
                              </span>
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
                            {acc.isPayoutEligible && (
                              <span className="badge-v2 badge-v2--positive">
                                Payout Ready
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-ink-muted mt-1">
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
                              void handleUpdate(acc.id, {
                                verifyWithProvider: true,
                              })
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
                  <TablePagination
                    page={pagedAccounts.page}
                    totalPages={pagedAccounts.totalPages}
                    total={pagedAccounts.total}
                    pageSize={pagedAccounts.pageSize}
                    onPageChange={setAccountsPage}
                    itemLabel="payout accounts"
                    variant="inline"
                  />
                </>
              );
            })()
          )}
        </div>
    </OrganizerShell>
  );
}
