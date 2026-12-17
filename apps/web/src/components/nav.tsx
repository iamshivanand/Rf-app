"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { type MeResponse, type NavGroup, type NavItem, visibleNav } from "@/lib/nav";
import { ThemeToggle } from "./theme-toggle";

const linkBase = "rounded-md px-3 py-1.5 text-sm transition";
const linkIdle = "text-slate-400 hover:bg-slate-900 hover:text-slate-200";
const linkActive = "bg-slate-800 text-white";

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link href={item.href} className={`${linkBase} ${active ? linkActive : linkIdle}`}>
      {item.label}
    </Link>
  );
}

/**
 * Group dropdown.
 *
 * The panel is position:fixed so the nav's horizontal scroll container cannot
 * clip it, and it closes on navigation, outside click, Escape, resize or
 * scroll.
 */
function NavDropdown({ group, pathname }: { group: NavGroup; pathname: string }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const active = group.items.some((item) => item.href === pathname);

  function place() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 224;
    setPosition({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 12)),
      top: rect.bottom + 8,
    });
  }

  function toggle() {
    if (!open) place();
    setOpen((current) => !current);
  }

  // Navigating away should always leave the menu closed.
  const lastPathname = useRef(pathname);
  useEffect(() => {
    if (lastPathname.current !== pathname) {
      lastPathname.current = pathname;
      setOpen(false);
    }
  }, [pathname]);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onViewportChange() {
      setOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="true"
        className={`flex items-center gap-1 ${linkBase} ${active || open ? linkActive : linkIdle}`}
      >
        {group.label}
        <svg
          aria-hidden
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>

      {open && position ? (
        <div
          style={{ position: "fixed", left: position.left, top: position.top, width: 224 }}
          className="z-50 rounded-xl border border-slate-800 bg-slate-900 p-1 shadow-xl"
        >
          {group.items.map((item) => {
            const itemActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={`block whitespace-nowrap rounded-lg px-3 py-2 text-sm transition ${
                  itemActive ? linkActive : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function Nav({ me }: { me: MeResponse }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const groups = visibleNav(me.roles);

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
          {groups.map((group) => {
            const first = group.items[0];
            if (group.items.length === 1 && first) {
              return <NavLink key={group.label} item={first} active={pathname === first.href} />;
            }
            return <NavDropdown key={group.label} group={group} pathname={pathname} />;
          })}
        </nav>

        <Link
          href="/account"
          className="hidden rounded-md px-2 py-1 text-right transition hover:bg-slate-900 sm:block"
          title="Account & password"
        >
          <p className="text-sm font-medium leading-tight">{displayName}</p>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </Link>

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
