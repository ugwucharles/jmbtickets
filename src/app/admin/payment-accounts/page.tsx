"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell } from "@/components/admin/admin-shell";
import { AdminAddSubaccountModal } from "@/components/admin/admin-add-subaccount-modal";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";

interface AdminPaymentAccountItem {
  id: string;
  organizerId: string;
  provider: string;
  providerAccountId: string;
  accountName: string | null;
  accountNumberLast4: string | null;
  bankName: string | null;
  currency: string;
  isVerified: boolean;
  isPayoutEligible: boolean;
  isDefault: boolean;
  organizer?: {
    id: string;
    organizationName: string;
    slug: string;
    isVerified: boolean;
    isSuspended: boolean;
  };
}

export default function AdminPaymentAccountsPage() {
  const [accounts, setAccounts] = useState<AdminPaymentAccountItem[]>([]);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [changingAccount, setChangingAccount] =
    useState<AdminPaymentAccountItem | null>(null);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (providerFilter) params.set("provider", providerFilter);

      const res = await fetch(`/api/admin/payment-accounts?${params.toString()}`, {
        credentials: "include",
      });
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
  }, [search, providerFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, providerFilter]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const pagedAccounts = paginateRows(accounts, page, DEFAULT_TABLE_PAGE_SIZE);
  const modalOpen = addModalOpen || Boolean(changingAccount);

  return (
    <AdminShell
      title="Payment Accounts Inspection"
      description={
        <div className="space-y-1.5">
          <p>
            Inspect and provision organizer Paystack subaccounts without exposing
            gateway secret credentials.
          </p>
          <button
            type="button"
            onClick={() => {
              setChangingAccount(null);
              setAddModalOpen(true);
            }}
            className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
          >
            + Add Organizer Subaccount
          </button>
        </div>
      }
    >
      {feedback && (
        <div className="p-4 rounded-sm bg-positive/10 border border-positive/30 text-sm text-positive flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void loadAccounts();
        }}
        className="card-v2 p-4 bg-paper grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search organizer, bank, or subaccount code..."
          className="input-v2 sm:col-span-2"
        />
        <select
          value={providerFilter}
          onChange={(e) => setProviderFilter(e.target.value)}
          className="input-v2"
          aria-label="Filter by payment provider"
        >
          <option value="">All Providers</option>
          <option value="PAYSTACK">Paystack</option>
        </select>
      </form>

      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-paper-deep rounded-sm border border-line" />
          ))}
        </div>
      ) : accounts.length === 0 ? (
        <div className="card-v2 p-10 text-center text-sm text-ink-muted">
          No organizer payment accounts found.
        </div>
      ) : (
        <div className="space-y-3">
          {pagedAccounts.items.map((acc) => (
            <div
              key={acc.id}
              className="card-v2 p-5 bg-paper flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-ink">{acc.provider}</span>
                  <span className="font-mono text-xs px-2 py-0.5 bg-paper-alt border border-line rounded-sm">
                    {acc.providerAccountId}
                  </span>
                  {acc.isDefault && (
                    <span className="badge-v2 badge-v2--notice">Default</span>
                  )}
                  {acc.isVerified ? (
                    <span className="badge-v2 badge-v2--positive">Verified</span>
                  ) : (
                    <span className="badge-v2 badge-v2--neutral">Unverified</span>
                  )}
                  {acc.isPayoutEligible && (
                    <span className="badge-v2 badge-v2--positive">
                      Payout Eligible
                    </span>
                  )}
                </div>
                <p className="text-xs text-ink-muted">
                  Organizer:{" "}
                  {acc.organizer ? (
                    <Link
                      href={`/admin/organizers/${acc.organizer.id}`}
                      className="font-semibold text-ink hover:underline"
                    >
                      {acc.organizer.organizationName}
                    </Link>
                  ) : (
                    acc.organizerId
                  )}{" "}
                  · {acc.accountName || "Unnamed"} · {acc.bankName || "Bank N/A"}{" "}
                  {acc.accountNumberLast4 ? `•••• ${acc.accountNumberLast4}` : ""} ·{" "}
                  {acc.currency}
                </p>
              </div>

              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setAddModalOpen(false);
                    setChangingAccount(acc);
                  }}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Change
                </button>
              </div>
            </div>
          ))}
          <TablePagination
            page={pagedAccounts.page}
            totalPages={pagedAccounts.totalPages}
            total={pagedAccounts.total}
            pageSize={pagedAccounts.pageSize}
            onPageChange={setPage}
            itemLabel="payment accounts"
            variant="card"
          />
        </div>
      )}

      <AdminAddSubaccountModal
        open={modalOpen}
        onClose={() => {
          setAddModalOpen(false);
          setChangingAccount(null);
        }}
        lockedOrganizer={
          changingAccount
            ? {
                id: changingAccount.organizerId,
                organizationName:
                  changingAccount.organizer?.organizationName ||
                  changingAccount.organizerId,
              }
            : undefined
        }
        replacingAccount={
          changingAccount
            ? {
                id: changingAccount.id,
                providerAccountId: changingAccount.providerAccountId,
                accountName: changingAccount.accountName,
                bankName: changingAccount.bankName,
                accountNumberLast4: changingAccount.accountNumberLast4,
              }
            : undefined
        }
        onCreated={(created) => {
          const verb = changingAccount ? "updated" : "added";
          setFeedback(
            `Paystack subaccount ${created.providerAccountId} (${created.bankName || "Paystack"}${
              created.accountNumberLast4 ? ` ••••${created.accountNumberLast4}` : ""
            }) ${verb} and verified.`
          );
          setChangingAccount(null);
          setAddModalOpen(false);
          void loadAccounts();
        }}
      />
    </AdminShell>
  );
}
