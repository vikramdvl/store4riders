import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/modules/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    screens: {
      // Portrait tablets (< 1280px) always render the exact mobile layout; landscape tablets (1024px+) & desktop render desktop layout
      sm: { raw: "(min-width: 640px) and (orientation: landscape), (min-width: 1280px)" },
      md: { raw: "(min-width: 768px) and (orientation: landscape), (min-width: 1280px)" },
      lg: { raw: "(min-width: 1024px) and (orientation: landscape), (min-width: 1280px)" },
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
