"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type SiteTheme = "light" | "dark";

export const SITE_THEME_STORAGE_KEY = "jmbticket_theme";

interface ThemeContextValue {
  theme: SiteTheme;
  isDark: boolean;
  mounted: boolean;
  setTheme: (next: SiteTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  isDark: false,
  mounted: false,
  setTheme: () => {},
  toggleTheme: () => {},
});

function readStoredTheme(): SiteTheme {
  if (typeof window === "undefined") return "light";
  try {
    const direct = window.localStorage.getItem(SITE_THEME_STORAGE_KEY);
    if (direct === "dark" || direct === "light") return direct;
    // Gracefully inherit any previously persisted dashboard preference
    const legacyAdmin = window.localStorage.getItem("jmbticket_admin_theme");
    if (legacyAdmin === "dark" || legacyAdmin === "light") return legacyAdmin;
    const legacyOrg = window.localStorage.getItem("jmbticket_organizer_theme");
    if (legacyOrg === "dark" || legacyOrg === "light") return legacyOrg;
  } catch {
    // Ignore storage access errors in private browsing
  }
  return "light";
}

function applyThemeToDocument(next: SiteTheme) {
  if (typeof document === "undefined") return;
  const html = document.documentElement;
  html.setAttribute("data-theme", next);
  if (next === "dark") {
    html.classList.add("dark");
  } else {
    html.classList.remove("dark");
  }

  const meta = document.querySelector(
    'meta[name="theme-color"]'
  ) as HTMLMetaElement | null;
  if (meta && meta.content !== "#666666") {
    meta.content = next === "dark" ? "#09090b" : "#ffffff";
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<SiteTheme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const initial = readStoredTheme();
    setThemeState(initial);
    applyThemeToDocument(initial);
    setMounted(true);

    const handleStorage = (e: StorageEvent) => {
      if (
        e.key === SITE_THEME_STORAGE_KEY &&
        (e.newValue === "light" || e.newValue === "dark")
      ) {
        setThemeState(e.newValue);
        applyThemeToDocument(e.newValue);
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const setTheme = useCallback((next: SiteTheme) => {
    setThemeState(next);
    applyThemeToDocument(next);
    try {
      window.localStorage.setItem(SITE_THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: SiteTheme = prev === "dark" ? "light" : "dark";
      applyThemeToDocument(next);
      try {
        window.localStorage.setItem(SITE_THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark: theme === "dark",
      mounted,
      setTheme,
      toggleTheme,
    }),
    [theme, mounted, setTheme, toggleTheme]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export function ThemePillSwitch({
  variant = "dashboard",
}: {
  variant?: "dashboard" | "modal";
}) {
  const { isDark, setTheme } = useTheme();

  if (variant === "modal") {
    return (
      <div
        role="group"
        aria-label="Color theme"
        className="inline-flex p-1 rounded-full bg-white/10 border border-white/15"
      >
        <button
          type="button"
          onClick={() => setTheme("light")}
          aria-pressed={!isDark}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
            !isDark
              ? "bg-amber text-[#09090b]"
              : "text-white/75 hover:text-white"
          }`}
        >
          <svg
            className="w-3.5 h-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="4" />
            <path
              strokeLinecap="round"
              d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"
            />
          </svg>
          <span>Light</span>
        </button>
        <button
          type="button"
          onClick={() => setTheme("dark")}
          aria-pressed={isDark}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
            isDark
              ? "bg-amber text-[#09090b]"
              : "text-white/75 hover:text-white"
          }`}
        >
          <svg
            className="w-3.5 h-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"
            />
          </svg>
          <span>Dark</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Color theme"
      className="inline-flex p-[3px] border border-line rounded-sm bg-paper"
    >
      <button
        type="button"
        onClick={() => setTheme("light")}
        aria-pressed={!isDark}
        title="Light mode"
        className={`w-8 h-7 grid place-items-center rounded-[3px] transition-colors cursor-pointer ${
          !isDark ? "bg-ink text-paper" : "text-ink-muted hover:text-ink"
        }`}
      >
        <svg
          className="w-3.5 h-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path
            strokeLinecap="round"
            d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"
          />
        </svg>
        <span className="sr-only">Light</span>
      </button>
      <button
        type="button"
        onClick={() => setTheme("dark")}
        aria-pressed={isDark}
        title="Dark mode"
        className={`w-8 h-7 grid place-items-center rounded-[3px] transition-colors cursor-pointer ${
          isDark ? "bg-ink text-paper" : "text-ink-muted hover:text-ink"
        }`}
      >
        <svg
          className="w-3.5 h-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"
          />
        </svg>
        <span className="sr-only">Dark</span>
      </button>
    </div>
  );
}
