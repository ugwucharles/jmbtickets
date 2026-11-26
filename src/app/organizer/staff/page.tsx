"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import {
  canUserManageEvents,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

interface OrganizerStaffOverview {
  assignments: Array<{
    id: string;
    userId: string;
    eventId: string | null;
    createdAt: string;
    user: { id: string; email: string; firstName: string; lastName: string };
    event: { id: string; title: string } | null;
  }>;
  events: Array<{
    id: string;
    title: string;
    status: string;
  }>;
}

export default function OrganizerStaffPage() {
  const { user, loading: authLoading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const [data, setData] = useState<OrganizerStaffOverview | null>(null);
  const [assignmentsPage, setAssignmentsPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState("");
  const [eventId, setEventId] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/organizer/staff", {
        credentials: "include",
      });
      if (res.status === 401) {
        window.location.href = "/login?redirect=/organizer/staff";
        return;
      }
      const json = await res.json();
      if (json.success) {
        setData(json.data);
      } else {
        setError(json.error?.message || "Failed to load staff assignments.");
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
      window.location.href = "/login?redirect=/organizer/staff";
      return;
    }
    if (!canManage) {
      setLoading(false);
      return;
    }
    void loadStaff();
  }, [authLoading, user, canManage, loadStaff]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/organizer/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: email.trim(),
          eventId: eventId || null,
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
          detailMsg || json.error?.message || "Unable to assign staff scanner."
        );
        return;
      }
      setSuccessMsg("Scanner staff assigned successfully.");
      setEmail("");
      setFirstName("");
      setLastName("");
      setPassword("");
      setEventId("");
      await loadStaff();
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
      const res = await fetch(`/api/organizer/staff/${assignmentId}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Unable to remove staff assignment.");
        return;
      }
      setSuccessMsg("Staff assignment removed.");
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <OrganizerShell
      title="Team & Scanner Staff"
      description="Assign check-in staff strictly to your own events or organization."
      actions={
        <Link href="/scanner" className="btn-v2 btn-v2--primary btn-v2--sm">
          Open QR Scanner
        </Link>
      }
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

        <form onSubmit={handleAssign} className="card-v2 p-5 bg-paper space-y-4">
          <h2 className="font-display text-lg font-bold text-ink">
            Assign Check-In Staff
          </h2>
          <p className="text-xs text-ink-muted">
            Provide an existing STAFF_SCANNER email, or include name & password to
            create a new STAFF_SCANNER account for your team.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                Staff Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="gate-staff@company.ng"
                className="input-v2 w-full"
                required
              />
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
                <option value="">All of my events</option>
                {(data?.events || []).map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} ({ev.status})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                First Name (if new)
              </label>
              <input
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Chidi"
                className="input-v2 w-full"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                Last Name (if new)
              </label>
              <input
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Nwosu"
                className="input-v2 w-full"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                Password (if new)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars, Aa1"
                className="input-v2 w-full"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="btn-v2 btn-v2--primary btn-v2--sm"
          >
            {busy ? "Saving..." : "Assign Staff Member"}
          </button>
        </form>

        <div className="card-v2 p-5 bg-paper space-y-3">
          <h2 className="font-display text-lg font-bold text-ink">
            Assigned Scanner Staff ({data?.assignments.length ?? 0})
          </h2>
          {loading ? (
            <div className="h-24 bg-paper-deep rounded-sm animate-pulse" />
          ) : !data || data.assignments.length === 0 ? (
            <p className="text-sm text-ink-muted">
              No staff scanners assigned yet.
            </p>
          ) : (
            (() => {
              const pagedAssignments = paginateRows(
                data.assignments,
                assignmentsPage,
                DEFAULT_TABLE_PAGE_SIZE
              );
              return (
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
                            Scope:{" "}
                            {a.event ? a.event.title : "All organizer events"}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemove(a.id)}
                          className="btn-v2 btn-v2--outline btn-v2--sm text-critical border-critical/40 self-start sm:self-center"
                        >
                          Remove Access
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
                    itemLabel="staff assignments"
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
