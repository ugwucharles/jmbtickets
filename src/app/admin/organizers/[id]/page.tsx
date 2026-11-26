"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import { AdminAddSubaccountModal } from "@/components/admin/admin-add-subaccount-modal";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { formatCount } from "@/lib/format";

interface OrganizerDetailResponse {
  organizer: {
    id: string;
    organizationName: string;
    slug: string;
    description: string | null;
    contactEmail: string;
    contactPhone: string | null;
    website: string | null;
    isVerified: boolean;
    isSuspended: boolean;
    suspendedAt: string | null;
    suspendedReason: string | null;
    qrAccessStatus?: "NONE" | "PENDING" | "APPROVED";
    qrAccessRequestedAt?: string | null;
    qrAccessReviewedAt?: string | null;
    createdAt: string;
    user: {
      id: string;
      email: string;
      username?: string | null;
      firstName: string;
      lastName: string;
      phone: string | null;
      isActive: boolean;
    };
    events: Array<{
      id: string;
      title: string;
      slug: string;
      status: string;
      startsAt: string;
      _count: { bookings: number; tickets: number };
    }>;
    paymentAccounts: Array<{
      id: string;
      provider: string;
      providerAccountId: string;
      accountName: string | null;
      accountNumberLast4: string | null;
      bankName: string | null;
      currency: string;
      isVerified: boolean;
      isPayoutEligible: boolean;
      isDefault: boolean;
    }>;
    staffAssignments: Array<{
      id: string;
      user: { email: string; firstName: string; lastName: string };
      event: { id: string; title: string } | null;
      createdAt: string;
    }>;
  };
  bookingSummary: {
    totalBookings: number;
    confirmedBookings: number;
    pendingBookings: number;
    cancelledBookings: number;
    refundedBookings: number;
    grossVolume: number;
  };
  auditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
    actor: { email: string } | null;
  }>;
}

export default function AdminOrganizerDetailPage() {
  const params = useParams<{ id: string }>();
  const organizerId = params?.id || "";

  const [detail, setDetail] = useState<OrganizerDetailResponse | null>(null);
  const [accountsPage, setAccountsPage] = useState(1);
  const [eventsPage, setEventsPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [addSubaccountOpen, setAddSubaccountOpen] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!organizerId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/organizers/${organizerId}`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setDetail(json.data);
      } else {
        setError(json.error?.message || "Failed to load organizer profile.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [organizerId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const performOrgAction = async (
    action: "VERIFY" | "UNVERIFY" | "SUSPEND" | "REACTIVATE"
  ) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/organizers/${organizerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          action,
          ...(action === "SUSPEND" ? { reason: reason.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Failed to update organizer.");
        return;
      }
      setReason("");
      const messages: Record<typeof action, string> = {
        VERIFY: "Organizer verified. They can now create and publish events.",
        UNVERIFY: "Organizer verification removed.",
        SUSPEND: "Organizer account suspended.",
        REACTIVATE: "Organizer account reactivated.",
      };
      setFeedback(messages[action]);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const togglePaymentAccount = async (
    accountId: string,
    payload: Record<string, unknown>
  ) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/payment-accounts/${accountId}`, {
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
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const org = detail?.organizer;

  return (
    <AdminShell
      title={org?.organizationName || "Organizer Inspection"}
      description={
        org
          ? `Profile slug: ${org.slug} · Owner: ${org.user.email}`
          : "Loading organizer profile..."
      }
      actions={
        <Link href="/admin/organizers" className="btn-v2 btn-v2--outline btn-v2--sm">
          ← All Organizers
        </Link>
      }
    >
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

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

      {loading || !detail || !org ? (
        <div className="card-v2 p-8 animate-pulse space-y-4">
          <div className="h-6 w-48 bg-paper-deep rounded-sm" />
          <div className="h-32 bg-paper-deep rounded-sm" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Governance Controls */}
          <div className="card-v2 p-5 bg-paper space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {org.isVerified ? (
                  <span className="badge-v2 badge-v2--positive">Verified Host</span>
                ) : (
                  <span className="badge-v2 badge-v2--neutral">Unverified</span>
                )}
                {org.isSuspended ? (
                  <span className="badge-v2 badge-v2--critical">Suspended</span>
                ) : (
                  <span className="badge-v2 badge-v2--positive">Active Account</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!org.isVerified ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void performOrgAction("VERIFY")}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    Verify Organizer
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void performOrgAction("UNVERIFY")}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Revoke Verification
                  </button>
                )}
              </div>
            </div>

            {!org.isSuspended ? (
              <div className="pt-3 border-t border-line flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Suspension reason (required to suspend)..."
                  className="input-v2 flex-1"
                />
                <button
                  type="button"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void performOrgAction("SUSPEND")}
                  className="btn-v2 btn-v2--outline btn-v2--sm text-critical border-critical/40"
                >
                  Suspend Organizer
                </button>
              </div>
            ) : (
              <div className="pt-3 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-critical">
                  Suspended at{" "}
                  {org.suspendedAt
                    ? new Date(org.suspendedAt).toLocaleString()
                    : "N/A"}{" "}
                  — Reason: {org.suspendedReason || "No reason recorded"}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void performOrgAction("REACTIVATE")}
                  className="btn-v2 btn-v2--primary btn-v2--sm shrink-0"
                >
                  Reactivate Account
                </button>
              </div>
            )}
          </div>

          {/* Contact & Booking Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="card-v2 p-5 bg-paper space-y-2 text-sm">
              <h2 className="font-display text-lg font-bold text-ink">
                Profile &amp; Contact Info
              </h2>
              <p>
                <span className="font-semibold text-ink">Owner:</span>{" "}
                {org.user.firstName} {org.user.lastName} ({org.user.email})
              </p>
              {org.user.username && (
                <p>
                  <span className="font-semibold text-ink">Username:</span> @
                  {org.user.username}
                </p>
              )}
              <p>
                <span className="font-semibold text-ink">Contact Email:</span>{" "}
                {org.contactEmail}
              </p>
              <p>
                <span className="font-semibold text-ink">Contact Phone:</span>{" "}
                {org.contactPhone || org.user.phone || "—"}
              </p>
              <p>
                <span className="font-semibold text-ink">Website:</span>{" "}
                {org.website || "—"}
              </p>
              <p className="text-xs text-ink-muted pt-1">
                Joined {new Date(org.createdAt).toLocaleDateString()}
              </p>
            </div>

            <div className="card-v2 p-5 bg-paper space-y-2 text-sm">
              <h2 className="font-display text-lg font-bold text-ink">
                Booking &amp; Gross Volume Summary
              </h2>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <span className="text-xs text-ink-muted block">Total Bookings</span>
                  <span className="font-display text-xl font-bold text-ink">
                    {formatCount(detail.bookingSummary.totalBookings)}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">Confirmed</span>
                  <span className="font-display text-xl font-bold text-positive">
                    {formatCount(detail.bookingSummary.confirmedBookings)}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">
                    Pending / Cancelled / Refunded
                  </span>
                  <span className="font-semibold text-ink">
                    {formatCount(detail.bookingSummary.pendingBookings)} /{" "}
                    {formatCount(detail.bookingSummary.cancelledBookings)} /{" "}
                    {formatCount(detail.bookingSummary.refundedBookings)}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">Gross Volume</span>
                  <span className="font-display text-xl font-bold text-ink">
                    {formatNgn(detail.bookingSummary.grossVolume)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Payment Account Configurations */}
          <div className="card-v2 p-5 bg-paper space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-ink">
                Payment Account Configurations
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {!org.isSuspended && (
                  <button
                    type="button"
                    onClick={() => setAddSubaccountOpen(true)}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    + Add Paystack Subaccount
                  </button>
                )}
                {!org.isSuspended && (
                  <Link
                    href={`/admin/events/new?organizerId=${encodeURIComponent(org.id)}`}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    + Add Event for Organizer
                  </Link>
                )}
              </div>
            </div>
            {org.paymentAccounts.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No payment subaccounts configured by this organizer.
              </p>
            ) : (
              (() => {
                const pagedPaymentAccounts = paginateRows(
                  org.paymentAccounts,
                  accountsPage,
                  DEFAULT_TABLE_PAGE_SIZE
                );
                return (
                  <>
                    <div className="divide-y divide-line">
                      {pagedPaymentAccounts.items.map((acc) => (
                        <div
                          key={acc.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-ink">
                                {acc.provider}
                              </span>
                              <span className="font-mono text-xs bg-paper-alt px-2 py-0.5 rounded-sm border border-line">
                                {acc.providerAccountId}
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
                                  Unverified
                                </span>
                              )}
                              {acc.isPayoutEligible && (
                                <span className="badge-v2 badge-v2--positive">
                                  Payout Eligible
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-ink-muted mt-1">
                              {acc.accountName || "Unnamed"} ·{" "}
                              {acc.bankName || "Bank N/A"}{" "}
                              {acc.accountNumberLast4
                                ? `•••• ${acc.accountNumberLast4}`
                                : ""}{" "}
                              · {acc.currency}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void togglePaymentAccount(acc.id, {
                                  isVerified: !acc.isVerified,
                                  isPayoutEligible: !acc.isVerified,
                                })
                              }
                              className="btn-v2 btn-v2--outline btn-v2--sm"
                            >
                              {acc.isVerified
                                ? "Revoke Verification"
                                : "Approve & Enable"}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <TablePagination
                      page={pagedPaymentAccounts.page}
                      totalPages={pagedPaymentAccounts.totalPages}
                      total={pagedPaymentAccounts.total}
                      pageSize={pagedPaymentAccounts.pageSize}
                      onPageChange={setAccountsPage}
                      itemLabel="payment accounts"
                      variant="inline"
                    />
                  </>
                );
              })()
            )}
          </div>

          {/* Events & Audit Logs */}
          {(() => {
            const pagedOrgEvents = paginateRows(
              org.events,
              eventsPage,
              DEFAULT_TABLE_PAGE_SIZE
            );
            const pagedAuditLogs = paginateRows(
              detail.auditLogs,
              auditPage,
              DEFAULT_TABLE_PAGE_SIZE
            );
            return (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="card-v2 p-5 bg-paper space-y-3">
                  <h2 className="font-display text-lg font-bold text-ink">
                    Events ({formatCount(org.events.length)})
                  </h2>
                  {org.events.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      No events created yet.
                    </p>
                  ) : (
                    <>
                      <div className="divide-y divide-line text-sm">
                        {pagedOrgEvents.items.map((ev) => (
                          <div
                            key={ev.id}
                            className="py-2.5 flex items-center justify-between gap-2"
                          >
                            <div>
                              <Link
                                href={`/admin/events/${ev.id}`}
                                className="font-semibold text-ink hover:text-accent hover:underline"
                              >
                                {ev.title}
                              </Link>
                              <p className="text-xs text-ink-muted">
                                {new Date(ev.startsAt).toLocaleDateString()} ·{" "}
                                {formatCount(ev._count.bookings)} bookings ·{" "}
                                {formatCount(ev._count.tickets)} tickets
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="badge-v2 badge-v2--neutral">
                                {ev.status}
                              </span>
                              <Link
                                href={`/admin/events/${ev.id}`}
                                className="btn-v2 btn-v2--outline btn-v2--sm py-1 px-2 text-xs"
                              >
                                Edit
                              </Link>
                            </div>
                          </div>
                        ))}
                      </div>
                      <TablePagination
                        page={pagedOrgEvents.page}
                        totalPages={pagedOrgEvents.totalPages}
                        total={pagedOrgEvents.total}
                        pageSize={pagedOrgEvents.pageSize}
                        onPageChange={setEventsPage}
                        itemLabel="events"
                        variant="inline"
                      />
                    </>
                  )}
                </div>

                <div className="card-v2 p-5 bg-paper space-y-3">
                  <h2 className="font-display text-lg font-bold text-ink">
                    Governance &amp; Audit History
                  </h2>
                  {detail.auditLogs.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      No audit logs found.
                    </p>
                  ) : (
                    <>
                      <div className="divide-y divide-line text-xs">
                        {pagedAuditLogs.items.map((log) => (
                          <div key={log.id} className="py-2.5 space-y-0.5">
                            <div className="flex justify-between">
                              <span className="font-bold text-ink">
                                {log.action}
                              </span>
                              <span className="text-ink-muted">
                                {new Date(log.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <p className="text-ink-muted">
                              {log.actor
                                ? `Actor: ${log.actor.email}`
                                : "System"}
                            </p>
                          </div>
                        ))}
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
                    </>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {org && (
        <AdminAddSubaccountModal
          open={addSubaccountOpen}
          onClose={() => setAddSubaccountOpen(false)}
          lockedOrganizer={{
            id: org.id,
            organizationName: org.organizationName,
            email: org.user.email,
          }}
          onCreated={(created) => {
            setFeedback(
              `Paystack subaccount ${created.providerAccountId} connected and verified for ${org.organizationName}.`
            );
            void loadDetail();
          }}
        />
      )}
    </AdminShell>
  );
}
