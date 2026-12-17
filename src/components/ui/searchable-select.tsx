"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string;
  keywords?: string;
}

interface SearchableSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  loading?: boolean;
  loadingText?: string;
  inlinePanel?: boolean;
  itemNoun?: string;
  className?: string;
}

export function SearchableSelect({
  id,
  value,
  onChange,
  options,
  placeholder = "Search and select...",
  searchPlaceholder = "Type to search...",
  emptyMessage = "No matching options found.",
  disabled = false,
  loading = false,
  loadingText = "Loading options...",
  inlinePanel = false,
  itemNoun = "options",
  className = "",
}: SearchableSelectProps) {
  const generatedId = useId();
  const controlId = id || generatedId;
  const listboxId = `${controlId}-listbox`;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return options;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return options.filter((opt) => {
      const haystack = [
        opt.label,
        opt.description ?? "",
        opt.keywords ?? "",
        opt.value,
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [options, query]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setHighlightedIndex(0);
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  const commitSelection = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery("");
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (filteredOptions.length === 0) return;
      setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (filteredOptions.length === 0) return;
      setHighlightedIndex(
        (prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length
      );
    } else if (event.key === "Enter") {
      if (open && filteredOptions[highlightedIndex]) {
        event.preventDefault();
        commitSelection(filteredOptions[highlightedIndex].value);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  };

  const isDisabled = disabled || loading;

  return (
    <div ref={containerRef} className={`relative w-full min-w-0 ${className}`}>
      <div className="relative flex items-center w-full min-w-0">
        <button
          id={controlId}
          type="button"
          disabled={isDisabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          onClick={() => {
            if (!isDisabled) {
              setOpen((prev) => !prev);
            }
          }}
          className={`field-v2 w-full min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-not-allowed ${
            value ? "pr-16" : "pr-9"
          }`}
        >
          <span
            className={`truncate text-sm ${
              selectedOption ? "text-ink font-medium" : "text-ink-faint"
            }`}
          >
            {loading
              ? loadingText
              : selectedOption
              ? selectedOption.label
              : placeholder}
          </span>
        </button>

        {selectedOption && !isDisabled && (
          <button
            type="button"
            aria-label="Clear selection"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
              setQuery("");
            }}
            className="absolute right-8 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper-deep text-xs cursor-pointer"
          >
            ×
          </button>
        )}

        <svg
          className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </div>

      {open && (
        <div
          className={`${
            inlinePanel
              ? "mt-1.5 relative"
              : "mt-1.5 absolute left-0 right-0 z-50"
          } w-full rounded-sm border border-line-strong bg-paper shadow-lg overflow-hidden`}
        >
          <div className="p-2 border-b border-line bg-paper-alt space-y-1.5">
            <div className="relative">
              <svg
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-muted"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z"
                />
              </svg>
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="field-v2 w-full bg-paper pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-ink-muted px-0.5">
              <span>
                Showing {filteredOptions.length} of {options.length} {itemNoun}
              </span>
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    searchInputRef.current?.focus();
                  }}
                  className="font-semibold text-accent hover:underline"
                >
                  Clear search
                </button>
              )}
            </div>
          </div>

          <div
            id={listboxId}
            role="listbox"
            className="max-h-60 overflow-y-auto divide-y divide-line/60"
          >
            {filteredOptions.length === 0 ? (
              <div className="p-4 text-center text-xs text-ink-muted space-y-2">
                <p>{emptyMessage}</p>
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      searchInputRef.current?.focus();
                    }}
                    className="btn-v2 btn-v2--outline btn-v2--sm py-1 px-2.5 text-[11px]"
                  >
                    Reset search
                  </button>
                )}
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => commitSelection(opt.value)}
                    className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-amber-tint text-ink font-semibold"
                        : isHighlighted
                        ? "bg-paper-alt text-ink"
                        : "bg-paper text-ink-soft hover:bg-paper-alt hover:text-ink"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">
                        {opt.label}
                      </span>
                      {opt.description && (
                        <span className="block truncate text-[11px] text-ink-muted">
                          {opt.description}
                        </span>
                      )}
                    </div>
                    {isSelected && (
                      <span className="text-accent font-bold text-xs shrink-0">
                        Selected ✓
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
