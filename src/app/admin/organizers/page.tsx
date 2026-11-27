"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  TablePagination,
} from "@/components/ui/table-pagination";
import { AvatarUploadField } from "@/components/ui/avatar-upload-field";
import { formatCount } from "@/lib/format";

interface OrganizerItem {
  id: string;
  organizationName: string;
  slug: string;
  logoUrl?: string | null;
  contactEmail: string;
  contactPhone: string | null;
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

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

interface CreatedOrganizerSummary {
  id: string;
  organizationName: string;
  email: string;
  username: string | null;
  password: string;
  isVerified: boolean;
  qrAccessStatus: "NONE" | "PENDING" | "APPROVED";
}

function generateStrongPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const all = upper + lower + digits;
  const pick = (pool: string) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    ...Array.from({ length: 6 }, () => pick(all)),
  ];
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function AdminOrganizersPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const shouldOpenCreate = searchParams.get("create") === "1";

  const [organizers, setOrganizers] = useState<OrganizerItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: DEFAULT_TABLE_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [verifiedFilter, setVerifiedFilter] = useState<
    "ALL" | "VERIFIED" | "UNVERIFIED"
  >("ALL");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "ACTIVE" | "SUSPENDED"
  >("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<OrganizerItem | null>(null);
  const [suspendReason, setSuspendReason] = useState("");

  // Create Organizer modal state
  const [createOpen, setCreateOpen] = useState(shouldOpenCreate);

  useEffect(() => {
    if (shouldOpenCreate) {
      setCreateOpen(true);
    }
  }, [shouldOpenCreate]);

  const closeCreateModal = () => {
    setCreateOpen(false);
    if (shouldOpenCreate) {
      router.replace("/admin/organizers");
    }
  };
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [createdSummary, setCreatedSummary] =
    useState<CreatedOrganizerSummary | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [form, setForm] = useState({
    organizationName: "",
    logoUrl: "",
    firstName: "",
    lastName: "",
    email: "",
    username: "",
    phone: "",
    contactEmail: "",
    password: "",
    isVerified: true,
  });

  const loadOrganizers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      params.set("verified", verifiedFilter);
      params.set("status", statusFilter);
      params.set("page", String(page));
      params.set("pageSize", String(DEFAULT_TABLE_PAGE_SIZE));

      const res = await fetch(`/api/admin/organizers?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setOrganizers(json.data);
        if (json.meta) {
          setPagination({
            page: json.meta.page ?? page,
            pageSize: json.meta.pageSize ?? DEFAULT_TABLE_PAGE_SIZE,
            total: json.meta.total ?? json.data.length,
            totalPages: json.meta.totalPages ?? 1,
          });
        }
      } else {
        setError(json.error?.message || "Failed to load organizers.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [search, verifiedFilter, statusFilter, page]);

  useEffect(() => {
    void loadOrganizers();
  }, [loadOrganizers]);

  const resetCreateForm = () => {
    setForm({
      organizationName: "",
      logoUrl: "",
      firstName: "",
      lastName: "",
      email: "",
      username: "",
      phone: "",
      contactEmail: "",
      password: "",
      isVerified: true,
    });
    setShowPassword(false);
    setCreateError(null);
  };

  const handleCreateOrganizer = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/organizers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          organizationName: form.organizationName.trim(),
          logoUrl: form.logoUrl || undefined,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim(),
          username: form.username.trim() || undefined,
          phone: form.phone.trim() || undefined,
          contactEmail: form.contactEmail.trim() || undefined,
          password: form.password,
          isVerified: form.isVerified,
          grantQrAccess: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        const firstDetail =
          json.error?.details &&
          typeof json.error.details === "object" &&
          Object.values(json.error.details).flat()[0];
        setCreateError(
          (typeof firstDetail === "string" ? firstDetail : null) ||
            json.error?.message ||
            "Failed to create organizer account."
        );
        return;
      }

      setCreatedSummary({
        id: json.data.id,
        organizationName: json.data.organizationName,
        email: json.data.user.email,
        username: json.data.user.username ?? null,
        password: form.password,
        isVerified: json.data.isVerified,
        qrAccessStatus: json.data.qrAccessStatus,
      });
      setCopiedCreds(false);
      setCreateOpen(false);
      resetCreateForm();
      setPage(1);
      await loadOrganizers();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Network error");
    } finally {
      setCreating(false);
    }
  };

  const handleAction = async (
    organizer: OrganizerItem,
    action: "VERIFY" | "UNVERIFY" | "SUSPEND" | "REACTIVATE",
    reason?: string
  ) => {
    setBusyId(organizer.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/organizers/${organizer.id}`, {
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
      const actionMessage: Record<typeof action, string> = {
        VERIFY: `${organizer.organizationName} has been verified and can now create and publish events.`,
        UNVERIFY: `Verification removed for ${organizer.organizationName}.`,
        SUSPEND: `${organizer.organizationName} has been suspended.`,
        REACTIVATE: `${organizer.organizationName} has been reactivated.`,
      };
      setFeedback(actionMessage[action]);
      await loadOrganizers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminShell
      title="Organizer Management"
      description={
        <div className="space-y-1.5">
          <p>
            Create and verify organizer accounts, inspect organizer profiles, and
            manage organizer operations.
          </p>
          <button
            type="button"
            onClick={() => {
              resetCreateForm();
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
          >
            + Create Organizer
          </button>
        </div>
      }
    >
      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          void loadOrganizers();
        }}
        className="card-v2 p-4 bg-paper grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search organization, owner, username, or email..."
          className="input-v2 sm:col-span-2"
        />
        <select
          value={verifiedFilter}
          onChange={(e) => {
            setVerifiedFilter(
              e.target.value as "ALL" | "VERIFIED" | "UNVERIFIED"
            );
            setPage(1);
          }}
          className="input-v2"
          aria-label="Filter by verification"
        >
          <option value="ALL">Verification: All</option>
          <option value="VERIFIED">Verified Only</option>
          <option value="UNVERIFIED">Unverified Only</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "SUSPENDED");
            setPage(1);
          }}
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

      {/* Newly Created Organizer Credentials Banner */}
      {createdSummary && (
        <div className="card-v2 p-5 bg-positive/10 border border-positive/40 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="font-display text-base font-bold text-ink">
                Organizer Account Created: {createdSummary.organizationName}
              </h2>
              <p className="text-xs text-ink-soft">
                Share these sign-in details with the organizer. Their email is already confirmed{" "}
                {createdSummary.isVerified
                  ? "and their account is Verified to create and publish events immediately."
                  : "and awaits verification before publishing events."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatedSummary(null)}
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs bg-paper p-3 rounded-sm border border-line">
            <div>
              <span className="text-ink-muted block">Login Email</span>
              <span className="font-mono font-semibold text-ink break-all">
                {createdSummary.email}
              </span>
            </div>
            <div>
              <span className="text-ink-muted block">Temporary Password</span>
              <span className="font-mono font-semibold text-ink break-all">
                {createdSummary.password}
              </span>
            </div>
            <div>
              <span className="text-ink-muted block">Status</span>
              <span className="font-semibold text-ink">
                {createdSummary.isVerified ? "Verified" : "Unverified"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const lines = [
                  `JMBTickets Organizer Account`,
                  `Organization: ${createdSummary.organizationName}`,
                  `Login URL: ${window.location.origin}/login`,
                  `Email: ${createdSummary.email}`,
                  ...(createdSummary.username
                    ? [`Username: ${createdSummary.username}`]
                    : []),
                  `Password: ${createdSummary.password}`,
                ].join("\n");
                void navigator.clipboard.writeText(lines);
                setCopiedCreds(true);
              }}
              className="btn-v2 btn-v2--primary btn-v2--sm"
            >
              {copiedCreds ? "Copied Login Details" : "Copy Login Details"}
            </button>
            <Link
              href={`/admin/organizers/${createdSummary.id}`}
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              Inspect Organizer
            </Link>
          </div>
        </div>
      )}

      {/* Create Organizer Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 backdrop-blur-xs overflow-y-auto">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-organizer-title"
            className="w-full max-w-xl card-v2 bg-paper p-6 shadow-2xl border border-line-strong my-auto max-h-[90vh] overflow-y-auto space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="create-organizer-title"
                  className="font-display text-xl font-bold text-ink"
                >
                  Create Organizer Account
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Provision a new organizer login and organization profile directly from the admin panel.
                </p>
              </div>
              <button
                type="button"
                onClick={closeCreateModal}
                className="btn-v2 btn-v2--outline btn-v2--sm"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            {createError && (
              <div className="p-3 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical">
                {createError}
              </div>
            )}

            <form onSubmit={(e) => void handleCreateOrganizer(e)} className="space-y-4">
              <AvatarUploadField
                value={form.logoUrl}
                onChange={(nextLogo) =>
                  setForm((prev) => ({ ...prev, logoUrl: nextLogo }))
                }
                fallbackLabel={form.organizationName || form.firstName || "O"}
                label="Organizer Avatar / Brand Logo (Optional)"
                disabled={creating}
              />

              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  Organization / Brand Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={form.organizationName}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      organizationName: e.target.value,
                    }))
                  }
                  placeholder="e.g. Lagos Nightlife Collective"
                  className="input-v2 w-full"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Owner First Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={form.firstName}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, firstName: e.target.value }))
                    }
                    placeholder="First name"
                    className="input-v2 w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Owner Last Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={form.lastName}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, lastName: e.target.value }))
                    }
                    placeholder="Last name"
                    className="input-v2 w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Login Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, email: e.target.value }))
                    }
                    placeholder="organizer@example.com"
                    className="input-v2 w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Username (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={form.username}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, username: e.target.value }))
                    }
                    placeholder="e.g. lagos_events"
                    className="input-v2 w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Phone Number (optional)
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={form.phone}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, phone: e.target.value }))
                    }
                    placeholder="+234 800 000 0000"
                    className="input-v2 w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Public Contact Email (optional)
                  </label>
                  <input
                    type="email"
                    value={form.contactEmail}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        contactEmail: e.target.value,
                      }))
                    }
                    placeholder="Defaults to login email"
                    className="input-v2 w-full"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-ink">
                    Initial Password *
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateStrongPassword();
                      setForm((prev) => ({ ...prev, password: generated }));
                      setShowPassword(true);
                    }}
                    className="text-xs font-semibold text-accent hover:underline"
                  >
                    Generate Strong Password
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    maxLength={128}
                    value={form.password}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, password: e.target.value }))
                    }
                    placeholder="Min 8 chars, uppercase, lowercase & number"
                    className="input-v2 flex-1 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="btn-v2 btn-v2--outline btn-v2--sm shrink-0"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-line">
                <label className="flex items-start gap-2.5 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={form.isVerified}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        isVerified: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 accent-accent"
                  />
                  <span>
                    <strong className="text-ink block">
                      Verify organizer account immediately
                    </strong>
                    <span className="text-ink-muted">
                      Verified organizers can create, edit, and publish events right away.
                    </span>
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={creating}
                  onClick={closeCreateModal}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="btn-v2 btn-v2--primary btn-v2--sm"
                >
                  {creating ? "Creating Account..." : "Create Organizer Account"}
                </button>
              </div>
            </form>
          </div>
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
                void handleAction(suspendTarget, "SUSPEND", suspendReason.trim())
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
        <div className="space-y-4">
          {organizers.map((org) => {
            const ownerFullName =
              `${org.user.firstName} ${org.user.lastName}`.trim() || "—";
            return (
              <div
                key={org.id}
                className="card-v2 bg-paper overflow-hidden"
              >
                {/* Top Header: Organization Name, Status & Actions */}
                <div className="px-5 py-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full overflow-hidden border border-line-strong bg-paper-deep text-ink font-display font-bold text-sm uppercase flex items-center justify-center shrink-0">
                      {org.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={org.logoUrl}
                          alt={org.organizationName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>
                          {(org.organizationName || "O").charAt(0).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Link
                          href={`/admin/organizers/${org.id}`}
                          className="font-display text-base sm:text-lg font-bold text-ink hover:text-accent hover:underline truncate"
                        >
                          {org.organizationName}
                        </Link>
                        {org.isVerified ? (
                          <span className="badge-v2 badge-v2--positive">
                            Verified
                          </span>
                        ) : (
                          <span className="badge-v2 badge-v2--neutral">
                            Unverified
                          </span>
                        )}
                        {org.isSuspended && (
                          <span className="badge-v2 badge-v2--critical">
                            Suspended
                          </span>
                        )}
                      </div>
                      {org.user.username && (
                        <p className="text-xs text-ink-muted font-mono">
                          @{org.user.username}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!org.isVerified ? (
                      <button
                        type="button"
                        disabled={busyId === org.id}
                        onClick={() => void handleAction(org, "VERIFY")}
                        className="btn-v2 btn-v2--primary btn-v2--sm"
                      >
                        Verify
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === org.id}
                        onClick={() => void handleAction(org, "UNVERIFY")}
                        className="btn-v2 btn-v2--outline btn-v2--sm"
                      >
                        Unverify
                      </button>
                    )}

                    <Link
                      href={`/admin/organizers/${org.id}`}
                      className="btn-v2 btn-v2--outline btn-v2--sm"
                    >
                      Inspect
                    </Link>

                    {!org.isSuspended ? (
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
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === org.id}
                        onClick={() => void handleAction(org, "REACTIVATE")}
                        className="btn-v2 btn-v2--primary btn-v2--sm"
                      >
                        Reactivate
                      </button>
                    )}
                  </div>
                </div>

                {/* Middle Row: Owner & Contact Details */}
                <div className="px-5 py-3.5 border-b border-line grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                      Account Owner
                    </span>
                    <p className="font-semibold text-ink truncate">
                      {ownerFullName}
                    </p>
                    <p className="text-ink-muted break-all">{org.user.email}</p>
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                      Public Contact
                    </span>
                    <p className="font-medium text-ink break-all">
                      {org.contactEmail}
                    </p>
                    <p className="text-ink-muted">
                      {org.contactPhone || "No phone listed"}
                    </p>
                  </div>
                </div>

                {/* Bottom Metrics Strip */}
                <div className="px-5 py-3.5 bg-paper-alt/60 grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                      Events
                    </span>
                    <span className="text-sm font-bold text-ink tabular-nums">
                      {formatCount(org.stats.eventCount)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                      Confirmed Bookings
                    </span>
                    <span className="text-sm font-bold text-ink tabular-nums">
                      {formatCount(org.stats.confirmedBookings)}{" "}
                      <span className="text-xs font-normal text-ink-muted">
                        / {formatCount(org.stats.totalBookings)}
                      </span>
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                      Gross Volume
                    </span>
                    <span className="text-sm font-bold text-ink tabular-nums">
                      {formatNgn(org.stats.grossVolume)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                      Payout Accounts
                    </span>
                    <span className="text-sm font-bold text-ink tabular-nums">
                      {formatCount(org.stats.paymentAccountCount)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                      Staff
                    </span>
                    <span className="text-sm font-bold text-ink tabular-nums">
                      {formatCount(org.stats.staffCount)}
                    </span>
                  </div>
                </div>

                {org.isSuspended && org.suspendedReason && (
                  <div className="px-5 py-2.5 bg-critical/10 border-t border-critical/25 text-xs text-critical">
                    <strong>Suspension reason:</strong> {org.suspendedReason}
                  </div>
                )}
              </div>
            );
          })}

          <TablePagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            total={pagination.total}
            pageSize={pagination.pageSize}
            onPageChange={setPage}
            itemLabel="organizers"
            variant="card"
          />
        </div>
      )}
    </AdminShell>
  );
}

export default function AdminOrganizersPage() {
  return (
    <Suspense
      fallback={
        <AdminShell
          title="Registered Organizers"
          description="Loading organizers..."
        >
          <div className="h-32 bg-paper-deep rounded-sm animate-pulse" />
        </AdminShell>
      }
    >
      <AdminOrganizersPageContent />
    </Suspense>
  );
}
