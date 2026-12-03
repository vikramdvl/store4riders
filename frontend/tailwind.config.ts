import type { Config } from "tailwindcss";

const DESKTOP_OR_LANDSCAPE_TABLET =
  "(min-width: 1024px) and (orientation: landscape), (min-width: 1280px)";

const config: Config = {
  content: [
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/modules/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    screens: {
      // Portrait tablets (< 1280px) & smaller viewports always render the exact mobile layout;
      // Landscape tablets (1024px+) & desktop (1280px+) render the desktop layout.
      sm: { raw: DESKTOP_OR_LANDSCAPE_TABLET },
      md: { raw: DESKTOP_OR_LANDSCAPE_TABLET },
      lg: { raw: DESKTOP_OR_LANDSCAPE_TABLET },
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
