"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import { formatCount } from "@/lib/format";

interface TagOrderRow {
  id: string;
  orderReference: string;
  paystackReference: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPriceNgn: number;
  totalAmountNgn: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryAddress: string;
  city: string;
  notes: string | null;
  status: "PENDING" | "PAID" | "FAILED";
  paidAt: string | null;
  createdAt: string;
}

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const STATUS_TABS = [
  { key: "ALL", label: "All Orders" },
  { key: "PAID", label: "Paid" },
  { key: "PENDING", label: "Pending" },
  { key: "FAILED", label: "Failed" },
] as const;

function statusBadgeClass(status: string): string {
  if (status === "PAID") return "badge-v2 badge-v2--positive";
  if (status === "PENDING") return "badge-v2 badge-v2--amber";
  return "badge-v2 badge-v2--critical";
}

export default function AdminTagOrdersPage() {
  const [status, setStatus] = useState<string>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [orders, setOrders] = useState<TagOrderRow[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const requested = new URLSearchParams(window.location.search)
      .get("status")
      ?.trim()
      .toUpperCase();
    if (requested === "PAID" || requested === "PENDING" || requested === "FAILED") {
      setStatus(requested);
    }
  }, []);

  useEffect(() => {
    setPage(1);
  }, [status, appliedSearch]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("status", status);
      params.set("page", String(page));
      params.set("pageSize", "25");
      if (appliedSearch.trim()) {
        params.set("search", appliedSearch.trim());
      }

      const res = await fetch(`/api/admin/tag-orders?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to load tag orders.");
      }

      setOrders(json.data || []);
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
  }, [status, page, appliedSearch]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  return (
    <AdminShell
      title="Tag Orders"
      description="Wristband and event access tag orders placed on JMBTicket."
      actions={
        <>
          <Link href="/admin" className="btn-v2 btn-v2--outline btn-v2--sm">
            ← Back to Dashboard
          </Link>
          <Link href="/admin/tags" className="btn-v2 btn-v2--primary btn-v2--sm">
            View Tags Catalog
          </Link>
        </>
      }
    >
      <div className="space-y-5">
        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatus(tab.key)}
              className={`px-3.5 py-1.5 rounded-sm text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                status === tab.key
                  ? "bg-ink text-white"
                  : "bg-paper text-ink-soft border border-line hover:border-ink hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search Bar */}
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2 max-w-xl">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by order ref, customer, phone, city, or product..."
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

        {/* Orders Table */}
        <div className="card-v2 bg-paper overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-line bg-paper-alt text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">Order Ref</th>
                  <th className="py-3 px-4">Product & Qty</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Delivery</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {loading ? (
                  [1, 2, 3, 4].map((i) => (
                    <tr key={i} className="animate-pulse">
                      <td colSpan={7} className="py-4 px-4">
                        <div className="h-5 bg-paper-deep rounded w-full" />
                      </td>
                    </tr>
                  ))
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-4 text-center text-ink-muted">
                      No tag orders found.
                    </td>
                  </tr>
                ) : (
                  orders.map((order) => (
                    <tr
                      key={order.id}
                      className="hover:bg-paper-alt/60 transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <p className="font-mono text-xs font-bold text-ink">
                          {order.orderReference}
                        </p>
                        <p className="font-mono text-[11px] text-ink-muted">
                          {order.paystackReference}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-ink">
                          {order.productName}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {formatCount(order.quantity)} pack
                          {order.quantity === 1 ? "" : "s"} ×{" "}
                          {formatNgn(order.unitPriceNgn)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-ink">
                          {order.customerName}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {order.customerEmail}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {order.customerPhone}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <p className="text-xs text-ink">
                          {order.deliveryAddress}
                        </p>
                        <p className="text-xs font-semibold text-ink-muted">
                          {order.city}
                        </p>
                        {order.notes && (
                          <p className="text-[11px] text-ink-faint mt-0.5 truncate">
                            Note: {order.notes}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-bold text-ink tabular-nums whitespace-nowrap">
                        {formatNgn(order.totalAmountNgn)}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={statusBadgeClass(order.status)}>
                          {order.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right text-xs text-ink-muted whitespace-nowrap">
                        {new Date(order.createdAt).toLocaleDateString("en-NG", {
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
