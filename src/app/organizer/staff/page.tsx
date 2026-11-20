"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";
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
        setError(json.error?.message || "Unable to assign staff scanner.");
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

  if (authLoading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-12">
          <div className="card-v2 p-8 bg-paper animate-pulse h-40" />
        </main>
      </div>
    );
  }

  if (user && !canManage) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-16">
          <div className="max-w-lg mx-auto card-v2 p-8 bg-paper text-center space-y-4 border-critical/40">
            <span className="badge-v2 badge-v2--critical">403 Access Denied</span>
            <h1 className="font-display text-2xl font-bold text-ink">
              Organizer Access Required
            </h1>
            <p className="text-sm text-ink-muted">
              Team &amp; staff management is only available to event organizers and
              administrators.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              {user.role === "STAFF_SCANNER" ? (
                <Link href="/scanner" className="btn-v2 btn-v2--primary btn-v2--sm">
                  Go to QR Scanner
                </Link>
              ) : (
                <Link href="/events" className="btn-v2 btn-v2--primary btn-v2--sm">
                  Browse Events
                </Link>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />
      <main className="flex-1 v2-container py-8 sm:py-12 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
              Team & Scanner Staff
            </h1>
            <p className="text-sm text-ink-muted mt-1">
              Assign check-in staff strictly to your own events or organization.
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href="/organizer/dashboard"
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              ← Dashboard
            </Link>
            <Link href="/scanner" className="btn-v2 btn-v2--primary btn-v2--sm">
              Open QR Scanner
            </Link>
          </div>
        </div>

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
            <div className="divide-y divide-line text-sm">
              {data.assignments.map((a) => (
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
                      Scope: {a.event ? a.event.title : "All organizer events"}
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
          )}
        </div>
      </main>
    </div>
  );
}
