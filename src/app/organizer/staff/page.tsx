"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import {
  HireGateRepEventOption,
  HireGateRepsModal,
} from "@/components/scanner/hire-gate-reps-modal";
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
    startsAt: string;
  }>;
}

interface GateRepOrderRow {
  id: string;
  orderReference: string;
  repCount: number;
  unitPriceNgn: number;
  totalAmountNgn: number;
  contactPhone: string;
  notes: string | null;
  status: "PENDING" | "PAID" | "ASSIGNED" | "COMPLETED" | "FAILED";
  paidAt: string | null;
  assignedAt: string | null;
  createdAt: string;
  event?: {
    id: string;
    title: string;
    startsAt: string;
  };
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

function orderStatusBadge(status: GateRepOrderRow["status"]): {
  label: string;
  cls: string;
} {
  switch (status) {
    case "PAID":
      return { label: "Paid · Awaiting Assignment", cls: "badge-v2 badge-v2--amber" };
    case "ASSIGNED":
      return { label: "Staff Assigned", cls: "badge-v2 badge-v2--positive" };
    case "COMPLETED":
      return { label: "Completed", cls: "badge-v2 badge-v2--positive" };
    case "PENDING":
      return { label: "Pending Payment", cls: "badge-v2 badge-v2--neutral" };
    default:
      return { label: "Failed", cls: "badge-v2 badge-v2--critical" };
  }
}

export default function OrganizerStaffPage() {
  const { user, loading: authLoading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const [staffData, setStaffData] = useState<OrganizerStaffOverview | null>(
    null
  );
  const [repOrders, setRepOrders] = useState<GateRepOrderRow[]>([]);
  const [repEvents, setRepEvents] = useState<HireGateRepEventOption[]>([]);
  const [unitPriceNgn, setUnitPriceNgn] = useState(30_000);
  const [defaultPhone, setDefaultPhone] = useState("");
  const [hireModalOpen, setHireModalOpen] = useState(false);

  const [ordersPage, setOrdersPage] = useState(1);
  const [assignmentsPage, setAssignmentsPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "info" | "success" | "warning" | "error";
    title: string;
    message: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [staffRes, repsRes] = await Promise.all([
        fetch("/api/organizer/staff", {
          credentials: "include",
          cache: "no-store",
        }),
        fetch("/api/organizer/gate-reps", {
          credentials: "include",
          cache: "no-store",
        }),
      ]);

      if (staffRes.status === 401 || repsRes.status === 401) {
        window.location.href = "/login?redirect=/organizer/staff";
        return;
      }

      const [staffJson, repsJson] = await Promise.all([
        staffRes.json(),
        repsRes.json(),
      ]);

      if (staffJson.success) {
        setStaffData(staffJson.data);
      } else {
        setError(staffJson.error?.message || "Failed to load gate staff.");
      }

      if (repsJson.success && repsJson.data) {
        if (typeof repsJson.data.unitPriceNgn === "number") {
          setUnitPriceNgn(repsJson.data.unitPriceNgn);
        }
        setRepOrders(repsJson.data.orders || []);
        setRepEvents(repsJson.data.events || []);
        setDefaultPhone(repsJson.data.defaultContactPhone || "");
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
    void loadAll();
  }, [authLoading, user, canManage, loadAll]);

  useEffect(() => {
    if (authLoading || !user || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const repRef = params.get("rep_ref");
    const verify = params.get("verify_rep") === "1";
    if (!repRef || !verify) return;

    let cancelled = false;
    setBanner({
      tone: "info",
      title: "Verifying payment...",
      message: "Confirming your JMB Gate Representative booking with Paystack.",
    });

    fetch("/api/organizer/gate-reps/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ reference: repRef }),
    })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        if (json.success && json.data?.outcome === "PAID") {
          const ord = json.data.order;
          const repWord =
            ord?.repCount === 1 ? "representative" : "representatives";
          setBanner({
            tone: "success",
            title: `Booking Confirmed (${ord?.orderReference || repRef})`,
            message: `Payment of ${formatNaira(
              ord?.totalAmountNgn || 0
            )} received for ${ord?.repCount || 1} JMB gate ${repWord}${
              ord?.event?.title ? ` for "${ord.event.title}"` : ""
            }. JMB Admin has been notified and will assign your gate scanning team.`,
          });
          void loadAll();
        } else if (json.success && json.data?.outcome === "PENDING") {
          setBanner({
            tone: "warning",
            title: "Payment Pending",
            message:
              "Your payment is still being confirmed by Paystack. Refresh in a moment.",
          });
        } else {
          setBanner({
            tone: "error",
            title: "Payment Not Completed",
            message:
              json.data?.failureReason ||
              json.error?.message ||
              "We could not confirm your Paystack payment.",
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBanner({
            tone: "error",
            title: "Verification Error",
            message: "Unable to verify payment right now. Refresh shortly.",
          });
        }
      })
      .finally(() => {
        if (typeof window !== "undefined") {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("rep_ref");
          cleanUrl.searchParams.delete("verify_rep");
          cleanUrl.searchParams.delete("trxref");
          cleanUrl.searchParams.delete("reference");
          window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, user, loadAll]);

  const pagedOrders = paginateRows(
    repOrders,
    ordersPage,
    DEFAULT_TABLE_PAGE_SIZE
  );
  const pagedAssignments = paginateRows(
    staffData?.assignments ?? [],
    assignmentsPage,
    DEFAULT_TABLE_PAGE_SIZE
  );

  return (
    <OrganizerShell
      title="Team & Gate Staff"
      description={
        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            Hire JMB gate scanning representatives ({formatNaira(unitPriceNgn)}{" "}
            / rep) and track staff assigned to your events.
          </span>
          <button
            type="button"
            onClick={() => setHireModalOpen(true)}
            className="font-semibold text-accent hover:underline cursor-pointer"
          >
            + Hire Gate Representatives
          </button>
        </span>
      }
    >
      <div className="space-y-5">
        {banner && (
          <div
            className={`rounded-xl border px-4 py-3.5 text-sm flex items-start justify-between gap-3 ${
              banner.tone === "success"
                ? "bg-positive-soft border-positive/35 text-positive"
                : banner.tone === "warning"
                ? "bg-amber-tint border-amber/40 text-accent"
                : banner.tone === "error"
                ? "bg-critical-soft border-critical/35 text-critical"
                : "bg-paper-alt border-line text-ink"
            }`}
          >
            <div className="space-y-0.5">
              <p className="font-bold">{banner.title}</p>
              <p className="text-xs opacity-90">{banner.message}</p>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Dismiss notice"
              className="font-bold opacity-70 hover:opacity-100 px-1 cursor-pointer shrink-0"
            >
              ×
            </button>
          </div>
        )}

        {error && (
          <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}

        {/* How Gate Scanning Works Card */}
        <div className="card-v2 p-5 bg-paper flex flex-col md:flex-row md:items-center justify-between gap-4 border-[#f5b93c]/50">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2">
              <span className="badge-v2 badge-v2--amber">
                {formatNaira(unitPriceNgn)} / representative
              </span>
              <span className="text-xs font-semibold text-ink-muted">
                Multiple Gate Scanners
              </span>
            </div>
            <h2 className="font-display text-lg font-bold text-ink">
              Need multiple scanner staff at your event gate?
            </h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              <strong>Scan by Myself</strong> lets you scan tickets free using
              only your organizer account (no extra scanner staff). To have
              multiple scanner staff checking guests in across multiple devices,
              hire JMB Gate Representatives — JMB Admin assigns your scanning
              team once payment is confirmed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setHireModalOpen(true)}
              className="btn-v2 btn-v2--primary btn-v2--sm"
            >
              Hire Representative ({formatNaira(unitPriceNgn)}/rep)
            </button>
            <Link href="/scanner" className="btn-v2 btn-v2--outline btn-v2--sm">
              Open QR Scanner
            </Link>
          </div>
        </div>

        {/* Hired Representative Bookings */}
        <div className="card-v2 bg-paper overflow-hidden">
          <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                Your Gate Representative Bookings ({repOrders.length})
              </h2>
              <p className="text-xs text-ink-muted">
                Paid bookings are routed to JMB Admin for gate staff assignment.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-5">
              <div className="h-24 bg-paper-deep rounded-sm animate-pulse" />
            </div>
          ) : repOrders.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm font-medium text-ink">
                No gate representative bookings yet.
              </p>
              <p className="text-xs text-ink-muted">
                Hire JMB representatives ({formatNaira(unitPriceNgn)} each)
                whenever you need multiple staff scanning at your event.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line bg-paper-alt text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4">Reference</th>
                      <th className="py-3 px-4">Event</th>
                      <th className="py-3 px-4">Reps</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pagedOrders.items.map((ord) => {
                      const badge = orderStatusBadge(ord.status);
                      return (
                        <tr key={ord.id} className="hover:bg-paper-alt/60">
                          <td className="py-3 px-4 font-mono text-xs font-semibold text-ink">
                            {ord.orderReference}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-ink">
                              {ord.event?.title || "Event"}
                            </p>
                            {ord.notes && (
                              <p className="text-xs text-ink-muted truncate max-w-[240px]">
                                {ord.notes}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-semibold text-ink">
                            {ord.repCount}{" "}
                            <span className="text-xs font-normal text-ink-muted">
                              {ord.repCount === 1 ? "rep" : "reps"}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-semibold text-ink">
                            {formatNaira(ord.totalAmountNgn)}
                          </td>
                          <td className="py-3 px-4">
                            <span className={badge.cls}>{badge.label}</span>
                          </td>
                          <td className="py-3 px-4 text-right text-xs text-ink-muted whitespace-nowrap">
                            {new Date(ord.createdAt).toLocaleDateString(
                              "en-NG",
                              {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              }
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-3 border-t border-line">
                <TablePagination
                  page={pagedOrders.page}
                  totalPages={pagedOrders.totalPages}
                  total={pagedOrders.total}
                  pageSize={pagedOrders.pageSize}
                  onPageChange={setOrdersPage}
                  itemLabel="bookings"
                  variant="inline"
                />
              </div>
            </>
          )}
        </div>

        {/* Assigned JMB Gate Staff (Read-Only for Organizer) */}
        <div className="card-v2 p-5 bg-paper space-y-3">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Assigned JMB Gate Staff ({staffData?.assignments.length ?? 0})
            </h2>
            <p className="text-xs text-ink-muted">
              JMB scanner representatives assigned to your events by JMB Admin.
            </p>
          </div>
          {loading ? (
            <div className="h-24 bg-paper-deep rounded-sm animate-pulse" />
          ) : !staffData || staffData.assignments.length === 0 ? (
            <p className="text-sm text-ink-muted">
              No JMB gate scanner staff assigned to your events yet.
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
                        Event:{" "}
                        <strong className="text-ink">
                          {a.event ? a.event.title : "All organizer events"}
                        </strong>
                      </p>
                    </div>
                    <span className="badge-v2 badge-v2--positive self-start sm:self-center">
                      Assigned by JMB
                    </span>
                  </div>
                ))}
              </div>
              <TablePagination
                page={pagedAssignments.page}
                totalPages={pagedAssignments.totalPages}
                total={pagedAssignments.total}
                pageSize={pagedAssignments.pageSize}
                onPageChange={setAssignmentsPage}
                itemLabel="assigned staff"
                variant="inline"
              />
            </>
          )}
        </div>
      </div>

      <HireGateRepsModal
        open={hireModalOpen}
        onClose={() => setHireModalOpen(false)}
        events={
          repEvents.length > 0
            ? repEvents
            : (staffData?.events || []).map((ev) => ({
                id: ev.id,
                title: ev.title,
                startsAt: ev.startsAt,
                status: ev.status,
              }))
        }
        unitPriceNgn={unitPriceNgn}
        defaultContactPhone={defaultPhone}
        returnPath="/organizer/staff"
      />
    </OrganizerShell>
  );
}
