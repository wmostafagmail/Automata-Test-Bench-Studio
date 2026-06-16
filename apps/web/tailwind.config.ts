import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "../../packages/core/src/**/*.{ts,tsx}",
    "../../packages/tool-catalog/src/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        ember: "#3569b8",
        border: "rgba(15, 23, 42, 0.08)",
        panel: "rgba(249, 250, 252, 0.78)",
        sidebar: "rgba(244, 246, 250, 0.82)",
        surface: "#f4f6f9",
        slate: "#10212b",
        fog: "#d7ddd8"
      },
      boxShadow: {
        app: "0 36px 90px rgba(30, 41, 59, 0.16)",
        soft: "0 14px 34px rgba(15, 23, 42, 0.08)"
      },
      fontFamily: {
        sans: ["'SF Pro Display'", "'Inter'", "ui-sans-serif", "system-ui", "sans-serif"]
      },
      backgroundImage: {
        sidebar: "var(--sidebar-bg)",
        panel: "linear-gradient(180deg, rgba(249, 250, 252, 0.82) 0%, rgba(244, 247, 251, 0.82) 100%)"
      }
    }
  },
  plugins: []
};

export default config;
