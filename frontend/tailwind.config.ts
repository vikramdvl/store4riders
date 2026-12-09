import type { Config } from "tailwindcss";

const DESKTOP_BREAKPOINT = "1280px";

const config: Config = {
  content: [
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/modules/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    screens: {
      // All tablets (< 1280px, both portrait and landscape) & mobile viewports render the mobile layout;
      // Desktop (1280px+) renders the desktop layout.
      sm: DESKTOP_BREAKPOINT,
      md: DESKTOP_BREAKPOINT,
      lg: DESKTOP_BREAKPOINT,
      xl: "1440px",
      "2xl": "1536px",
    },
    extend: {
      colors: {
        brand: {
          DEFAULT: "#AB1509",
          dark: "#8c1107",
          light: "#d11d0f",
        },
        banner: {
          DEFAULT: "#FF5429", // Vibrant coral orange from Figma banner
          text: "#FFFFFF",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "-apple-system", "BlinkMacSystemFont", "'Segoe UI'", "Roboto", "sans-serif"],
        heading: ["var(--font-poppins)", "system-ui", "-apple-system", "BlinkMacSystemFont", "'Segoe UI'", "Roboto", "sans-serif"],
        serif: ["var(--font-inter)", "system-ui", "-apple-system", "BlinkMacSystemFont", "'Segoe UI'", "Roboto", "sans-serif"],
      },
    },
  },
  plugins: [require("@tailwindcss/typography")],
};
export default config;
