import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: {
          DEFAULT: "var(--color-paper, #fdfbf7)",
          alt: "var(--color-paper-alt, #f8f4ea)",
          deep: "var(--color-paper-deep, #f0e9d9)",
        },
        ink: {
          DEFAULT: "var(--color-ink, #0f0e0c)",
          soft: "var(--color-ink-soft, #56534a)",
          muted: "var(--color-ink-muted, #6b6760)",
          faint: "var(--color-ink-faint, #918d83)",
        },
        line: {
          DEFAULT: "var(--color-line, #e8e1d1)",
          strong: "var(--color-line-strong, #d4cbb6)",
        },
        amber: {
          DEFAULT: "var(--color-amber, #f5b93c)",
          deep: "var(--color-amber-deep, #e2a51f)",
          soft: "var(--color-amber-soft, #fbe9c0)",
          tint: "var(--color-amber-tint, #fdf5e4)",
          fg: "var(--color-amber-fg, #0f0e0c)",
        },
        accent: {
          DEFAULT: "var(--color-accent, #7a5200)",
          hover: "var(--color-accent-hover, #5e3f00)",
        },
        plate: {
          DEFAULT: "var(--color-plate, #0f0e0c)",
          alt: "var(--color-plate-alt, #1a1815)",
          soft: "var(--color-plate-soft, #a8a49b)",
          line: "var(--color-plate-line, rgba(255, 255, 255, 0.12))",
        },
        positive: {
          DEFAULT: "var(--color-positive, #1d6b45)",
          soft: "var(--color-positive-soft, #e7f4ed)",
        },
        critical: {
          DEFAULT: "var(--color-critical, #a3231b)",
          soft: "var(--color-critical-soft, #fdecea)",
        },
        notice: {
          DEFAULT: "var(--color-notice, #8a5a12)",
          soft: "var(--color-notice-soft, #fdf3e3)",
        },
      },
      fontFamily: {
        display: [
          "var(--font-display)",
          "Bricolage Grotesque",
          "ui-sans-serif",
          "system-ui",
          "sans-serif",
        ],
        sans: [
          "var(--font-sans)",
          "Plus Jakarta Sans",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
      },
      borderRadius: {
        xs: "3px",
        sm: "5px",
        md: "8px",
        lg: "10px",
      },
    },
  },
  plugins: [],
};

export default config;
