"use client";

import { useMemo, useState, useTransition } from "react";
import { type VerifyChainResult, verifyAuditChain } from "./actions";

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
    .map(([key, value]) => {
      if (value === null || value === undefined) return `${key}=null`;
      if (typeof value === "object") return `${key}=${JSON.stringify(value)}`;
      return `${key}=${String(value)}`;
    })
    .join(" · ");
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function AuditTable({ entries }: { entries: AuditEntryView[] }) {
  const [query, setQuery] = useState("");
  const [verifying, startVerify] = useTransition();
  const [verifyResult, setVerifyResult] = useState<VerifyChainResult | null>(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) =>
      [
        entry.action,
        entry.resource,
        entry.actorName ?? "",
        entry.actorId ?? "",
        entry.detail ? JSON.stringify(entry.detail) : "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [entries, query]);

  function onVerify() {
    startVerify(async () => {
      setVerifyResult(await verifyAuditChain());
    });
  }

  function onExportCsv() {
    const header = [
      "when",
      "actor",
      "actor_id",
      "action",
      "resource",
      "detail",
      "prev_hash",
      "hash",
    ].join(",");
    const lines = filtered.map((entry) =>
      [
        entry.createdAt,
        entry.actorName ?? "System",
        entry.actorId ?? "",
        entry.action,
        entry.resource,
        summarizeDetail(entry.detail),
        entry.prevHash ?? "",
        entry.hash,
      ]
        .map(csvCell)
        .join(","),
    );
    const blob = new Blob([[header, ...lines].join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter by action, employee, resource…"
          className="w-full max-w-sm rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
        />
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-slate-500">
            {filtered.length} of {entries.length} entries
          </span>
          <button
            type="button"
            onClick={onVerify}
            disabled={verifying}
            className="rounded-lg border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-60"
          >
            {verifying ? "Verifying…" : "Verify hash chain"}
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            disabled={filtered.length === 0}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 disabled:opacity-50"
          >
            Export CSV
          </button>
        </div>
      </div>

      {verifyResult ? (
        verifyResult.ok && verifyResult.valid ? (
          <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            Hash chain intact — {verifyResult.checked ?? 0} entries verified
            {verifyResult.headHash ? ` (head: ${verifyResult.headHash.slice(0, 12)}…)` : ""}.
          </p>
        ) : (
          <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {verifyResult.ok
              ? `Hash chain break detected at entry ${verifyResult.brokenAtId ?? "unknown"} after ${verifyResult.checked ?? 0} entries.`
              : (verifyResult.message ?? "Could not verify hash chain.")}
          </p>
        )
      ) : null}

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
