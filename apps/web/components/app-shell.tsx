"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { ReactNode } from "react";

const navItems = [
  { href: "/", label: "Home" },
  { href: "/settings", label: "Settings" }
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="h-screen overflow-hidden p-4">
      <div className="mx-auto flex h-[calc(100vh-2rem)] max-w-[1680px] min-w-0 flex-col overflow-hidden rounded-[34px] border border-white/70 bg-white/60 shadow-app backdrop-blur-xl">
        <header className="flex items-center justify-between gap-4 border-b border-white/70 bg-sidebar px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-soft ring-1 ring-black/5">
              <Image
                src="/automata-logo.jpeg"
                alt="Automata logo"
                width={48}
                height={48}
                className="h-full w-full object-cover"
                priority
              />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-[#c25b12]">
                Automata
              </p>
              <h1 className="text-lg font-semibold text-[#3569b8]">Test Bench Studio</h1>
            </div>
          </div>

          <nav className="flex items-center gap-2 rounded-[24px] border border-[#d8e6f2] bg-white/75 p-1.5 shadow-[0_0_0_1px_rgba(216,230,242,0.85),0_12px_28px_rgba(216,230,242,0.22)]">
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={clsx(
                    "inline-flex min-w-[104px] items-center justify-center rounded-[18px] px-4 py-2.5 text-center transition",
                    active
                      ? "border border-[#9fc5ff] bg-[#7fb3ff] text-white shadow-[0_10px_24px_rgba(127,179,255,0.28)]"
                      : "border border-[#d8e6f2] bg-white text-[#3569b8] hover:bg-[#f4f9ff]"
                  )}
                >
                  <span className="text-sm font-semibold">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div />
        </header>

        <div className="h-full min-h-0 overflow-hidden bg-panel">{children}</div>
      </div>
    </div>
  );
}
