"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";

interface StaffOverviewResponse {
  assignments: Array<{
    id: string;
    userId: string;
    organizerId: string;
    eventId: string | null;
    createdAt: string;
    user: { id: string; email: string; firstName: string; lastName: string };
    organizer: { id: string; organizationName: string };
    event: { id: string; title: string } | null;
  }>;
  staffAccounts: Array<{
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    isActive: boolean;
    assignmentCount: number;
    scanCount: number;
  }>;
  organizers: Array<{
    id: string;
    organizationName: string;
    isSuspended: boolean;
  }>;
  events: Array<{
    id: string;
    title: string;
    organizerId: string;
    status: string;
  }>;
}

export default function AdminStaffManagementPage() {
  const [data, setData] = useState<StaffOverviewResponse | null>(null);
  const [assignmentsPage, setAssignmentsPage] = useState(1);
  const [accountsPage, setAccountsPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [organizerId, setOrganizerId] = useState("");
  const [eventId, setEventId] = useState("");
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/staff", { credentials: "include" });
      const json = await res.json();
      if (json.success) {
        setData(json.data);
        if (!organizerId && json.data.organizers.length > 0) {
          setOrganizerId(json.data.organizers[0].id);
        }
      } else {
        setError(json.error?.message || "Unable to load staff overview.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [organizerId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const organizerEvents = useMemo(() => {
    if (!data || !organizerId) return [];
    return data.events.filter((ev) => ev.organizerId === organizerId);
  }, [data, organizerId]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          organizerId,
          eventId: eventId || null,
          email: email.trim(),
          ...(firstName.trim() ? { firstName: firstName.trim() } : {}),
          ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
          ...(password ? { password } : {}),
        }),
      });
      const json = await res.json();
      if (!json.success) {
        const detailMsg = Array.isArray(json.error?.details)
          ? json.error.details
              .map((d: { field?: string; message?: string }) =>
                d.field ? `${d.field}: ${d.message}` : d.message
              )
              .filter(Boolean)
              .join(" · ")
          : null;
        setError(
          detailMsg || json.error?.message || "Failed to assign staff."
        );
        return;
      }
      const assignedEmail = email.trim().toLowerCase();
      setSuccessMsg(
        `Staff scanner assigned (${assignedEmail}). They can sign in at /login and open /scanner immediately.`
      );
      setEmail("");
      setFirstName("");
      setLastName("");
      setPassword("");
      setEventId("");
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (assignmentId: string) => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/admin/staff/${assignmentId}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Failed to remove assignment.");
        return;
      }
      setSuccessMsg("Staff assignment removed.");
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell
      title="Staff & Scanner Management"
      description="Assign STAFF_SCANNER accounts to organizers and specific events across the platform."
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

      {/* Assignment Form */}
      <form
        onSubmit={handleAssign}
        className="card-v2 p-5 bg-paper space-y-4"
      >
        <h2 className="font-display text-lg font-bold text-ink">
          Assign Scanner Staff
        </h2>
        <p className="text-xs text-ink-muted">
          Enter an existing STAFF_SCANNER email to assign directly, or fill name &
          password to provision a new STAFF_SCANNER account and assign it in one step.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-semibold text-ink block mb-1">
              Organizer
            </label>
            <select
              value={organizerId}
              onChange={(e) => {
                setOrganizerId(e.target.value);
                setEventId("");
              }}
              className="input-v2 w-full"
              required
            >
              {(data?.organizers || []).map((org) => (
                <option key={org.id} value={org.id}>
                  {org.organizationName}
                  {org.isSuspended ? " (Suspended)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">
              Event Scope (Optional)
            </label>
            <select
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
              className="input-v2 w-full"
            >
              <option value="">All events for organizer</option>
              {organizerEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} ({ev.status})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">
              Staff Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="scanner@organizer.ng"
              className="input-v2 w-full"
              required
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">
              First Name (optional)
            </label>
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="Ada (optional)"
              className="input-v2 w-full"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">
              Last Name (optional)
            </label>
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Okafor (optional)"
              className="input-v2 w-full"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">
              Password (if new — min 6 chars)
            </label>
            <div className="flex gap-1.5">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="input-v2 w-full"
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
        </div>

        <button
          type="submit"
          disabled={busy || !organizerId}
          className="btn-v2 btn-v2--primary btn-v2--sm"
        >
          {busy ? "Assigning..." : "Create Staff Assignment"}
        </button>
      </form>

      {/* Active Assignments Table */}
      {(() => {
        const pagedAssignments = paginateRows(
          data?.assignments ?? [],
          assignmentsPage,
          DEFAULT_TABLE_PAGE_SIZE
        );
        const pagedStaffAccounts = paginateRows(
          data?.staffAccounts ?? [],
          accountsPage,
          DEFAULT_TABLE_PAGE_SIZE
        );
        return (
          <>
            <div className="card-v2 p-5 bg-paper space-y-3">
              <h2 className="font-display text-lg font-bold text-ink">
                Active Staff Assignments ({data?.assignments.length ?? 0})
              </h2>
              {loading ? (
                <div className="h-24 bg-paper-deep rounded-sm animate-pulse" />
              ) : !data || data.assignments.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  No active staff assignments yet.
                </p>
              ) : (
                <>
                  <div className="divide-y divide-line text-sm">
                    {pagedAssignments.items.map((a) => (
                      <div
                        key={a.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div>
                          <p className="font-semibold text-ink">
                            {a.user.firstName} {a.user.lastName}{" "}
                            <span className="text-xs font-normal text-ink-muted">
                              ({a.user.email})
                            </span>
                          </p>
                          <p className="text-xs text-ink-muted">
                            Organizer:{" "}
                            <strong className="text-ink">
                              {a.organizer.organizationName}
                            </strong>{" "}
                            · Scope:{" "}
                            {a.event ? a.event.title : "All organizer events"}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemove(a.id)}
                          className="btn-v2 btn-v2--outline btn-v2--sm text-critical border-critical/40 self-start sm:self-center"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                  <TablePagination
                    page={pagedAssignments.page}
                    totalPages={pagedAssignments.totalPages}
                    total={pagedAssignments.total}
                    pageSize={pagedAssignments.pageSize}
                    onPageChange={setAssignmentsPage}
                    itemLabel="assignments"
                    variant="inline"
                  />
                </>
              )}
            </div>

            {/* Staff Accounts Overview */}
            <div className="card-v2 p-5 bg-paper space-y-3">
              <h2 className="font-display text-lg font-bold text-ink">
                Registered Scanner Accounts ({data?.staffAccounts.length ?? 0})
              </h2>
              {data && data.staffAccounts.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                    {pagedStaffAccounts.items.map((staff) => (
                      <div
                        key={staff.id}
                        className="p-3 rounded-sm bg-paper-alt border border-line flex justify-between items-center gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-ink truncate">
                            {staff.firstName} {staff.lastName}
                          </p>
                          <p className="text-xs text-ink-muted truncate">
                            {staff.email}
                          </p>
                        </div>
                        <div className="text-right text-xs text-ink-muted shrink-0">
                          <p>{staff.assignmentCount} assignments</p>
                          <p>{staff.scanCount} scans</p>
                        </div>
                      </div>
                    ))}
                  </div>
                  <TablePagination
                    page={pagedStaffAccounts.page}
                    totalPages={pagedStaffAccounts.totalPages}
                    total={pagedStaffAccounts.total}
                    pageSize={pagedStaffAccounts.pageSize}
                    onPageChange={setAccountsPage}
                    itemLabel="scanner accounts"
                    variant="inline"
                  />
                </>
              ) : (
                <p className="text-sm text-ink-muted">
                  No STAFF_SCANNER accounts found.
                </p>
              )}
            </div>
          </>
        );
      })()}
    </AdminShell>
  );
}
