"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { formatCount } from "@/lib/format";

interface TagProductRow {
  id: string;
  name: string;
  badge: string;
  packLabel: string;
  priceNgn: number;
  image: string;
  description: string;
  totalOrders: number;
  paidOrders: number;
  paidQuantity: number;
  paidRevenueNgn: number;
}

export default function AdminTagsPage() {
  const [tags, setTags] = useState<TagProductRow[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/tags", { credentials: "include", cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (json.success) {
          setTags(json.data?.tags || []);
        } else {
          setError(json.error?.message || "Unable to load tag products.");
        }
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Network error")
      )
      .finally(() => setLoading(false));
  }, []);

  const pagedTags = paginateRows(tags, page, DEFAULT_TABLE_PAGE_SIZE);

  return (
    <AdminShell
      title="Tags & Wristbands"
      description="Active event access tag products with live order volume and revenue."
      actions={
        <>
          <Link href="/admin" className="btn-v2 btn-v2--outline btn-v2--sm">
            ← Back to Dashboard
          </Link>
          <Link href="/admin/tag-orders" className="btn-v2 btn-v2--primary btn-v2--sm">
            View Tag Orders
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
                <th className="py-3 px-4">Tag Product</th>
                <th className="py-3 px-4">Pack</th>
                <th className="py-3 px-4 text-right">Unit Price</th>
                <th className="py-3 px-4 text-right">Total Orders</th>
                <th className="py-3 px-4 text-right">Paid Packs</th>
                <th className="py-3 px-4 text-right">Paid Revenue</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                [1, 2, 3].map((i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={7} className="py-4 px-4">
                      <div className="h-8 bg-paper-deep rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : tags.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center text-ink-muted">
                    No tag products configured.
                  </td>
                </tr>
              ) : (
                pagedTags.items.map((tag) => (
                  <tr
                    key={tag.id}
                    className="hover:bg-paper-alt/60 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={tag.image}
                          alt={tag.name}
                          className="w-12 h-12 rounded-md object-cover border border-line shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{tag.name}</p>
                          <span className="badge-v2 badge-v2--amber">
                            {tag.badge}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-ink-soft whitespace-nowrap">
                      {tag.packLabel}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-ink tabular-nums whitespace-nowrap">
                      {formatNgn(tag.priceNgn)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-ink tabular-nums">
                      {formatCount(tag.totalOrders)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-positive tabular-nums">
                      {formatCount(tag.paidQuantity)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-ink tabular-nums whitespace-nowrap">
                      {formatNgn(tag.paidRevenueNgn)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <Link
                        href="/tags/order"
                        className="text-xs font-bold text-accent hover:underline"
                      >
                        Storefront →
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
            page={pagedTags.page}
            totalPages={pagedTags.totalPages}
            total={pagedTags.total}
            pageSize={pagedTags.pageSize}
            onPageChange={setPage}
            itemLabel="tags"
            variant="footer"
          />
        )}
      </div>
    </AdminShell>
  );
}
