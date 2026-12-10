"use client";

import { useEffect, useState } from "react";

type Mode = "dark" | "light";

const STORAGE_KEY = "rfapp.theme";

function applyTheme(mode: Mode) {
  document.documentElement.dataset.theme = mode;
}

/**
 * Dark is the product default. The saved choice is applied by the inline
 * bootstrap script in the root layout before first paint, and this control
 * switches it at runtime.
 */
export function ThemeToggle() {
  const [mode, setMode] = useState<Mode>("dark");

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const next: Mode = stored === "light" ? "light" : "dark";
    setMode(next);
    applyTheme(next);
  }, []);

  function toggle() {
    const next: Mode = mode === "dark" ? "light" : "dark";
    setMode(next);
    applyTheme(next);
    window.localStorage.setItem(STORAGE_KEY, next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${mode === "dark" ? "light" : "dark"} theme`}
      title={`Switch to ${mode === "dark" ? "light" : "dark"} theme`}
      className="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition hover:border-slate-500 hover:text-white"
    >
      {mode === "dark" ? "☀ Light" : "☾ Dark"}
    </button>
  );
}
