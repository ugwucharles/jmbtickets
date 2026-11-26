"use client";

export interface FilterSelectOption {
  value: string;
  label: string;
}

interface FilterSelectProps {
  id?: string;
  label?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly FilterSelectOption[];
  className?: string;
}

export function FilterSelect({
  id,
  label,
  ariaLabel,
  value,
  onChange,
  options,
  className = "w-full sm:w-56",
}: FilterSelectProps) {
  return (
    <div className={className}>
      {label && (
        <label
          htmlFor={id}
          className="block text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-1.5"
        >
          {label}
        </label>
      )}
      <div className="relative">
        <select
          id={id}
          aria-label={ariaLabel || label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="field-v2 bg-paper pr-9 appearance-none cursor-pointer font-semibold text-ink text-xs py-2.5"
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <svg
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </div>
    </div>
  );
}
