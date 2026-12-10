"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { type MeResponse, visibleNav } from "@/lib/nav";
import { ThemeToggle } from "./theme-toggle";

export function Nav({ me }: { me: MeResponse }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const items = visibleNav(me.roles);

  async function signOut() {
    setSigningOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const displayName = me.employee?.fullName ?? me.user.email;
  const subtitle = me.employee?.employeeCode ?? me.roles.join(" · ");

  return (
    <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3">
        <Link href="/dashboard" className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
            ◎
          </span>
          <span className="text-sm font-semibold tracking-tight">RFApp</span>
        </Link>

        <nav className="no-scrollbar flex flex-1 items-center gap-1 overflow-x-auto">
          {items.map((item) => {
            const active = pathname === item.href;
            if (item.soon) {
              return (
                <span
                  key={item.href}
                  title="Coming in a later slice"
                  className="cursor-not-allowed rounded-md px-3 py-1.5 text-sm text-slate-600"
                >
                  {item.label}
                  <span className="ml-1.5 rounded bg-slate-800 px-1 py-0.5 text-[10px] uppercase text-slate-500">
                    soon
                  </span>
                </span>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-md px-3 py-1.5 text-sm transition ${
                  active
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden text-right sm:block">
          <p className="text-sm font-medium leading-tight">{displayName}</p>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>

        <ThemeToggle />

        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          className="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
        >
          {signingOut ? "…" : "Sign out"}
        </button>
      </div>
    </header>
  );
}
