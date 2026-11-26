"use client";

import { useEffect, useRef, useState } from "react";

interface AddressSuggestion {
  place_id: number;
  display_name: string;
  address?: {
    house_number?: string;
    road?: string;
    neighbourhood?: string;
    suburb?: string;
    city?: string;
    town?: string;
    village?: string;
    state?: string;
    country?: string;
  };
}

interface AddressAutocompleteProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onSelectLocation?: (loc: {
    address: string;
    city?: string;
    country?: string;
  }) => void;
  placeholder?: string;
  className?: string;
}

/**
 * Address input with live autocomplete suggestions + Google Maps verification helper.
 */
export function AddressAutocomplete({
  id = "address",
  value,
  onChange,
  onSelectLocation,
  placeholder = "Start typing street address or venue location...",
  className = "input-v2",
}: AddressAutocompleteProps) {
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const skipNextFetchRef = useRef(false);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const q = value.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setOpen(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&q=${encodeURIComponent(
            q
          )}`,
          {
            signal: controller.signal,
            headers: { Accept: "application/json" },
          }
        );
        if (!res.ok) return;
        const data = (await res.json()) as AddressSuggestion[];
        if (Array.isArray(data) && data.length > 0) {
          setSuggestions(data);
          setOpen(true);
        } else {
          setSuggestions([]);
          setOpen(false);
        }
      } catch {
        // Ignore abort / network errors silently
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value]);

  const handleSelect = (item: AddressSuggestion) => {
    skipNextFetchRef.current = true;
    const addr = item.address;
    const streetParts = [
      addr?.house_number,
      addr?.road,
      addr?.neighbourhood || addr?.suburb,
    ].filter(Boolean);
    const shortAddress =
      streetParts.length > 0
        ? streetParts.join(", ")
        : item.display_name.split(",").slice(0, 2).join(",").trim();

    const resolvedCity =
      addr?.city || addr?.town || addr?.village || addr?.state || "";
    const resolvedCountry = addr?.country || "";

    onChange(shortAddress);
    onSelectLocation?.({
      address: shortAddress,
      city: resolvedCity || undefined,
      country: resolvedCountry || undefined,
    });
    setOpen(false);
  };

  const trimmed = value.trim();
  const googleMapsSearchUrl = trimmed
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`
    : "https://www.google.com/maps";

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="relative">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className={className}
        />
        {searching && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-ink-muted">
            Searching...
          </span>
        )}
      </div>

      {open && suggestions.length > 0 && (
        <ul className="absolute z-30 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-sm border border-line-strong bg-paper shadow-lg divide-y divide-line">
          {suggestions.map((item) => (
            <li key={item.place_id}>
              <button
                type="button"
                onClick={() => handleSelect(item)}
                className="w-full text-left px-3 py-2 text-xs text-ink-soft hover:bg-amber/10 hover:text-ink transition-colors flex items-start gap-2"
              >
                <span className="shrink-0 mt-0.5">📍</span>
                <span className="line-clamp-2">{item.display_name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col items-start gap-1 text-[11px] text-ink-muted">
        <span>Type 3+ characters for address suggestions</span>
        <a
          href={googleMapsSearchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-accent hover:underline whitespace-nowrap"
        >
          <span aria-hidden="true">📍</span>
          <span>
            {trimmed ? "Check on Google Maps ↗" : "Open in Google Maps ↗"}
          </span>
        </a>
      </div>
    </div>
  );
}
