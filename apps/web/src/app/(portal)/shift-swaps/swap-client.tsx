"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { decideSwapHrPortal, decideSwapTargetPortal, submitSwapPortal } from "./actions";

export interface SwapViewItem {
  id: string;
  requesterName: string;
  targetName: string;
  requesterDate: string;
  targetDate: string | null;
  reason: string;
  status: string;
  targetDecision: string;
  canAcceptDecline: boolean;
  canDecide: boolean;
}

export function ShiftSwapClient({
  canSubmit,
  employees,
  initialDate,
  mine,
  pending,
}: {
  canSubmit: boolean;
  employees: Array<{ id: string; fullName: string; employeeCode: string }>;
  initialDate: string;
  mine: SwapViewItem[];
  pending: SwapViewItem[];
}) {
  const router = useRouter();
  const [targetEmployeeId, setTargetEmployeeId] = useState(employees[0]?.id ?? "");
  const [requesterDate, setRequesterDate] = useState(initialDate);
  const [targetDate, setTargetDate] = useState("");
  const [reason, setReason] = useState("");
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!targetEmployeeId) {
      setError("Choose a colleague to swap with.");
      return;
    }
    if (reason.trim().length < 5) {
      setError("Add a reason (at least 5 characters).");
      return;
    }
    startTransition(async () => {
      const res = await submitSwapPortal({
        targetEmployeeId,
        requesterDate,
        targetDate: targetDate.trim() || null,
        reason: reason.trim(),
        clientRequestId: crypto.randomUUID(),
      });
      if (res.ok) {
        setNotice("Shift swap offered. Your colleague will be asked to consent first.");
        setReason("");
        router.refresh();
      } else {
        setError(res.message ?? "Could not submit swap.");
      }
    });
  }

  function handleDecision(
    kind: "target" | "hr",
    requestId: string,
    decision: "accept" | "decline" | "approve" | "reject",
  ) {
    setError(null);
    setNotice(null);
    const note = (notes[requestId] ?? "").trim();
    if (note.length < 5) {
      setError("Enter a note of at least 5 characters before deciding.");
      return;
    }
    startTransition(async () => {
      const res =
        kind === "target"
          ? await decideSwapTargetPortal(requestId, decision as "accept" | "decline", note)
          : await decideSwapHrPortal(requestId, decision as "approve" | "reject", note);
      if (res.ok) {
        setNotice("Decision recorded.");
        router.refresh();
      } else {
        setError(res.message ?? "Decision failed.");
      }
    });
  }

  return (
    <div className="space-y-8">
      {error ? (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </p>
      ) : null}

      {canSubmit && employees.length > 0 ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-sm font-semibold">Offer a shift swap</h2>
          <form onSubmit={onSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-xs text-slate-400">
              Colleague
              <select
                value={targetEmployeeId}
                onChange={(e) => setTargetEmployeeId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Your shift date
              <input
                type="date"
                required
                value={requesterDate}
                onChange={(e) => setRequesterDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100"
              />
            </label>
            <label className="text-xs text-slate-400">
              Colleague&apos;s date (optional for one-way cover)
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100"
              />
            </label>
            <label className="text-xs text-slate-400">
              Reason
              <input
                required
                minLength={5}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Family appointment — colleague agreed to cover"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100"
              />
            </label>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {busy ? "Submitting…" : "Offer swap"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="overflow-hidden rounded-xl border border-slate-800">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-3">
          <h2 className="text-sm font-semibold">Pending swaps</h2>
          <span className="text-xs text-slate-500">{pending.length}</span>
        </div>
        {pending.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">No pending shift swaps.</p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {pending.map((item) => (
              <li key={item.id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-200">
                    {item.requesterName} ↔ {item.targetName}
                  </p>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                    target: {item.targetDecision} · {item.status}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Date: {item.requesterDate}
                  {item.targetDate ? ` ↔ ${item.targetDate}` : " (cover)"} · {item.reason}
                </p>
                {item.canAcceptDecline || item.canDecide ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      value={notes[item.id] ?? ""}
                      onChange={(e) => setNotes({ ...notes, [item.id]: e.target.value })}
                      placeholder="Decision note (min 5 chars)"
                      className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-xs text-slate-100"
                    />
                    {item.canAcceptDecline ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecision("target", item.id, "accept")}
                          className="rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecision("target", item.id, "decline")}
                          className="rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/30"
                        >
                          Decline
                        </button>
                      </>
                    ) : null}
                    {item.canDecide ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecision("hr", item.id, "approve")}
                          className="rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30"
                        >
                          Approve swap
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecision("hr", item.id, "reject")}
                          className="rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/30"
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : item.targetDecision === "pending" ? (
                  <p className="text-xs text-slate-500">Waiting for colleague consent.</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canSubmit ? (
        <section className="overflow-hidden rounded-xl border border-slate-800">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-3">
            <h2 className="text-sm font-semibold">My swaps</h2>
            <span className="text-xs text-slate-500">{mine.length}</span>
          </div>
          {mine.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">No shift swaps yet.</p>
          ) : (
            <ul className="divide-y divide-slate-800">
              {mine.map((item) => (
                <li key={item.id} className="flex items-center justify-between px-5 py-3 text-sm">
                  <div>
                    <p className="font-medium text-slate-200">
                      {item.requesterName} ↔ {item.targetName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {item.requesterDate}
                      {item.targetDate ? ` ↔ ${item.targetDate}` : ""} · {item.reason}
                    </p>
                  </div>
                  <span className="rounded bg-slate-800 px-2 py-1 text-xs text-slate-300">
                    {item.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
