"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { formatCount } from "@/lib/format";

interface CategoryRow {
  name: string;
  isStandard: boolean;
  totalEvents: number;
  publishedEvents: number;
  draftEvents: number;
  completedEvents: number;
  totalBookings: number;
}

export default function AdminCategoriesPage() {
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/categories", { credentials: "include", cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (json.success) {
          setCategories(json.data?.categories || []);
        } else {
          setError(json.error?.message || "Unable to load event categories.");
        }
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Network error")
      )
      .finally(() => setLoading(false));
  }, []);

  const pagedCategories = paginateRows(
    categories,
    page,
    DEFAULT_TABLE_PAGE_SIZE
  );

  return (
    <AdminShell
      title="Event Categories"
      description="Platform event categories with live event counts and booking activity."
      actions={
        <>
          <Link href="/admin" className="btn-v2 btn-v2--outline btn-v2--sm">
            ← Back to Dashboard
          </Link>
          <Link href="/admin/events" className="btn-v2 btn-v2--primary btn-v2--sm">
            Manage Events
          </Link>
        </>
      }
    >
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      <div className="card-v2 bg-paper overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-line bg-paper-alt text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4 text-right">Total Events</th>
                <th className="py-3 px-4 text-right">Published</th>
                <th className="py-3 px-4 text-right">Completed</th>
                <th className="py-3 px-4 text-right">Draft</th>
                <th className="py-3 px-4 text-right">Bookings</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                [1, 2, 3, 4, 5, 6].map((i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={8} className="py-4 px-4">
                      <div className="h-5 bg-paper-deep rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : categories.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-4 text-center text-ink-muted">
                    No categories found.
                  </td>
                </tr>
              ) : (
                pagedCategories.items.map((cat) => (
                  <tr
                    key={cat.name}
                    className="hover:bg-paper-alt/60 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-semibold text-ink">
                      {cat.name}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={
                          cat.isStandard
                            ? "badge-v2 badge-v2--amber"
                            : "badge-v2 badge-v2--neutral"
                        }
                      >
                        {cat.isStandard ? "Platform Default" : "Custom"}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-ink tabular-nums">
                      {formatCount(cat.totalEvents)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-positive tabular-nums">
                      {formatCount(cat.publishedEvents)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-ink-soft tabular-nums">
                      {formatCount(cat.completedEvents)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-ink-muted tabular-nums">
                      {formatCount(cat.draftEvents)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-ink tabular-nums">
                      {formatCount(cat.totalBookings)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <Link
                        href={`/events?category=${encodeURIComponent(cat.name)}`}
                        className="text-xs font-bold text-accent hover:underline"
                      >
                        View Public →
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {!loading && (
          <TablePagination
            page={pagedCategories.page}
            totalPages={pagedCategories.totalPages}
            total={pagedCategories.total}
            pageSize={pagedCategories.pageSize}
            onPageChange={setPage}
            itemLabel="categories"
            variant="footer"
          />
        )}
      </div>
    </AdminShell>
  );
}
