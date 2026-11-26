"use client";

import { useCallback, useEffect, useState } from "react";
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
  const [feedback, setFeedback] = useState<string | null>(null);

  // Add Category modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/categories", {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setCategories(json.data?.categories || []);
      } else {
        setError(json.error?.message || "Unable to load event categories.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (trimmed.length < 2) {
      setAddError("Category name must be at least 2 characters.");
      return;
    }

    setSaving(true);
    setAddError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/categories", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to add category.");
      }
      setFeedback(`Category "${json.data?.name || trimmed}" added.`);
      setNewCategoryName("");
      setAddModalOpen(false);
      await loadCategories();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSaving(false);
    }
  };

  const pagedCategories = paginateRows(
    categories,
    page,
    DEFAULT_TABLE_PAGE_SIZE
  );

  return (
    <AdminShell
      title="Event Categories"
      description={
        <div className="space-y-1.5">
          <p>
            Platform event categories with live event counts and booking activity.
          </p>
          <button
            type="button"
            onClick={() => {
              setNewCategoryName("");
              setAddError(null);
              setAddModalOpen(true);
            }}
            className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
          >
            + Add Category
          </button>
        </div>
      }
    >
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {feedback && (
        <div className="p-4 rounded-sm bg-positive/10 border border-positive/30 text-sm text-positive flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Dismiss
          </button>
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
                [1, 2, 3, 4, 5].map((i) => (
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

      {/* Add Category Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-category-title"
            className="w-full max-w-md card-v2 bg-paper p-6 shadow-2xl border border-line-strong space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <h2
                  id="add-category-title"
                  className="font-display text-lg font-bold text-ink"
                >
                  Add Event Category
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  New categories become available immediately when creating or editing events.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="text-ink-muted hover:text-ink font-bold cursor-pointer"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            {addError && (
              <div className="p-3 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical">
                {addError}
              </div>
            )}

            <form onSubmit={(e) => void handleAddCategory(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="new-category-name"
                  className="label-v2 text-xs"
                >
                  Category Name *
                </label>
                <input
                  id="new-category-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  autoFocus
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="e.g. Sports, Nightlife, Tech & Workshops"
                  className="field-v2 bg-paper text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-line">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setAddModalOpen(false)}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-v2 btn-v2--primary btn-v2--sm"
                >
                  {saving ? "Adding..." : "Add Category"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
