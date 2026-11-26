"use client";

import { useEffect, useMemo, useState } from "react";

export interface AdminOrganizerSelectItem {
  id: string;
  organizationName: string;
  email: string;
  isSuspended?: boolean;
  hasVerifiedPaystack?: boolean;
}

export interface CreatedAdminPaymentAccount {
  id: string;
  organizerId: string;
  providerAccountId: string;
  accountName: string | null;
  accountNumberLast4: string | null;
  bankName: string | null;
  isVerified: boolean;
  isPayoutEligible: boolean;
  isDefault: boolean;
}

interface BankOption {
  name: string;
  code: string;
  slug: string;
}

interface AdminAddSubaccountModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (account: CreatedAdminPaymentAccount) => void;
  /** When provided, locks the modal to this single organizer. */
  lockedOrganizer?: {
    id: string;
    organizationName: string;
    email?: string | null;
  };
  /** Optional list of organizers when not locked; if omitted, the modal loads them automatically. */
  organizers?: AdminOrganizerSelectItem[];
  /** When provided, switches the modal to Change/Replace mode for this existing account. */
  replacingAccount?: {
    id: string;
    providerAccountId: string;
    accountName?: string | null;
    bankName?: string | null;
    accountNumberLast4?: string | null;
  };
}

export function AdminAddSubaccountModal({
  open,
  onClose,
  onCreated,
  lockedOrganizer,
  organizers: providedOrganizers,
  replacingAccount,
}: AdminAddSubaccountModalProps) {
  const [mode, setMode] = useState<"CREATE_FROM_BANK" | "LINK_EXISTING_CODE">(
    "CREATE_FROM_BANK"
  );
  const [organizers, setOrganizers] = useState<AdminOrganizerSelectItem[]>(
    providedOrganizers || []
  );
  const [loadingOrgs, setLoadingOrgs] = useState(false);
  const [orgSearch, setOrgSearch] = useState("");
  const [selectedOrganizerId, setSelectedOrganizerId] = useState(
    lockedOrganizer?.id || ""
  );

  const [banks, setBanks] = useState<BankOption[]>([]);
  const [loadingBanks, setLoadingBanks] = useState(false);
  const [bankSearch, setBankSearch] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [resolving, setResolving] = useState(false);
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  const [resolvedForKey, setResolvedForKey] = useState<string | null>(null);

  const [subaccountCode, setSubaccountCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync lockedOrganizer or reset state on open
  useEffect(() => {
    if (!open) return;
    setError(null);
    setResolvedName(null);
    setResolvedForKey(null);
    setAccountNumber("");
    setSubaccountCode("");
    setBankCode("");
    setBankSearch("");
    setOrgSearch("");
    setSelectedOrganizerId(lockedOrganizer?.id || "");
  }, [open, lockedOrganizer?.id]);

  // Sync provided organizers
  useEffect(() => {
    if (providedOrganizers) {
      setOrganizers(providedOrganizers);
    }
  }, [providedOrganizers]);

  // Load banks + (if unlocked and not provided) organizers when modal opens
  useEffect(() => {
    if (!open) return;
    let active = true;

    if (banks.length === 0) {
      setLoadingBanks(true);
      fetch("/api/admin/payment-accounts/banks", {
        credentials: "include",
        cache: "no-store",
      })
        .then((r) => r.json())
        .then((json) => {
          if (active && json.success && Array.isArray(json.data)) {
            setBanks(json.data);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoadingBanks(false);
        });
    }

    if (!lockedOrganizer && !providedOrganizers) {
      setLoadingOrgs(true);
      fetch("/api/admin/organizers?pageSize=100&status=ACTIVE", {
        credentials: "include",
        cache: "no-store",
      })
        .then((r) => r.json())
        .then((json) => {
          if (active && json.success && Array.isArray(json.data)) {
            const list: AdminOrganizerSelectItem[] = json.data.map(
              (o: {
                id: string;
                organizationName: string;
                isSuspended?: boolean;
                user?: { email?: string };
                paystackSubaccount?: {
                  isVerified?: boolean;
                  isPayoutEligible?: boolean;
                } | null;
              }) => ({
                id: o.id,
                organizationName: o.organizationName,
                email: o.user?.email || "",
                isSuspended: o.isSuspended,
                hasVerifiedPaystack: Boolean(
                  o.paystackSubaccount?.isVerified &&
                    o.paystackSubaccount?.isPayoutEligible
                ),
              })
            );
            setOrganizers(list);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoadingOrgs(false);
        });
    }

    return () => {
      active = false;
    };
  }, [open, lockedOrganizer, providedOrganizers, banks.length]);

  const filteredOrgs = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    const activeList = organizers.filter((o) => !o.isSuspended);
    if (!q) return activeList;
    return activeList.filter(
      (o) =>
        o.organizationName.toLowerCase().includes(q) ||
        o.email.toLowerCase().includes(q)
    );
  }, [organizers, orgSearch]);

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return banks;
    return banks.filter(
      (b) =>
        b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q)
    );
  }, [banks, bankSearch]);

  const currentResolveKey = `${bankCode}:${accountNumber.replace(/\D/g, "")}`;
  const isCurrentResolved =
    Boolean(resolvedName) && resolvedForKey === currentResolveKey;

  if (!open) return null;

  const handleResolveBank = async () => {
    setError(null);
    const cleaned = accountNumber.replace(/\D/g, "");
    if (!bankCode) {
      setError("Please select the organizer's bank first.");
      return;
    }
    if (!/^\d{10}$/.test(cleaned)) {
      setError("Enter a valid 10-digit Nigerian account number.");
      return;
    }

    setResolving(true);
    setResolvedName(null);
    try {
      const res = await fetch("/api/admin/payment-accounts/resolve", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankCode, accountNumber: cleaned }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(
          json?.error?.message ||
            "Could not verify this bank account with Paystack."
        );
      }
      setResolvedName(json.data.accountName);
      setResolvedForKey(`${bankCode}:${cleaned}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Bank account lookup failed."
      );
    } finally {
      setResolving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const targetOrgId = lockedOrganizer?.id || selectedOrganizerId;
    if (!targetOrgId) {
      setError("Please select an organizer.");
      return;
    }

    let payload: Record<string, unknown>;
    if (mode === "CREATE_FROM_BANK") {
      const cleaned = accountNumber.replace(/\D/g, "");
      if (!bankCode || !/^\d{10}$/.test(cleaned)) {
        setError("Select a bank and enter a valid 10-digit account number.");
        return;
      }
      if (!isCurrentResolved) {
        setError(
          "Please click \"Verify Account Name\" first so you can confirm the account holder name before creating the Paystack subaccount."
        );
        return;
      }
      payload = {
        mode: "CREATE_FROM_BANK",
        organizerId: targetOrgId,
        bankCode,
        accountNumber: cleaned,
        isDefault: true,
        ...(replacingAccount ? { replaceAccountId: replacingAccount.id } : {}),
      };
    } else {
      const cleanedCode = subaccountCode.trim();
      if (!/^ACCT_[A-Za-z0-9_-]{6,80}$/.test(cleanedCode)) {
        setError("Enter a valid Paystack subaccount code starting with ACCT_.");
        return;
      }
      payload = {
        mode: "LINK_EXISTING_CODE",
        organizerId: targetOrgId,
        subaccountCode: cleanedCode,
        isDefault: true,
        ...(replacingAccount ? { replaceAccountId: replacingAccount.id } : {}),
      };
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/payment-accounts", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(
          json?.error?.message ||
            "Could not create Paystack subaccount for this organizer."
        );
      }
      onCreated(json.data as CreatedAdminPaymentAccount);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-subaccount-modal-title"
    >
      <div className="w-full max-w-lg card-v2 bg-paper p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
          <div>
            <h2
              id="add-subaccount-modal-title"
              className="font-display text-lg font-bold text-ink"
            >
              {replacingAccount
                ? "Change Organizer Payment Account"
                : "Add Organizer Paystack Subaccount"}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {replacingAccount ? (
                <>
                  Replacing{" "}
                  <span className="font-semibold text-ink">
                    {replacingAccount.bankName || "Paystack"}
                    {replacingAccount.accountNumberLast4
                      ? ` •••• ${replacingAccount.accountNumberLast4}`
                      : ""}
                  </span>{" "}
                  ({replacingAccount.providerAccountId}) with a new verified
                  settlement account.
                </>
              ) : (
                "Connect a verified Paystack settlement subaccount so ticket sales split automatically to the organizer."
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-ink-muted hover:text-ink text-lg leading-none px-1"
            aria-label="Close modal"
          >
            ×
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-sm bg-paper-alt border border-line">
          <button
            type="button"
            onClick={() => {
              setMode("CREATE_FROM_BANK");
              setError(null);
            }}
            className={`py-2 px-3 rounded-xs text-xs font-semibold transition-colors ${
              mode === "CREATE_FROM_BANK"
                ? "bg-ink text-white"
                : "text-ink-soft hover:text-ink"
            }`}
          >
            Create from Bank Account
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("LINK_EXISTING_CODE");
              setError(null);
            }}
            className={`py-2 px-3 rounded-xs text-xs font-semibold transition-colors ${
              mode === "LINK_EXISTING_CODE"
                ? "bg-ink text-white"
                : "text-ink-soft hover:text-ink"
            }`}
          >
            Link Existing ACCT_ Code
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical font-medium"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Organizer Selector */}
          {lockedOrganizer ? (
            <div className="p-3 rounded-sm bg-paper-alt border border-line text-xs">
              <span className="text-ink-muted block uppercase tracking-wider text-[10px] font-bold">
                Organizer
              </span>
              <span className="font-bold text-ink text-sm">
                {lockedOrganizer.organizationName}
              </span>
              {lockedOrganizer.email && (
                <span className="text-ink-muted ml-2">
                  ({lockedOrganizer.email})
                </span>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor="subacct-organizer-select" className="label-v2">
                Select Organizer *
              </label>
              <input
                type="search"
                value={orgSearch}
                onChange={(e) => setOrgSearch(e.target.value)}
                placeholder="Search organizer name or email..."
                className="field-v2 bg-paper text-xs"
              />
              <select
                id="subacct-organizer-select"
                required
                value={selectedOrganizerId}
                onChange={(e) => setSelectedOrganizerId(e.target.value)}
                className="field-v2 bg-paper text-sm"
                disabled={loadingOrgs}
              >
                <option value="">
                  {loadingOrgs
                    ? "Loading organizers..."
                    : "-- Choose an organizer --"}
                </option>
                {filteredOrgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.organizationName} ({o.email})
                    {o.hasVerifiedPaystack ? " ✓ Has Paystack" : " — No Subaccount"}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === "CREATE_FROM_BANK" ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="subacct-bank-select" className="label-v2">
                  Nigerian Settlement Bank *
                </label>
                <input
                  type="search"
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Filter banks (e.g. GTBank, OPay, Zenith, Moniepoint)..."
                  className="field-v2 bg-paper text-xs"
                />
                <select
                  id="subacct-bank-select"
                  required
                  value={bankCode}
                  onChange={(e) => {
                    setBankCode(e.target.value);
                    setResolvedName(null);
                    setResolvedForKey(null);
                  }}
                  className="field-v2 bg-paper text-sm"
                  disabled={loadingBanks}
                >
                  <option value="">
                    {loadingBanks ? "Loading Nigerian banks..." : "-- Select Bank --"}
                  </option>
                  {filteredBanks.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="subacct-acct-num" className="label-v2">
                  10-Digit Account Number (NUBAN) *
                </label>
                <div className="flex gap-2">
                  <input
                    id="subacct-acct-num"
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    required
                    placeholder="0123456789"
                    value={accountNumber}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "").slice(0, 10);
                      setAccountNumber(digits);
                      setResolvedName(null);
                      setResolvedForKey(null);
                    }}
                    className="field-v2 bg-paper font-mono flex-1"
                  />
                  <button
                    type="button"
                    disabled={resolving || !bankCode || accountNumber.length !== 10}
                    onClick={() => void handleResolveBank()}
                    className="btn-v2 btn-v2--outline btn-v2--sm shrink-0"
                  >
                    {resolving ? "Verifying..." : "Verify Account Name"}
                  </button>
                </div>
              </div>

              {isCurrentResolved && resolvedName && (
                <div className="p-3.5 rounded-sm bg-positive-soft border border-positive/30 text-xs space-y-0.5">
                  <span className="text-positive font-bold uppercase tracking-wider text-[10px] block">
                    ✓ Verified Account Holder Name
                  </span>
                  <span className="font-display text-sm font-bold text-ink">
                    {resolvedName}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor="subacct-existing-code" className="label-v2">
                Existing Paystack Subaccount Code *
              </label>
              <input
                id="subacct-existing-code"
                type="text"
                required
                placeholder="e.g. ACCT_xxxxxxxxxxxxxxx"
                value={subaccountCode}
                onChange={(e) => setSubaccountCode(e.target.value)}
                className="field-v2 bg-paper font-mono"
              />
              <p className="text-[11px] text-ink-muted">
                Verified live with Paystack before saving so typos or inactive codes are
                rejected automatically.
              </p>
            </div>
          )}

          <div className="pt-3 border-t border-line flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                (mode === "CREATE_FROM_BANK" && !isCurrentResolved)
              }
              className="btn-v2 btn-v2--primary btn-v2--sm"
            >
              {submitting
                ? "Saving Subaccount..."
                : replacingAccount
                ? "Save Changed Account"
                : mode === "CREATE_FROM_BANK"
                ? "Create Paystack Subaccount"
                : "Verify & Link Subaccount"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
