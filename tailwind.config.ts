import type { Config } from "tailwindcss";

/**
 * NexGigs design tokens. Values live as CSS variables in
 * `src/app/globals.css`; this file gives them Tailwind names.
 *
 * Rules of the system:
 *   - Two looks with the same names: off-white (the default) and dark, set by
 *     <html data-theme>. Use token names, never raw `white`/`black`, so a
 *     screen works in both. `text-white` is only for text on a photo or a
 *     solid red/black fill.
 *   - One accent (`accent`, #FF4D00). Accent fills are for the primary
 *     action and the active state, with `text-accent-fg` on top. Orange
 *     text, links and icons use `text-accent-ink`, which is darkened in the
 *     off-white look so it stays readable. Body text is never orange.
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

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
/** A Tailwind colour scale whose shades are theme variables (`--green-400`). */
const scale = (name: string) =>
  Object.fromEntries(SHADES.map((shade) => [shade, token(`${name}-${shade}`)]));

const config: Config = {
  // Themes switch on <html data-theme="dark">; `dark:` variants follow it.
  darkMode: ["selector", '[data-theme="dark"]'],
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
          ink: token("accent-ink"),
          "ink-hover": token("accent-ink-hover"),
        },
        focus: token("focus"),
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
          red: token("brand-red"),
        },
        // `zinc-*` is all over the older screens. Each shade is a theme
        // variable: in dark it is a neutral grey on the near-black base (500 is
        // lifted so small grey text passes contrast); in off-white the scale
        // runs the other way, so `text-zinc-400` is still secondary text and
        // `bg-zinc-900` is still a card.
        zinc: scale("zinc"),
        // Status colours on older screens flip the same way, so
        // `text-green-400` on dark becomes a readable green-700 on off-white.
        red: scale("red"),
        green: scale("green"),
        blue: scale("blue"),
        yellow: scale("yellow"),
        amber: scale("amber"),
        emerald: scale("emerald"),
        orange: scale("orange"),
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
        card: "var(--shadow-card)",
        pop: "var(--shadow-pop)",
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
