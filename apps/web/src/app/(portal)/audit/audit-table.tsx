"use client";

import { useMemo, useState } from "react";

export interface AuditEntryView {
  id: string;
  action: string;
  resource: string;
  actorId: string | null;
  actorName: string | null;
  detail: Record<string, unknown> | null;
  prevHash: string | null;
  hash: string;
  createdAt: string;
}

function formatStamp(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(value));
}

/** Colour by action family so the eye can group onboarding vs attendance vs leave. */
function toneFor(action: string): string {
  if (action.startsWith("employee.")) return "bg-emerald-500/15 text-emerald-300";
  if (action.startsWith("attendance.")) return "bg-sky-500/15 text-sky-300";
  if (action.startsWith("leave.")) return "bg-amber-500/15 text-amber-300";
  if (action.startsWith("device.") || action.startsWith("face.")) {
    return "bg-violet-500/15 text-violet-300";
  }
  return "bg-slate-700 text-slate-300";
}

function summarizeDetail(detail: Record<string, unknown> | null): string {
  if (!detail) return "—";
  return Object.entries(detail)
    .map(([key, value]) => `${key}=${value === null ? "null" : String(value)}`)
    .join(" · ");
}

export function AuditTable({ entries }: { entries: AuditEntryView[] }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) =>
      [entry.action, entry.resource, entry.actorName ?? "", entry.actorId ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [entries, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter by action, employee, resource…"
          className="w-full max-w-sm rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
        />
        <span className="text-xs text-slate-500">
          {filtered.length} of {entries.length} entries
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-slate-900/70 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">When</th>
              <th className="px-4 py-3 font-medium">Actor</th>
              <th className="px-4 py-3 font-medium">Action</th>
              <th className="px-4 py-3 font-medium">Detail</th>
              <th className="px-4 py-3 font-medium">Hash</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                  No audit entries match.
                </td>
              </tr>
            ) : (
              filtered.map((entry) => (
                <tr key={entry.id} className="bg-slate-900/30 align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-400">
                    {formatStamp(entry.createdAt)}
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-sm text-slate-200">{entry.actorName ?? "System"}</p>
                    {entry.actorId ? (
                      <p className="text-[10px] text-slate-600">{entry.actorId.slice(0, 8)}…</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-1 text-xs font-semibold ${toneFor(entry.action)}`}
                    >
                      {entry.action}
                    </span>
                    <p className="mt-1 text-[11px] text-slate-500">{entry.resource}</p>
                  </td>
                  <td className="max-w-md px-4 py-3 text-xs text-slate-400">
                    {summarizeDetail(entry.detail)}
                  </td>
                  <td className="px-4 py-3">
                    <code className="text-[11px] text-slate-500">{entry.hash.slice(0, 12)}…</code>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
