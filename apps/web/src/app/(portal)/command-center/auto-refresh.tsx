"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Keeps the command center live: re-renders the server component every
 * 20 seconds so Present/Late/Absent counts track the day without a manual
 * reload. Pauses when the tab is hidden.
 */
export function AutoRefresh({
  intervalMs = 20_000,
  defaultEnabled = true,
}: {
  intervalMs?: number;
  defaultEnabled?: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(defaultEnabled);

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    }, intervalMs);
    return () => clearInterval(timer);
  }, [enabled, intervalMs, router]);

  return (
    <label className="flex items-center gap-2 text-xs text-slate-500">
      <input
        type="checkbox"
        checked={enabled}
        onChange={(event) => setEnabled(event.target.checked)}
        className="h-3.5 w-3.5 accent-emerald-500"
      />
      Live refresh every {Math.round(intervalMs / 1000)}s
    </label>
  );
}
