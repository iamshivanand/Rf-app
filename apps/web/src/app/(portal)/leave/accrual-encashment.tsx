"use client";

import { type FormEvent, useState, useTransition } from "react";
import { encashLeavePortal, runAccrualNow } from "./actions";

export interface EncashmentRow {
  id: string;
  employeeName?: string | null;
  typeName?: string | null;
  days: number;
  note?: string | null;
  createdAt: string;
}

export function AccrualEncashmentSection({
  canApply,
  isSuperAdmin,
  encashableTypes,
  encashments,
}: {
  canApply: boolean;
  isSuperAdmin: boolean;
  encashableTypes: Array<{ code: string; name: string }>;
  encashments: EncashmentRow[];
}) {
  const [type, setType] = useState(encashableTypes[0]?.code ?? "earned");
  const [days, setDays] = useState("1");
  const [note, setNote] = useState("");
  const [pendingEncash, startEncash] = useTransition();
  const [pendingAccrual, startAccrual] = useTransition();
  const [encashMsg, setEncashMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [accrualMsg, setAccrualMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function onEncash(e: FormEvent) {
    e.preventDefault();
    setEncashMsg(null);
    const numDays = Number(days);
    if (!Number.isFinite(numDays) || numDays <= 0) {
      setEncashMsg({ ok: false, text: "Enter a valid number of days." });
      return;
    }
    startEncash(async () => {
      const res = await encashLeavePortal({ type, days: numDays, note });
      setEncashMsg({
        ok: res.ok,
        text: res.ok ? (res.message ?? "Encashed.") : (res.message ?? "Could not encash leave."),
      });
      if (res.ok) setNote("");
    });
  }

  function onRunAccrual() {
    setAccrualMsg(null);
    startAccrual(async () => {
      const res = await runAccrualNow();
      setAccrualMsg({
        ok: res.ok,
        text: res.ok ? (res.message ?? "Accrual complete.") : (res.message ?? "Accrual failed."),
      });
    });
  }

  if (!canApply && !isSuperAdmin) return null;

  return (
    <div className="space-y-6">
      {canApply && encashableTypes.length > 0 ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-sm font-semibold">Leave encashment</h2>
          <p className="mt-1 text-xs text-slate-400">
            Convert eligible unused leave days into payroll payout.
          </p>
          <form onSubmit={onEncash} className="mt-4 grid gap-3 sm:grid-cols-4">
            <label className="text-xs text-slate-400">
              Leave type
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100"
              >
                {encashableTypes.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Days
              <input
                type="number"
                step="0.5"
                min="0.5"
                required
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100"
              />
            </label>
            <label className="text-xs text-slate-400 sm:col-span-2">
              Note (optional)
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Year-end encashment"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100"
              />
            </label>
            <div className="sm:col-span-4">
              <button
                type="submit"
                disabled={pendingEncash}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {pendingEncash ? "Encashing…" : "Encash leave"}
              </button>
            </div>
          </form>
          {encashMsg ? (
            <p className={`mt-3 text-xs ${encashMsg.ok ? "text-emerald-300" : "text-rose-300"}`}>
              {encashMsg.text}
            </p>
          ) : null}

          {encashments.length > 0 ? (
            <ul className="mt-4 divide-y divide-slate-800 border-t border-slate-800 pt-2">
              {encashments.map((item) => (
                <li key={item.id} className="flex items-center justify-between py-2 text-xs">
                  <span className="text-slate-300">
                    {item.employeeName ? `${item.employeeName} · ` : ""}
                    {item.typeName ?? "Leave"} · {item.days} day(s)
                    {item.note ? ` · ${item.note}` : ""}
                  </span>
                  <span className="text-slate-500">
                    {new Date(item.createdAt).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {isSuperAdmin ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Monthly leave accrual</h2>
              <p className="mt-1 text-xs text-slate-400">
                Super admin only. Credits monthly accrual leave types once per month.
              </p>
            </div>
            <button
              type="button"
              onClick={onRunAccrual}
              disabled={pendingAccrual}
              className="rounded-lg border border-emerald-500/40 px-4 py-2 text-sm font-medium text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-60"
            >
              {pendingAccrual ? "Running…" : "Run accrual now"}
            </button>
          </div>
          {accrualMsg ? (
            <p className={`mt-3 text-xs ${accrualMsg.ok ? "text-emerald-300" : "text-rose-300"}`}>
              {accrualMsg.text}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
