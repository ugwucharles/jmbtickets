"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import { AdminAddSubaccountModal } from "@/components/admin/admin-add-subaccount-modal";
import { BookingDetailModal } from "@/components/bookings/booking-detail-modal";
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
    expiredBookings: number;
    cancelledBookings: number;
    refundedBookings: number;
    totalTicketsSold: number;
    grossVolume: number;
  };
  auditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown> | null;
    createdAt: string;
    actor: { email: string; firstName?: string; lastName?: string } | null;
  }>;
  recentBookings: Array<{
    id: string;
    bookingReference: string;
    customerName: string | null;
    customerEmail: string | null;
    totalAmount: number;
    currency: string;
    status: string;
    expectedTicketCount: number;
    requiresManualReview: boolean;
    createdAt: string;
    event: { id: string; title: string };
  }>;
  recentScans: Array<{
    id: string;
    result: string;
    scannedAt: string;
    deviceId: string | null;
    location: string | null;
    event: { id: string; title: string };
    ticket: {
      ticketNumber: string;
      attendeeName: string | null;
      ticketType: { name: string };
    };
    scannedBy: { email: string; firstName: string; lastName: string };
  }>;
}

type ActivityTab = "bookings" | "scans" | "audit";

function generateStrongPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#%&*";
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => pool[Math.floor(Math.random() * pool.length)];
  const chars = [
    pick(upper),
    pick(lower),
    pick(digits),
    pick(symbols),
    ...Array.from({ length: 8 }, () => pick(all)),
  ];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function getBookingStatusBadge(status: string): string {
  switch (status) {
    case "CONFIRMED":
      return "badge-v2 badge-v2--positive";
    case "PENDING":
      return "badge-v2 badge-v2--amber";
    case "CANCELLED":
    case "EXPIRED":
    case "REFUNDED":
      return "badge-v2 badge-v2--critical";
    default:
      return "badge-v2 badge-v2--neutral";
  }
}

function getScanResultBadge(result: string): string {
  switch (result) {
    case "SUCCESS":
      return "badge-v2 badge-v2--positive";
    case "ALREADY_USED":
      return "badge-v2 badge-v2--notice";
    case "CANCELLED":
    case "INVALID":
    case "WRONG_EVENT":
      return "badge-v2 badge-v2--critical";
    default:
      return "badge-v2 badge-v2--neutral";
  }
}

export default function AdminOrganizerDetailPage() {
  const params = useParams<{ id: string }>();
  const organizerId = params?.id || "";

  const [detail, setDetail] = useState<OrganizerDetailResponse | null>(null);
  const [accountsPage, setAccountsPage] = useState(1);
  const [eventsPage, setEventsPage] = useState(1);
  const [activityTab, setActivityTab] = useState<ActivityTab>("bookings");
  const [activityPage, setActivityPage] = useState(1);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [addSubaccountOpen, setAddSubaccountOpen] = useState(false);

  // Edit profile form state
  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    organizationName: "",
    firstName: "",
    lastName: "",
    email: "",
    username: "",
    contactEmail: "",
    contactPhone: "",
    website: "",
    description: "",
  });

  // Reset password state
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [revokeSessions, setRevokeSessions] = useState(true);
  const [resetSummary, setResetSummary] = useState<{
    email: string;
    username: string | null;
    password: string;
    sessionsRevoked: number;
  } | null>(null);
  const [copiedCredentials, setCopiedCredentials] = useState(false);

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
        const nextDetail = json.data as OrganizerDetailResponse;
        setDetail(nextDetail);
        setEditForm({
          organizationName: nextDetail.organizer.organizationName || "",
          firstName: nextDetail.organizer.user.firstName || "",
          lastName: nextDetail.organizer.user.lastName || "",
          email: nextDetail.organizer.user.email || "",
          username: nextDetail.organizer.user.username || "",
          contactEmail: nextDetail.organizer.contactEmail || "",
          contactPhone:
            nextDetail.organizer.contactPhone ||
            nextDetail.organizer.user.phone ||
            "",
          website: nextDetail.organizer.website || "",
          description: nextDetail.organizer.description || "",
        });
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

  const handleQrAccessAction = async (
    action: "APPROVE" | "REVOKE"
  ) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/organizers/${organizerId}/qr-access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Failed to update QR access.");
        return;
      }
      setFeedback(
        action === "APPROVE"
          ? "QR Scanner access approved for this organizer."
          : "QR Scanner access revoked for this organizer."
      );
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/organizers/${organizerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          action: "UPDATE_PROFILE",
          organizationName: editForm.organizationName.trim(),
          firstName: editForm.firstName.trim(),
          lastName: editForm.lastName.trim(),
          email: editForm.email.trim(),
          username: editForm.username.trim() || null,
          contactEmail: editForm.contactEmail.trim(),
          contactPhone: editForm.contactPhone.trim() || null,
          website: editForm.website.trim() || null,
          description: editForm.description.trim() || null,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        const firstDetail = Array.isArray(json.error?.details)
          ? json.error.details[0]?.message
          : null;
        setError(
          firstDetail || json.error?.message || "Failed to update organizer details."
        );
        return;
      }
      setEditOpen(false);
      setFeedback("Organizer profile and account details updated.");
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setEditSaving(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordSaving(true);
    setError(null);
    setFeedback(null);
    setResetSummary(null);
    setCopiedCredentials(false);
    try {
      const res = await fetch(`/api/admin/organizers/${organizerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          action: "RESET_PASSWORD",
          newPassword,
          revokeExistingSessions: revokeSessions,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        const firstDetail = Array.isArray(json.error?.details)
          ? json.error.details[0]?.message
          : null;
        setError(
          firstDetail || json.error?.message || "Failed to reset organizer password."
        );
        return;
      }
      setResetSummary({
        email: json.data.email,
        username: json.data.username ?? null,
        password: newPassword,
        sessionsRevoked: json.data.sessionsRevoked ?? 0,
      });
      setPasswordOpen(false);
      setNewPassword("");
      setFeedback(
        `Password changed for ${json.data.organizationName}. Copy the new credentials below to share securely.`
      );
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setPasswordSaving(false);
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

      {resetSummary && (
        <div className="p-4 rounded-sm bg-amber-tint border border-[#f5b93c] text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-ink text-sm">
              New Login Credentials Ready
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const lines = [
                    `Login URL: https://www.jmbticket.com/login`,
                    `Email: ${resetSummary.email}`,
                    ...(resetSummary.username
                      ? [`Username: ${resetSummary.username}`]
                      : []),
                    `New Password: ${resetSummary.password}`,
                  ];
                  void navigator.clipboard.writeText(lines.join("\n"));
                  setCopiedCredentials(true);
                }}
                className="btn-v2 btn-v2--primary btn-v2--sm py-1 px-3 text-xs"
              >
                {copiedCredentials ? "Copied ✓" : "Copy Credentials"}
              </button>
              <button
                type="button"
                onClick={() => setResetSummary(null)}
                className="text-xs font-semibold text-ink-muted hover:text-ink underline"
              >
                Hide
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono bg-paper p-3 rounded-sm border border-line text-ink">
            <div>
              <span className="block text-[10px] font-sans uppercase text-ink-muted">
                Email
              </span>
              <span className="break-all font-semibold">{resetSummary.email}</span>
            </div>
            <div>
              <span className="block text-[10px] font-sans uppercase text-ink-muted">
                Username
              </span>
              <span className="font-semibold">{resetSummary.username || "—"}</span>
            </div>
            <div>
              <span className="block text-[10px] font-sans uppercase text-ink-muted">
                New Password
              </span>
              <span className="font-bold">{resetSummary.password}</span>
            </div>
          </div>
          <p className="text-[11px] text-ink-muted">
            {resetSummary.sessionsRevoked > 0
              ? `Signed out ${resetSummary.sessionsRevoked} active session(s).`
              : "Password updated."}{" "}
            This password cannot be viewed again once dismissed.
          </p>
        </div>
      )}

      {loading || !detail || !org ? (
        <div className="card-v2 p-8 animate-pulse space-y-4">
          <div className="h-6 w-48 bg-paper-deep rounded-sm" />
          <div className="h-32 bg-paper-deep rounded-sm" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Governance & Account Controls */}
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
                <span
                  className={
                    org.qrAccessStatus === "APPROVED"
                      ? "badge-v2 badge-v2--positive"
                      : org.qrAccessStatus === "PENDING"
                      ? "badge-v2 badge-v2--notice"
                      : "badge-v2 badge-v2--neutral"
                  }
                >
                  QR Access: {org.qrAccessStatus || "NONE"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditOpen((prev) => !prev);
                    setPasswordOpen(false);
                  }}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  {editOpen ? "Close Edit Profile" : "Edit Organizer Details"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPasswordOpen((prev) => !prev);
                    setEditOpen(false);
                  }}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  {passwordOpen ? "Close Password Reset" : "Change Password"}
                </button>
                {org.qrAccessStatus === "APPROVED" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQrAccessAction("REVOKE")}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Revoke QR Access
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQrAccessAction("APPROVE")}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Approve QR Access
                  </button>
                )}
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

            {/* Inline Edit Organizer Profile Form */}
            {editOpen && (
              <form
                onSubmit={(e) => void handleSaveProfile(e)}
                className="p-4 rounded-sm bg-paper-alt border border-line space-y-4"
              >
                <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                  <h3 className="font-display text-base font-bold text-ink">
                    Edit Organizer Profile &amp; Owner Account
                  </h3>
                  <span className="text-[11px] text-ink-muted">
                    Super Admin override
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="label-v2" htmlFor="edit-org-name">
                      Organization / Brand Name *
                    </label>
                    <input
                      id="edit-org-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={120}
                      value={editForm.organizationName}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, organizationName: e.target.value }))
                      }
                      className="input-v2 w-full bg-paper"
                    />
                  </div>
                  <div>
                    <label className="label-v2" htmlFor="edit-org-contact-email">
                      Public Contact Email *
                    </label>
                    <input
                      id="edit-org-contact-email"
                      type="email"
                      required
                      value={editForm.contactEmail}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, contactEmail: e.target.value }))
                      }
                      className="input-v2 w-full bg-paper"
                    />
                  </div>
                  <div>
                    <label className="label-v2" htmlFor="edit-owner-first">
                      Owner First Name *
                    </label>
                    <input
                      id="edit-owner-first"
                      type="text"
                      required
                      maxLength={60}
                      value={editForm.firstName}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, firstName: e.target.value }))
                      }
                      className="input-v2 w-full bg-paper"
                    />
                  </div>
                  <div>
                    <label className="label-v2" htmlFor="edit-owner-last">
                      Owner Last Name *
                    </label>
                    <input
                      id="edit-owner-last"
                      type="text"
                      required
                      maxLength={60}
                      value={editForm.lastName}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, lastName: e.target.value }))
                      }
                      className="input-v2 w-full bg-paper"
                    />
                  </div>
                  <div>
                    <label className="label-v2" htmlFor="edit-login-email">
                      Login Email Address *
                    </label>
                    <input
                      id="edit-login-email"
                      type="email"
                      required
                      value={editForm.email}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, email: e.target.value }))
                      }
                      className="input-v2 w-full bg-paper"
                    />
                  </div>
                  <div>
                    <label className="label-v2" htmlFor="edit-login-username">
                      Login Username (Optional)
                    </label>
                    <input
                      id="edit-login-username"
                      type="text"
                      maxLength={40}
                      value={editForm.username}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, username: e.target.value }))
                      }
                      placeholder="e.g. samlarry"
                      className="input-v2 w-full bg-paper"
                    />
                  </div>
                  <div>
                    <label className="label-v2" htmlFor="edit-contact-phone">
                      Phone Number
                    </label>
                    <input
                      id="edit-contact-phone"
                      type="text"
                      maxLength={30}
                      value={editForm.contactPhone}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, contactPhone: e.target.value }))
                      }
                      placeholder="e.g. +234..."
                      className="input-v2 w-full bg-paper"
                    />
                  </div>
                  <div>
                    <label className="label-v2" htmlFor="edit-website">
                      Website URL
                    </label>
                    <input
                      id="edit-website"
                      type="url"
                      maxLength={300}
                      value={editForm.website}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, website: e.target.value }))
                      }
                      placeholder="https://..."
                      className="input-v2 w-full bg-paper"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label-v2" htmlFor="edit-description">
                      Organizer Bio / Notes
                    </label>
                    <textarea
                      id="edit-description"
                      rows={3}
                      maxLength={1500}
                      value={editForm.description}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, description: e.target.value }))
                      }
                      className="input-v2 w-full bg-paper"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={editSaving}
                    onClick={() => setEditOpen(false)}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={editSaving}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    {editSaving ? "Saving Changes..." : "Save Changes"}
                  </button>
                </div>
              </form>
            )}

            {/* Inline Reset Password Form */}
            {passwordOpen && (
              <form
                onSubmit={(e) => void handleResetPassword(e)}
                className="p-4 rounded-sm bg-paper-alt border border-line space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-ink">
                      Change / Reset Organizer Password
                    </h3>
                    <p className="text-[11px] text-ink-muted">
                      Sets a new password for <strong>{org.user.email}</strong>. Must be
                      at least 8 characters with uppercase, lowercase, and a number.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNewPassword(generateStrongPassword());
                      setShowNewPassword(true);
                    }}
                    className="btn-v2 btn-v2--outline btn-v2--sm text-xs"
                  >
                    Generate Strong Password
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      required
                      minLength={8}
                      maxLength={128}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new strong password..."
                      className="input-v2 w-full bg-paper pr-16 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-ink-muted hover:text-ink"
                    >
                      {showNewPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={passwordSaving || newPassword.length < 8}
                    className="btn-v2 btn-v2--primary btn-v2--sm shrink-0"
                  >
                    {passwordSaving ? "Updating Password..." : "Set New Password"}
                  </button>
                </div>

                <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={revokeSessions}
                    onChange={(e) => setRevokeSessions(e.target.checked)}
                    className="rounded border-line accent-[#f5b93c]"
                  />
                  <span>
                    Sign out all active login sessions for this organizer immediately
                  </span>
                </label>
              </form>
            )}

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
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-ink">
                  Profile &amp; Contact Info
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setEditOpen(true);
                    setPasswordOpen(false);
                  }}
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Edit →
                </button>
              </div>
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
              {org.description && (
                <p className="text-xs text-ink-soft pt-1">{org.description}</p>
              )}
              <p className="text-xs text-ink-muted pt-1">
                Joined {new Date(org.createdAt).toLocaleDateString()} ·{" "}
                {formatCount(org.staffAssignments.length)} active staff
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
                  <span className="text-xs text-ink-muted block">
                    Confirmed ({formatCount(detail.bookingSummary.totalTicketsSold)} tickets)
                  </span>
                  <span className="font-display text-xl font-bold text-positive">
                    {formatCount(detail.bookingSummary.confirmedBookings)}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">
                    Pending / Expired / Cancelled
                  </span>
                  <span className="font-semibold text-ink">
                    {formatCount(detail.bookingSummary.pendingBookings)} /{" "}
                    {formatCount(detail.bookingSummary.expiredBookings)} /{" "}
                    {formatCount(detail.bookingSummary.cancelledBookings)}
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
                Payment Account Configurations ({formatCount(org.paymentAccounts.length)})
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

          {/* Events & Scoped Activity Center */}
          {(() => {
            const pagedOrgEvents = paginateRows(
              org.events,
              eventsPage,
              DEFAULT_TABLE_PAGE_SIZE
            );
            const pagedBookings = paginateRows(
              detail.recentBookings || [],
              activityPage,
              DEFAULT_TABLE_PAGE_SIZE
            );
            const pagedScans = paginateRows(
              detail.recentScans || [],
              activityPage,
              DEFAULT_TABLE_PAGE_SIZE
            );
            const pagedAuditLogs = paginateRows(
              detail.auditLogs || [],
              activityPage,
              DEFAULT_TABLE_PAGE_SIZE
            );

            return (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Organizer's Events */}
                <div className="card-v2 p-5 bg-paper space-y-3 min-w-0">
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
                            <div className="min-w-0">
                              <Link
                                href={`/admin/events/${ev.id}`}
                                className="font-semibold text-ink hover:text-accent hover:underline block truncate"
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

                {/* Scoped Activity Center for This Organizer */}
                <div className="card-v2 p-5 bg-paper space-y-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-bold text-ink">
                      Organizer Activity Feed
                    </h2>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActivityTab("bookings");
                          setActivityPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-sm text-xs font-semibold border transition-colors ${
                          activityTab === "bookings"
                            ? "bg-ink text-white border-ink"
                            : "bg-paper-alt text-ink-soft border-line hover:text-ink"
                        }`}
                      >
                        Bookings ({detail.recentBookings?.length ?? 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActivityTab("scans");
                          setActivityPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-sm text-xs font-semibold border transition-colors ${
                          activityTab === "scans"
                            ? "bg-ink text-white border-ink"
                            : "bg-paper-alt text-ink-soft border-line hover:text-ink"
                        }`}
                      >
                        Gate Scans ({detail.recentScans?.length ?? 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActivityTab("audit");
                          setActivityPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-sm text-xs font-semibold border transition-colors ${
                          activityTab === "audit"
                            ? "bg-ink text-white border-ink"
                            : "bg-paper-alt text-ink-soft border-line hover:text-ink"
                        }`}
                      >
                        Audit Log ({detail.auditLogs?.length ?? 0})
                      </button>
                    </div>
                  </div>

                  {activityTab === "bookings" && (
                    <>
                      {(detail.recentBookings?.length ?? 0) === 0 ? (
                        <p className="text-sm text-ink-muted">
                          No recent bookings recorded for this organizer&apos;s events.
                        </p>
                      ) : (
                        <>
                          <div className="divide-y divide-line text-xs">
                            {pagedBookings.items.map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => setSelectedBookingId(b.id)}
                                className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-paper-alt/60 px-1 rounded-xs transition-colors cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono font-bold text-ink">
                                      {b.bookingReference}
                                    </span>
                                    <span className={getBookingStatusBadge(b.status)}>
                                      {b.status}
                                    </span>
                                    {b.requiresManualReview && (
                                      <span className="badge-v2 badge-v2--critical">
                                        Manual Review
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-ink-muted truncate mt-0.5">
                                    {b.customerEmail || b.customerName || "Guest"} ·{" "}
                                    {formatCount(b.expectedTicketCount)} ticket(s) ·{" "}
                                    {b.event.title}
                                  </p>
                                </div>
                                <div className="text-right shrink-0">
                                  <span className="font-bold text-ink block">
                                    {formatNgn(b.totalAmount)}
                                  </span>
                                  <span className="text-[11px] text-ink-muted">
                                    {new Date(b.createdAt).toLocaleString()}
                                  </span>
                                </div>
                              </button>
                            ))}
                          </div>
                          <TablePagination
                            page={pagedBookings.page}
                            totalPages={pagedBookings.totalPages}
                            total={pagedBookings.total}
                            pageSize={pagedBookings.pageSize}
                            onPageChange={setActivityPage}
                            itemLabel="bookings"
                            variant="inline"
                          />
                        </>
                      )}
                    </>
                  )}

                  {activityTab === "scans" && (
                    <>
                      {(detail.recentScans?.length ?? 0) === 0 ? (
                        <p className="text-sm text-ink-muted">
                          No gate check-in scans recorded for this organizer yet.
                        </p>
                      ) : (
                        <>
                          <div className="divide-y divide-line text-xs">
                            {pagedScans.items.map((scan) => (
                              <div
                                key={scan.id}
                                className="py-2.5 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono font-bold text-ink">
                                      {scan.ticket.ticketNumber}
                                    </span>
                                    <span className={getScanResultBadge(scan.result)}>
                                      {scan.result}
                                    </span>
                                  </div>
                                  <p className="text-ink-muted truncate mt-0.5">
                                    {scan.ticket.ticketType.name} · By{" "}
                                    {scan.scannedBy.firstName} {scan.scannedBy.lastName}
                                  </p>
                                </div>
                                <span className="text-[11px] text-ink-muted shrink-0">
                                  {new Date(scan.scannedAt).toLocaleString()}
                                </span>
                              </div>
                            ))}
                          </div>
                          <TablePagination
                            page={pagedScans.page}
                            totalPages={pagedScans.totalPages}
                            total={pagedScans.total}
                            pageSize={pagedScans.pageSize}
                            onPageChange={setActivityPage}
                            itemLabel="scans"
                            variant="inline"
                          />
                        </>
                      )}
                    </>
                  )}

                  {activityTab === "audit" && (
                    <>
                      {detail.auditLogs.length === 0 ? (
                        <p className="text-sm text-ink-muted">
                          No audit logs recorded for this organizer yet.
                        </p>
                      ) : (
                        <>
                          <div className="divide-y divide-line text-xs">
                            {pagedAuditLogs.items.map((log) => (
                              <div key={log.id} className="py-2.5 space-y-0.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-bold text-ink">
                                    {log.action}
                                  </span>
                                  <span className="text-ink-muted">
                                    {new Date(log.createdAt).toLocaleString()}
                                  </span>
                                </div>
                                <p className="text-ink-muted">
                                  Target: {log.entityType} · Actor:{" "}
                                  {log.actor ? log.actor.email : "System"}
                                </p>
                              </div>
                            ))}
                          </div>
                          <TablePagination
                            page={pagedAuditLogs.page}
                            totalPages={pagedAuditLogs.totalPages}
                            total={pagedAuditLogs.total}
                            pageSize={pagedAuditLogs.pageSize}
                            onPageChange={setActivityPage}
                            itemLabel="audit logs"
                            variant="inline"
                          />
                        </>
                      )}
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

      <BookingDetailModal
        bookingId={selectedBookingId}
        allowAdminRecovery
        onClose={() => setSelectedBookingId(null)}
        onUpdated={() => void loadDetail()}
      />
    </AdminShell>
  );
}
