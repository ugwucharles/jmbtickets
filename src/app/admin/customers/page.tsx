"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell } from "@/components/admin/admin-shell";
import { formatCount } from "@/lib/format";

interface AdminCustomerRow {
  id: string;
  email: string;
  username: string | null;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: string;
  isActive: boolean;
  emailVerified: string | null;
  createdAt: string;
  bookingsCount: number;
  organizerProfile: {
    id: string;
    organizationName: string;
    isVerified: boolean;
    isSuspended: boolean;
  } | null;
}

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const ROLE_TABS = [
  { key: "CUSTOMER", label: "Customers" },
  { key: "ALL", label: "All Users" },
  { key: "ORGANIZER", label: "Organizers" },
  { key: "STAFF_SCANNER", label: "Scanners" },
  { key: "ADMIN", label: "Admins" },
  { key: "SUPER_ADMIN", label: "Super Admins" },
] as const;

export default function AdminCustomersPage() {
  const [role, setRole] = useState<string>("CUSTOMER");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [users, setUsers] = useState<AdminCustomerRow[]>([]);
  const [countsByRole, setCountsByRole] = useState<Record<string, number>>({});
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [role, appliedSearch]);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("role", role);
      params.set("page", String(page));
      params.set("pageSize", "25");
      if (appliedSearch.trim()) {
        params.set("search", appliedSearch.trim());
      }

      const res = await fetch(`/api/admin/customers?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to load customers.");
      }

      setUsers(json.data?.users || []);
      setCountsByRole(json.data?.countsByRole || {});
      if (json.meta) {
        setPagination({
          page: json.meta.page ?? page,
          pageSize: json.meta.pageSize ?? 25,
          total: json.meta.total ?? 0,
          totalPages: json.meta.totalPages ?? 1,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [role, page, appliedSearch]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  return (
    <AdminShell
      title="Registered Customers"
      description="View registered customer accounts or switch role filters to inspect every account on the platform."
      actions={
        <Link href="/admin" className="btn-v2 btn-v2--outline btn-v2--sm">
          ← Back to Dashboard
        </Link>
      }
    >
      <div className="space-y-5">
        {/* Role Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          {ROLE_TABS.map((tab) => {
            const count = countsByRole[tab.key];
            const active = role === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setRole(tab.key)}
                className={`px-3.5 py-1.5 rounded-sm text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                  active
                    ? "bg-ink text-white"
                    : "bg-paper text-ink-soft border border-line hover:border-ink hover:text-ink"
                }`}
              >
                {tab.label}
                {typeof count === "number" ? ` (${count.toLocaleString()})` : ""}
              </button>
            );
          })}
        </div>

        {/* Search Bar */}
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2 max-w-xl">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name, email, username, or phone..."
            className="field-v2 bg-paper flex-1 min-w-[220px]"
          />
          <button type="submit" className="btn-v2 btn-v2--primary btn-v2--sm">
            Search
          </button>
          {appliedSearch && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setAppliedSearch("");
              }}
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              Clear
            </button>
          )}
        </form>

        {error && (
          <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}

        {/* Table */}
        <div className="card-v2 bg-paper overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-line bg-paper-alt text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4 text-right">Bookings</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {loading ? (
                  [1, 2, 3, 4, 5].map((i) => (
                    <tr key={i} className="animate-pulse">
                      <td colSpan={6} className="py-4 px-4">
                        <div className="h-5 bg-paper-deep rounded w-full" />
                      </td>
                    </tr>
                  ))
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 px-4 text-center text-ink-muted">
                      No matching accounts found.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-paper-alt/60 transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-ink">
                          {`${u.firstName} ${u.lastName}`.trim() || "—"}
                        </p>
                        {u.username && (
                          <p className="text-xs text-ink-muted">@{u.username}</p>
                        )}
                        {u.organizerProfile && (
                          <Link
                            href={`/admin/organizers/${u.organizerProfile.id}`}
                            className="text-xs font-semibold text-accent hover:underline"
                          >
                            {u.organizerProfile.organizationName} →
                          </Link>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="text-ink break-all">{u.email}</p>
                        {u.phone && (
                          <p className="text-xs text-ink-muted">{u.phone}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="badge-v2 badge-v2--neutral">
                          {u.role.replace("_", " ")}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-semibold text-ink tabular-nums">
                        {formatCount(u.bookingsCount)}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col gap-0.5">
                          <span
                            className={
                              u.isActive
                                ? "badge-v2 badge-v2--positive"
                                : "badge-v2 badge-v2--critical"
                            }
                          >
                            {u.isActive ? "Active" : "Disabled"}
                          </span>
                          <span className="text-[11px] text-ink-muted">
                            {u.emailVerified ? "Email verified" : "Unverified"}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right text-xs text-ink-muted whitespace-nowrap">
                        {new Date(u.createdAt).toLocaleDateString("en-NG", {
                          month: "short",
                          day: "2-digit",
                          year: "numeric",
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {pagination.totalPages > 1 && (
            <div className="px-4 py-3 border-t border-line flex items-center justify-between text-xs bg-paper-alt">
              <span className="text-ink-muted">
                Showing page {pagination.page} of {pagination.totalPages} (
                {pagination.total.toLocaleString()} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={pagination.page <= 1}
                  className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
                >
                  ← Previous
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPage((p) => Math.min(pagination.totalPages, p + 1))
                  }
                  disabled={pagination.page >= pagination.totalPages}
                  className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
                >
                  Next →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
