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
        brand: {
          orange: "#FF4D00",
          accent: "#FF8050",
          black: "#0a0a0a",
          steel: "#2D2D2D",
          white: "#FFFFFF",
          red: "#FF1A1A",
        },
        background: "#12110F",
        foreground: "#FAF7F2",
        card: "#1D1B18",
        line: "#34312C",
        muted: "#6b7280",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "system-ui", "sans-serif"],
      },
      fontWeight: {
        black: "900",
      },
    },
  },
  plugins: [],
};
export default config;
