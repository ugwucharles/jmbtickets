"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import { FilterSelect } from "@/components/ui/filter-select";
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

interface AdminGateRepOrderRow {
  id: string;
  orderReference: string;
  organizerId: string;
  eventId: string;
  repCount: number;
  unitPriceNgn: number;
  totalAmountNgn: number;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string | null;
  status: "PENDING" | "PAID" | "ASSIGNED" | "COMPLETED" | "FAILED";
  paidAt: string | null;
  assignedAt: string | null;
  createdAt: string;
  organizer?: {
    id: string;
    organizationName: string;
  };
  event?: {
    id: string;
    title: string;
    startsAt: string;
  };
}

interface AdminGateRepsResponse {
  unitPriceNgn: number;
  currency: string;
  stats: {
    paidOrdersCount: number;
    totalRepsBooked: number;
    totalRevenueNgn: number;
  };
  orders: AdminGateRepOrderRow[];
}

const ORDER_STATUS_OPTIONS = [
  { value: "ALL", label: "All Bookings" },
  { value: "PAID", label: "Paid (Awaiting Staff)" },
  { value: "ASSIGNED", label: "Assigned" },
  { value: "COMPLETED", label: "Completed" },
  { value: "PENDING", label: "Pending" },
  { value: "FAILED", label: "Failed" },
];

function gateRepStatusBadge(status: AdminGateRepOrderRow["status"]): {
  label: string;
  cls: string;
} {
  switch (status) {
    case "PAID":
      return { label: "Paid · Assign Staff", cls: "badge-v2 badge-v2--amber" };
    case "ASSIGNED":
      return { label: "Assigned", cls: "badge-v2 badge-v2--positive" };
    case "COMPLETED":
      return { label: "Completed", cls: "badge-v2 badge-v2--positive" };
    case "PENDING":
      return { label: "Pending", cls: "badge-v2 badge-v2--neutral" };
    default:
      return { label: "Failed", cls: "badge-v2 badge-v2--critical" };
  }
}

export default function AdminStaffManagementPage() {
  const assignFormRef = useRef<HTMLFormElement | null>(null);

  const [data, setData] = useState<StaffOverviewResponse | null>(null);
  const [gateReps, setGateReps] = useState<AdminGateRepsResponse | null>(null);
  const [repStatusFilter, setRepStatusFilter] = useState("ALL");
  const [repSearch, setRepSearch] = useState("");
  const [repOrdersPage, setRepOrdersPage] = useState(1);
  const [editingRate, setEditingRate] = useState(false);
  const [rateInput, setRateInput] = useState("30000");
  const [rateBusy, setRateBusy] = useState(false);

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

  const loadGateReps = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (repStatusFilter !== "ALL") params.set("status", repStatusFilter);
      if (repSearch.trim()) params.set("search", repSearch.trim());
      const res = await fetch(`/api/admin/gate-reps?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setGateReps(json.data);
        setRateInput(String(json.data.unitPriceNgn ?? 30000));
      }
    } catch {
      // Non-fatal
    }
  }, [repStatusFilter, repSearch]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/staff", {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setData(json.data);
        setOrganizerId((prev) =>
          prev || json.data.organizers[0]?.id || ""
        );
      } else {
        setError(json.error?.message || "Unable to load staff overview.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    setRepOrdersPage(1);
    void loadGateReps();
  }, [loadGateReps]);

  const organizerEvents = useMemo(() => {
    if (!data || !organizerId) return [];
    return data.events.filter((ev) => ev.organizerId === organizerId);
  }, [data, organizerId]);

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(rateInput);
    if (!Number.isFinite(parsed) || parsed < 1000) {
      setError("Enter a valid rate (minimum ₦1,000 per representative).");
      return;
    }
    setRateBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/admin/gate-reps", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ unitPriceNgn: Math.round(parsed) }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error?.message || "Failed to update representative rate.");
        return;
      }
      setEditingRate(false);
      setSuccessMsg(
        `Updated Gate Representative rate to ${formatNgn(json.data.unitPriceNgn)} per representative.`
      );
      await loadGateReps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setRateBusy(false);
    }
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    status: AdminGateRepOrderRow["status"]
  ) => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/admin/gate-reps/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error?.message || "Unable to update booking status.");
        return;
      }
      setSuccessMsg(
        `Booking ${json.data.orderReference} updated to ${status}.`
      );
      await loadGateReps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const handlePrefillAssignFromOrder = (order: AdminGateRepOrderRow) => {
    setOrganizerId(order.organizerId);
    setEventId(order.eventId);
    setSuccessMsg(
      `Ready to assign ${order.repCount} gate ${
        order.repCount === 1 ? "rep" : "reps"
      } for "${order.event?.title || "Event"}" (${
        order.organizer?.organizationName || order.contactName
      }).`
    );
    assignFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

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

  const pagedRepOrders = paginateRows(
    gateReps?.orders ?? [],
    repOrdersPage,
    DEFAULT_TABLE_PAGE_SIZE
  );

  return (
    <AdminShell
      title="Staff & Scanner Management"
      description="Manage hired JMB Gate Representative bookings and assign STAFF_SCANNER accounts to events."
    >
      <div className="space-y-5">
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

        {/* Hired Gate Representative Bookings & Rate Control */}
        <div className="card-v2 bg-paper overflow-hidden">
          <div className="p-5 border-b border-line flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-ink">
                  Hired Gate Representative Bookings (
                  {gateReps?.orders.length ?? 0})
                </h2>
                <span className="badge-v2 badge-v2--amber">
                  {formatNgn(gateReps?.unitPriceNgn ?? 30000)} / rep
                </span>
              </div>
              <p className="text-xs text-ink-muted">
                Organizers who pay for JMB gate scanning representatives appear
                here. Click <strong>Assign Staff</strong> to pre-fill their
                event below.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {gateReps && (
                <div className="flex items-center gap-4 text-xs border border-line rounded-lg px-3.5 py-2 bg-paper-alt">
                  <div>
                    <span className="text-ink-muted block">Paid Reps</span>
                    <strong className="text-ink font-display text-sm">
                      {gateReps.stats.totalRepsBooked}
                    </strong>
                  </div>
                  <div className="h-6 w-px bg-line" />
                  <div>
                    <span className="text-ink-muted block">Revenue</span>
                    <strong className="text-ink font-display text-sm">
                      {formatNgn(gateReps.stats.totalRevenueNgn)}
                    </strong>
                  </div>
                </div>
              )}

              {editingRate ? (
                <form
                  onSubmit={handleSaveRate}
                  className="flex items-center gap-2"
                >
                  <input
                    type="number"
                    min={1000}
                    max={1000000}
                    step={500}
                    value={rateInput}
                    onChange={(e) => setRateInput(e.target.value)}
                    className="input-v2 w-28 text-sm"
                    aria-label="Rate per representative in NGN"
                  />
                  <button
                    type="submit"
                    disabled={rateBusy}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    {rateBusy ? "Saving..." : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingRate(false)}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingRate(true)}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Edit Rep Rate
                </button>
              )}
            </div>
          </div>

          <div className="p-4 border-b border-line bg-paper-alt/50 flex flex-col sm:flex-row sm:items-end gap-3">
            <FilterSelect
              id="admin-gate-rep-status"
              label="Booking Status"
              value={repStatusFilter}
              onChange={setRepStatusFilter}
              options={ORDER_STATUS_OPTIONS}
              className="w-full sm:w-52"
            />
            <div className="flex-1 flex gap-2">
              <input
                type="text"
                value={repSearch}
                onChange={(e) => setRepSearch(e.target.value)}
                placeholder="Search by reference, organizer, event, or phone..."
                className="input-v2 flex-1"
              />
              {repSearch && (
                <button
                  type="button"
                  onClick={() => setRepSearch("")}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {!gateReps || gateReps.orders.length === 0 ? (
            <div className="p-6 text-center text-sm text-ink-muted">
              No gate representative bookings match the current filter.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line bg-paper-alt text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4">Ref</th>
                      <th className="py-3 px-4">Organizer</th>
                      <th className="py-3 px-4">Event</th>
                      <th className="py-3 px-4">Reps</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pagedRepOrders.items.map((ord) => {
                      const badge = gateRepStatusBadge(ord.status);
                      return (
                        <tr key={ord.id} className="hover:bg-paper-alt/50">
                          <td className="py-3 px-4 font-mono text-xs font-semibold text-ink whitespace-nowrap">
                            {ord.orderReference}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-ink">
                              {ord.organizer?.organizationName ||
                                ord.contactName}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {ord.contactPhone} · {ord.contactEmail}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-ink">
                              {ord.event?.title || "Event"}
                            </p>
                            {ord.notes && (
                              <p className="text-xs text-ink-muted max-w-[240px] truncate">
                                {ord.notes}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-semibold text-ink whitespace-nowrap">
                            {ord.repCount}{" "}
                            <span className="text-xs font-normal text-ink-muted">
                              {ord.repCount === 1 ? "rep" : "reps"}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-semibold text-ink whitespace-nowrap">
                            {formatNgn(ord.totalAmountNgn)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className={badge.cls}>{badge.label}</span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handlePrefillAssignFromOrder(ord)}
                                className="btn-v2 btn-v2--primary btn-v2--sm"
                              >
                                Assign Staff
                              </button>
                              {ord.status === "PENDING" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleUpdateOrderStatus(ord.id, "PAID")
                                  }
                                  className="btn-v2 btn-v2--outline btn-v2--sm"
                                >
                                  Mark Paid
                                </button>
                              )}
                              {ord.status === "PAID" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleUpdateOrderStatus(
                                      ord.id,
                                      "ASSIGNED"
                                    )
                                  }
                                  className="btn-v2 btn-v2--outline btn-v2--sm"
                                >
                                  Mark Assigned
                                </button>
                              )}
                              {ord.status === "ASSIGNED" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleUpdateOrderStatus(
                                      ord.id,
                                      "COMPLETED"
                                    )
                                  }
                                  className="btn-v2 btn-v2--outline btn-v2--sm"
                                >
                                  Complete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-3 border-t border-line">
                <TablePagination
                  page={pagedRepOrders.page}
                  totalPages={pagedRepOrders.totalPages}
                  total={pagedRepOrders.total}
                  pageSize={pagedRepOrders.pageSize}
                  onPageChange={setRepOrdersPage}
                  itemLabel="gate rep bookings"
                  variant="inline"
                />
              </div>
            </>
          )}
        </div>

        {/* Assignment Form */}
        <form
          ref={assignFormRef}
          onSubmit={handleAssign}
          className="card-v2 p-5 bg-paper space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-ink">
            Assign Scanner Staff
          </h2>
          <p className="text-xs text-ink-muted">
            Enter an existing STAFF_SCANNER email to assign directly, or fill
            name & password to provision a new STAFF_SCANNER account and assign
            it in one step.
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

        {/* Active Assignments & Registered Scanner Accounts */}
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
      </div>
    </AdminShell>
  );
}
