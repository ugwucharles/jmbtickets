"use client";

import { formatCount } from "@/lib/format";

export const DEFAULT_TABLE_PAGE_SIZE = 5;

export interface PaginatedSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
}

export function paginateRows<T>(
  rows: readonly T[],
  page: number,
  pageSize: number = DEFAULT_TABLE_PAGE_SIZE
): PaginatedSlice<T> {
  const safeSize = Math.max(1, pageSize);
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * safeSize;
  const items = rows.slice(startIdx, startIdx + safeSize);
  const rangeStart = total === 0 ? 0 : startIdx + 1;
  const rangeEnd = Math.min(total, startIdx + safeSize);

  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages,
    rangeStart,
    rangeEnd,
  };
}

interface TablePaginationProps {
  page: number;
  totalPages: number;
  total: number;
  pageSize?: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
  variant?: "footer" | "inline" | "card";
}

export function TablePagination({
  page,
  totalPages,
  total,
  pageSize = DEFAULT_TABLE_PAGE_SIZE,
  onPageChange,
  itemLabel = "entries",
  variant = "footer",
}: TablePaginationProps) {
  if (total <= 0) return null;

  const safeTotalPages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, page), safeTotalPages);
  const rangeStart = (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(total, safePage * pageSize);

  const containerClass =
    variant === "card"
      ? "card-v2 px-4 py-3 bg-paper flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted"
      : variant === "inline"
      ? "pt-3 border-t border-line flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted"
      : "px-4 py-3 border-t border-line bg-paper-alt flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted";

  return (
    <div className={containerClass}>
      <span>
        Showing {formatCount(rangeStart)}–{formatCount(rangeEnd)} of{" "}
        {formatCount(total)} {itemLabel}
      </span>
      {safeTotalPages > 1 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(Math.max(1, safePage - 1))}
            className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
          >
            ← Previous
          </button>
          <span className="font-semibold text-ink whitespace-nowrap">
            Page {safePage} of {safeTotalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= safeTotalPages}
            onClick={() => onPageChange(Math.min(safeTotalPages, safePage + 1))}
            className="btn-v2 btn-v2--outline btn-v2--sm disabled:opacity-40"
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}
