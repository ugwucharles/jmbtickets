"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell } from "@/components/admin/admin-shell";
import { FilterSelect } from "@/components/ui/filter-select";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  TablePagination,
} from "@/components/ui/table-pagination";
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
    pageSize: DEFAULT_TABLE_PAGE_SIZE,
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
      params.set("pageSize", String(DEFAULT_TABLE_PAGE_SIZE));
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
          pageSize: json.meta.pageSize ?? DEFAULT_TABLE_PAGE_SIZE,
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
    >
      <div className="space-y-5">
        {/* Role Selector & Search Bar */}
        <div className="card-v2 p-4 bg-paper">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <FilterSelect
              id="admin-customer-role-select"
              label="Account Role"
              value={role}
              onChange={setRole}
              options={ROLE_TABS.map((tab) => {
                const count = countsByRole[tab.key];
                return {
                  value: tab.key,
                  label:
                    typeof count === "number"
                      ? `${tab.label} (${count.toLocaleString()})`
                      : tab.label,
                };
              })}
              className="w-full sm:w-56"
            />

            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-wrap gap-2 flex-1"
            >
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by name, email, username, or phone..."
                className="field-v2 bg-paper flex-1 min-w-[200px]"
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
          </div>
        </div>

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

          <TablePagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            total={pagination.total}
            pageSize={pagination.pageSize}
            onPageChange={setPage}
            itemLabel="accounts"
            variant="footer"
          />
        </div>
      </div>
    </AdminShell>
  );
}
