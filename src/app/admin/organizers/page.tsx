"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";

interface OrganizerItem {
  id: string;
  organizationName: string;
  slug: string;
  contactEmail: string;
  contactPhone: string | null;
  isVerified: boolean;
  isSuspended: boolean;
  suspendedAt: string | null;
  suspendedReason: string | null;
  qrAccessStatus?: "NONE" | "PENDING" | "APPROVED";
  qrAccessRequestedAt?: string | null;
  createdAt: string;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  };
  stats: {
    eventCount: number;
    paymentAccountCount: number;
    staffCount: number;
    totalBookings: number;
    confirmedBookings: number;
    grossVolume: number;
  };
}

export default function AdminOrganizersPage() {
  const [organizers, setOrganizers] = useState<OrganizerItem[]>([]);
  const [search, setSearch] = useState("");
  const [verifiedFilter, setVerifiedFilter] = useState<"ALL" | "VERIFIED" | "UNVERIFIED">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "SUSPENDED">("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<OrganizerItem | null>(null);
  const [suspendReason, setSuspendReason] = useState("");

  const loadOrganizers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      params.set("verified", verifiedFilter);
      params.set("status", statusFilter);

      const res = await fetch(`/api/admin/organizers?${params.toString()}`, {
        credentials: "include",
      });
      const json = await res.json();
      if (json.success) {
        setOrganizers(json.data);
      } else {
        setError(json.error?.message || "Failed to load organizers.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [search, verifiedFilter, statusFilter]);

  useEffect(() => {
    void loadOrganizers();
  }, [loadOrganizers]);

  const handleAction = async (
    organizerId: string,
    action: "VERIFY" | "UNVERIFY" | "SUSPEND" | "REACTIVATE",
    reason?: string
  ) => {
    setBusyId(organizerId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/organizers/${organizerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action, ...(reason ? { reason } : {}) }),
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Unable to update organizer status.");
        return;
      }
      setSuspendTarget(null);
      setSuspendReason("");
      await loadOrganizers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusyId(null);
    }
  };

  const handleQrAccessDecision = async (
    organizerId: string,
    action: "APPROVE" | "KEEP_PENDING" | "REVOKE"
  ) => {
    setBusyId(organizerId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/organizers/${organizerId}/qr-access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Unable to update QR access status.");
        return;
      }
      await loadOrganizers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusyId(null);
    }
  };

  const pendingQrRequests = organizers.filter(
    (o) => o.qrAccessStatus === "PENDING"
  );

  return (
    <AdminShell
      title="Organizer Management"
      description="Inspect organizer accounts, verify eligibility, and suspend or reactivate organizer operations."
    >
      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void loadOrganizers();
        }}
        className="card-v2 p-4 bg-paper grid grid-cols-1 sm:grid-cols-4 gap-3"
      >
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search organization, owner, or email..."
          className="input-v2 sm:col-span-2"
        />
        <select
          value={verifiedFilter}
          onChange={(e) =>
            setVerifiedFilter(e.target.value as "ALL" | "VERIFIED" | "UNVERIFIED")
          }
          className="input-v2"
          aria-label="Filter by verification"
        >
          <option value="ALL">Verification: All</option>
          <option value="VERIFIED">Verified Only</option>
          <option value="UNVERIFIED">Unverified Only</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "SUSPENDED")
          }
          className="input-v2"
          aria-label="Filter by suspension status"
        >
          <option value="ALL">Status: All</option>
          <option value="ACTIVE">Active Only</option>
          <option value="SUSPENDED">Suspended Only</option>
        </select>
      </form>

      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {/* Suspend Reason Modal/Panel */}
      {suspendTarget && (
        <div className="card-v2 p-5 bg-paper border-critical/40 space-y-3">
          <h2 className="font-display text-lg font-bold text-critical">
            Suspend Organizer: {suspendTarget.organizationName}
          </h2>
          <p className="text-xs text-ink-muted">
            Suspending blocks organizer operations (creating/editing events, staff
            assignments, payment configs) while preserving existing bookings and
            customer tickets.
          </p>
          <input
            type="text"
            value={suspendReason}
            onChange={(e) => setSuspendReason(e.target.value)}
            placeholder="Enter suspension reason (min 3 characters)..."
            className="input-v2 w-full"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyId === suspendTarget.id || suspendReason.trim().length < 3}
              onClick={() =>
                void handleAction(suspendTarget.id, "SUSPEND", suspendReason.trim())
              }
              className="btn-v2 btn-v2--ink btn-v2--sm bg-critical text-white border-critical"
            >
              Confirm Suspension
            </button>
            <button
              type="button"
              onClick={() => {
                setSuspendTarget(null);
                setSuspendReason("");
              }}
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Pending QR & Entrance Agent Requests Banner */}
      {pendingQrRequests.length > 0 && (
        <div className="card-v2 p-5 bg-amber/10 border border-amber/40 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                ⏳ Pending QR &amp; Entrance Agent Requests ({pendingQrRequests.length})
              </h2>
              <p className="text-xs text-ink-soft">
                Review organizer requests to unlock QR ticket scanning and gate entrance agent management.
              </p>
            </div>
          </div>
          <div className="space-y-2">
            {pendingQrRequests.map((org) => (
              <div
                key={`qr-req-${org.id}`}
                className="p-3 rounded-sm bg-paper border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs">
                  <span className="font-bold text-ink">{org.organizationName}</span>{" "}
                  <span className="text-ink-muted">({org.user.email})</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === org.id}
                    onClick={() => void handleQrAccessDecision(org.id, "APPROVE")}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    Grant QR Access
                  </button>
                  <button
                    type="button"
                    disabled={busyId === org.id}
                    onClick={() => void handleQrAccessDecision(org.id, "KEEP_PENDING")}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Leave Pending
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Organizer List */}
      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-paper-deep rounded-sm border border-line" />
          ))}
        </div>
      ) : organizers.length === 0 ? (
        <div className="card-v2 p-10 text-center text-sm text-ink-muted">
          No organizer profiles match the selected filters.
        </div>
      ) : (
        <div className="space-y-3">
          {organizers.map((org) => (
            <div
              key={org.id}
              className="card-v2 p-5 bg-paper flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/admin/organizers/${org.id}`}
                    className="font-display text-lg font-bold text-ink hover:underline"
                  >
                    {org.organizationName}
                  </Link>
                  {org.isVerified ? (
                    <span className="badge-v2 badge-v2--positive">Verified</span>
                  ) : (
                    <span className="badge-v2 badge-v2--neutral">Unverified</span>
                  )}
                  {org.isSuspended && (
                    <span className="badge-v2 badge-v2--critical">Suspended</span>
                  )}
                  {org.qrAccessStatus === "PENDING" && (
                    <span className="badge-v2 badge-v2--amber">QR Access Pending</span>
                  )}
                  {org.qrAccessStatus === "APPROVED" && (
                    <span className="badge-v2 badge-v2--positive">QR Enabled</span>
                  )}
                </div>
                <p className="text-xs text-ink-muted">
                  Owner: {org.user.firstName} {org.user.lastName} ({org.user.email}) ·
                  Contact: {org.contactEmail}
                  {org.contactPhone ? ` · ${org.contactPhone}` : ""}
                </p>
                <p className="text-xs text-ink-soft font-medium">
                  {org.stats.eventCount} events · {org.stats.confirmedBookings}/
                  {org.stats.totalBookings} bookings confirmed · Gross:{" "}
                  {formatNgn(org.stats.grossVolume)} ·{" "}
                  {org.stats.paymentAccountCount} payment accounts ·{" "}
                  {org.stats.staffCount} staff
                </p>
                {org.isSuspended && org.suspendedReason && (
                  <p className="text-xs text-critical">
                    Suspension reason: {org.suspendedReason}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {org.qrAccessStatus === "APPROVED" ? (
                  <button
                    type="button"
                    disabled={busyId === org.id}
                    onClick={() => void handleQrAccessDecision(org.id, "REVOKE")}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Revoke QR
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === org.id}
                    onClick={() => void handleQrAccessDecision(org.id, "APPROVE")}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    Grant QR Access
                  </button>
                )}

                <Link
                  href={`/admin/organizers/${org.id}`}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Inspect
                </Link>

                {!org.isSuspended && (
                  <button
                    type="button"
                    disabled={busyId === org.id}
                    onClick={() => {
                      setSuspendTarget(org);
                      setSuspendReason("");
                    }}
                    className="btn-v2 btn-v2--outline btn-v2--sm text-critical border-critical/40"
                  >
                    Suspend
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </AdminShell>
  );
}
