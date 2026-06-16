import "./globals.css";
import { ReactNode } from "react";
import { AppProviders } from "../components/app-providers";
import { AppShell } from "../components/app-shell";

export const metadata = {
  title: "QA Test Bench",
  description: "Local-first QA cockpit with Playwright and AI healing."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppProviders>
          <AppShell>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
