import type { Config } from "tailwindcss";

/**
 * NexGigs design tokens. Values live as CSS variables in
 * `src/app/globals.css`; this file gives them Tailwind names.
 *
 * Rules of the system:
 *   - One accent (`accent`, #FF4D00) on a near-black base. Accent is for the
 *     primary action, the active state and focus. Body text is never orange.
 *   - Three surface steps: `background` < `card` < `surface-raised`.
 *   - Text has three strengths: `foreground`, `fg-muted`, `fg-subtle`.
 *     12px (`text-xs`) is the smallest size.
 *   - Spacing follows an 8px rhythm: prefer 2, 4, 6, 8, 10, 12, 16 (and 1/3
 *     only inside small controls).
 *   - Radius: `rounded-control` for buttons and fields, `rounded-card` for
 *     cards and sheets, `rounded-full` for chips and avatars.
 *   - Shadow: `shadow-card` at rest, `shadow-pop` for anything floating.
 */
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: token("bg"),
        foreground: token("fg"),
        card: token("surface"),
        surface: {
          DEFAULT: token("surface"),
          raised: token("surface-raised"),
          hover: token("surface-hover"),
        },
        line: {
          DEFAULT: token("line"),
          strong: token("line-strong"),
        },
        fg: {
          DEFAULT: token("fg"),
          muted: token("fg-muted"),
          subtle: token("fg-subtle"),
        },
        accent: {
          DEFAULT: token("accent"),
          hover: token("accent-hover"),
          press: token("accent-press"),
          fg: token("on-accent"),
        },
        success: token("success"),
        warning: token("warning"),
        danger: {
          DEFAULT: token("danger"),
          solid: token("danger-solid"),
        },
        muted: token("fg-subtle"),

        // Names older screens still use. They point at the tokens above so the
        // whole app shares one palette while screens move to the new names.
        brand: {
          orange: token("accent"),
          accent: token("accent-hover"),
          black: token("bg"),
          steel: token("surface-hover"),
          white: "#FFFFFF",
          red: "#FF1A1A",
        },
        // `zinc-*` is all over the older screens. Mapped to neutral greys that
        // sit on the near-black base; 500 is lifted so small grey text passes
        // contrast on `background` and `card`.
        zinc: {
          50: "#fafafa",
          100: "#f5f5f5",
          200: "#e5e5e5",
          300: "#d4d4d4",
          400: "#a8a8a8",
          500: "#8a8a8a",
          600: "#525252",
          700: "#404040",
          800: "#2a2a2a",
          900: "#171717",
          950: "#0a0a0a",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "system-ui", "sans-serif"],
      },
      fontWeight: {
        black: "900",
      },
      fontSize: {
        // Fluid display size for the one big headline on a page.
        display: ["clamp(2.5rem, 6vw, 4.5rem)", { lineHeight: "1.02", letterSpacing: "-0.045em", fontWeight: "800" }],
      },
      borderRadius: {
        control: "0.625rem", // 10px
        card: "1rem", // 16px
      },
      boxShadow: {
        card: "inset 0 1px 0 0 rgb(255 255 255 / 0.03), 0 1px 2px 0 rgb(0 0 0 / 0.4)",
        pop: "0 12px 40px -8px rgb(0 0 0 / 0.7), 0 0 0 1px rgb(255 255 255 / 0.06)",
      },
      maxWidth: {
        page: "72rem",
      },
      keyframes: {
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
      },
      animation: {
        shimmer: "shimmer 1.6s infinite",
      },
    },
  },
  plugins: [],
};
export default config;
