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
        sand: "#f4efe4",
        ember: "#c95b2d",
        forest: "#19362d",
        slate: "#10212b",
        fog: "#d7ddd8"
      },
      boxShadow: {
        panel: "0 24px 60px rgba(16, 33, 43, 0.16)"
      },
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "sans-serif"]
      }
    }
  },
  plugins: []
};

export default config;

