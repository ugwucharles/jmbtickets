"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import { formatAmount } from "@/lib/format";

interface SettingsData {
  settings: {
    rateBps: number;
    ratePercent: string;
    flatFeeKobo: string;
    flatFeeNaira: string;
    minPaidTicketPriceKobo: string;
    minPaidTicketPriceNaira: string;
    currency: string;
    updatedAt: string | null;
    updatedBy: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
    } | null;
  };
  auditHistory: Array<{
    id: string;
    createdAt: string;
    actor: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
    } | null;
    metadata: {
      before?: {
        rateBps?: number;
        flatFeeKobo?: string;
        minPaidTicketPriceKobo?: string;
      };
      after?: {
        rateBps?: number;
        flatFeeKobo?: string;
        minPaidTicketPriceKobo?: string;
      };
    } | null;
  }>;
}

export default function AdminCommissionSettingsPage() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [ratePercentInput, setRatePercentInput] = useState("5.00");
  const [flatFeeNairaInput, setFlatFeeNairaInput] = useState("100.00");
  const [minPaidPriceNairaInput, setMinPaidPriceNairaInput] =
    useState("200.00");

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/settings", {
        credentials: "include",
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Unable to load commission settings.");
        return;
      }
      setData(json.data);
      setRatePercentInput(json.data.settings.ratePercent);
      setFlatFeeNairaInput(json.data.settings.flatFeeNaira);
      setMinPaidPriceNairaInput(json.data.settings.minPaidTicketPriceNaira);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const parsedRatePct = Number(ratePercentInput);
    const parsedFlatNaira = Number(flatFeeNairaInput);
    const parsedMinNaira = Number(minPaidPriceNairaInput);

    if (!Number.isFinite(parsedRatePct) || parsedRatePct < 0) {
      setError("Commission percentage must be a valid non-negative number.");
      return;
    }
    if (!Number.isFinite(parsedFlatNaira) || parsedFlatNaira < 0) {
      setError("Fixed fee per ticket must be a valid non-negative NGN amount.");
      return;
    }
    if (!Number.isFinite(parsedMinNaira) || parsedMinNaira < 200) {
      setError("Minimum paid ticket price must be at least ₦200.00.");
      return;
    }

    const rateBps = Math.round(parsedRatePct * 100);
    const flatFeeKobo = Math.round(parsedFlatNaira * 100);
    const minPaidTicketPriceKobo = Math.round(parsedMinNaira * 100);

    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          rateBps,
          flatFeeKobo,
          minPaidTicketPriceKobo,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setError(
          json.error?.details?.[0]?.message ||
            json.error?.message ||
            "Failed to update commission settings."
        );
        return;
      }
      setData(json.data);
      setRatePercentInput(json.data.settings.ratePercent);
      setFlatFeeNairaInput(json.data.settings.flatFeeNaira);
      setMinPaidPriceNairaInput(json.data.settings.minPaidTicketPriceNaira);
      setSuccessMsg(
        "Platform commission settings updated. Changes apply strictly to future bookings; historical bookings remain unchanged."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminShell
      title="Platform Commission Settings"
      description="Configure per-paid-ticket platform commission rules (SUPER_ADMIN only). Free tickets always attract ₦0 commission."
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

      {loading ? (
        <div className="card-v2 p-6 bg-paper animate-pulse space-y-4">
          <div className="h-5 w-48 bg-paper-deep rounded-sm" />
          <div className="h-24 w-full bg-paper-deep rounded-sm" />
        </div>
      ) : (
        <>
          <form onSubmit={handleSave} className="card-v2 p-6 bg-paper space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                  Commission Percentage (%)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={ratePercentInput}
                  onChange={(e) => setRatePercentInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-paper-alt border border-line rounded-sm text-sm text-ink"
                  required
                />
                <p className="text-[11px] text-ink-muted mt-1">
                  Default: 5.00% (500 bps)
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                  Fixed Fee Per Paid Ticket (NGN)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100000"
                  value={flatFeeNairaInput}
                  onChange={(e) => setFlatFeeNairaInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-paper-alt border border-line rounded-sm text-sm text-ink"
                  required
                />
                <p className="text-[11px] text-ink-muted mt-1">
                  Default: ₦100.00 (10,000 kobo) per paid ticket
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                  Minimum Paid Ticket Price (NGN)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="200"
                  max="1000000"
                  value={minPaidPriceNairaInput}
                  onChange={(e) => setMinPaidPriceNairaInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-paper-alt border border-line rounded-sm text-sm text-ink"
                  required
                />
                <p className="text-[11px] text-ink-muted mt-1">
                  Must be ≥ ₦200.00 and exceed commission at minimum price
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-line">
              <p className="text-xs text-ink-muted">
                {data?.settings.updatedAt
                  ? `Last updated ${new Date(data.settings.updatedAt).toLocaleString()} by ${data.settings.updatedBy?.email || "system"}`
                  : "Using initial approved defaults (5% + ₦100 per paid ticket, ₦200 minimum)."}
              </p>
              <button
                type="submit"
                disabled={saving}
                className="btn-v2 btn-v2--primary btn-v2--sm"
              >
                {saving ? "Saving..." : "Save Commission Settings"}
              </button>
            </div>
          </form>

          <div className="card-v2 p-6 bg-paper space-y-4">
            <h2 className="font-display text-lg font-bold text-ink">
              Commission Settings Audit History
            </h2>
            {!data?.auditHistory.length ? (
              <p className="text-sm text-ink-muted">
                No commission configuration changes recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line text-ink-muted uppercase">
                      <th className="py-2 pr-4">Timestamp</th>
                      <th className="py-2 pr-4">Updated By</th>
                      <th className="py-2 pr-4">Previous</th>
                      <th className="py-2">New</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.auditHistory.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 pr-4 whitespace-nowrap text-ink-muted">
                          {new Date(row.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-4 text-ink">
                          {row.actor?.email || "System"}
                        </td>
                        <td className="py-2.5 pr-4 text-ink-muted">
                          {row.metadata?.before
                            ? `${((row.metadata.before.rateBps ?? 0) / 100).toFixed(2)}% + ₦${formatAmount(Number(row.metadata.before.flatFeeKobo ?? 0) / 100)} (min ₦${formatAmount(Number(row.metadata.before.minPaidTicketPriceKobo ?? 0) / 100)})`
                            : "—"}
                        </td>
                        <td className="py-2.5 text-ink font-medium">
                          {row.metadata?.after
                            ? `${((row.metadata.after.rateBps ?? 0) / 100).toFixed(2)}% + ₦${formatAmount(Number(row.metadata.after.flatFeeKobo ?? 0) / 100)} (min ₦${formatAmount(Number(row.metadata.after.minPaidTicketPriceKobo ?? 0) / 100)})`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </AdminShell>
  );
}
