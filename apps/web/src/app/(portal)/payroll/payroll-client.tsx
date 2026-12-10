"use client";

import Link from "next/link";
import { useActionState } from "react";
import { createPayrollPeriod, managePayrollPeriod, type PayrollActionResult } from "./actions";

export interface PayrollPeriodSummary {
  id: string;
  month: string;
  periodStart: string;
  periodEnd: string;
  status: "open" | "locked";
  lockedAt: string | null;
  lockedByName: string | null;
  employeeCount: number;
  payableDays: number;
  manualCorrections: number;
}

export interface PayrollEntryRow {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  daysPresent: number;
  daysLeave: number;
  overlapDays: number;
  payableDays: number;
  daysManual: number;
  manualCorrections: number;
  eventCount: number;
  firstIn: string | null;
  lastOut: string | null;
}

export interface PayrollPreviewData {
  period: PayrollPeriodSummary;
  entries: PayrollEntryRow[];
  totals: {
    employees: number;
    daysPresent: number;
    daysLeave: number;
    payableDays: number;
    manualCorrections: number;
  };
  locked: boolean;
  generatedAt: string;
}

const INITIAL: PayrollActionResult = { ok: false };

const days = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00.000Z`));
}

function stamp(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

export function PayrollClient({
  periods,
  preview,
  canUnlock,
}: {
  periods: PayrollPeriodSummary[];
  preview: PayrollPreviewData | null;
  canUnlock: boolean;
}) {
  const [state, formAction, pending] = useActionState<PayrollActionResult, FormData>(
    createPayrollPeriod,
    INITIAL,
  );
  const thisMonth = new Date().toISOString().slice(0, 7);

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
        <h2 className="text-sm font-semibold">Open a month</h2>
        <p className="mt-1 text-xs text-slate-400">
          A period is one UTC calendar month. While it is open the preview recomputes from the
          attendance chain every time you look at it. Locking freezes the figures.
        </p>
        <form action={formAction} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-400">
            Month
            <input
              name="month"
              type="month"
              required
              defaultValue={thisMonth}
              className="mt-1 block rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
          >
            {pending ? "Opening…" : "Open period"}
          </button>
        </form>
        {state.message ? (
          <p className={`mt-3 text-sm ${state.ok ? "text-emerald-300" : "text-rose-300"}`}>
            {state.message}
          </p>
        ) : null}
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold">Periods</h2>
        {periods.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-slate-900/40 px-5 py-6 text-sm text-slate-400">
            No payroll periods yet. Open the current month to see a live preview.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="bg-slate-900/70 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Month</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Employees</th>
                  <th className="px-4 py-3 text-right font-medium">Payable days</th>
                  <th className="px-4 py-3 text-right font-medium">Corrections</th>
                  <th className="px-4 py-3 font-medium">Lock</th>
                  <th className="px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {periods.map((period) => (
                  <PeriodRow key={period.id} period={period} canUnlock={canUnlock} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {preview ? <PreviewSection preview={preview} /> : null}
    </div>
  );
}

function PeriodRow({ period, canUnlock }: { period: PayrollPeriodSummary; canUnlock: boolean }) {
  const [state, formAction, pending] = useActionState<PayrollActionResult, FormData>(
    managePayrollPeriod,
    INITIAL,
  );
  const locked = period.status === "locked";

  return (
    <tr className="bg-slate-900/30 align-top">
      <td className="px-4 py-3">
        <Link
          href={`/payroll?period=${period.id}`}
          className="font-medium text-slate-200 hover:text-emerald-300"
        >
          {monthLabel(period.month)}
        </Link>
        <p className="text-[11px] text-slate-500">
          {period.periodStart} → {period.periodEnd}
        </p>
      </td>
      <td className="px-4 py-3">
        <span
          className={`rounded-md px-2 py-1 text-xs font-semibold ${
            locked ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
          }`}
        >
          {locked ? "locked" : "open"}
        </span>
      </td>
      <td className="px-4 py-3 text-right text-slate-300">{period.employeeCount}</td>
      <td className="px-4 py-3 text-right text-slate-300">{days.format(period.payableDays)}</td>
      <td className="px-4 py-3 text-right text-slate-300">{period.manualCorrections}</td>
      <td className="px-4 py-3 text-xs text-slate-400">
        {locked && period.lockedAt ? (
          <>
            <p>{stamp(period.lockedAt)}</p>
            <p className="text-slate-500">by {period.lockedByName ?? "unknown"}</p>
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="px-4 py-3">
        <Link
          href={`/payroll?period=${period.id}`}
          className="text-xs font-semibold text-emerald-400 hover:text-emerald-300"
        >
          Preview →
        </Link>

        <form action={formAction} className="mt-2 space-y-2">
          <input type="hidden" name="periodId" value={period.id} />
          {locked ? (
            canUnlock ? (
              <>
                <input
                  name="reason"
                  required
                  minLength={5}
                  maxLength={500}
                  placeholder="Reason to re-open"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  name="intent"
                  value="unlock"
                  disabled={pending}
                  className="rounded-md border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/10 disabled:opacity-60"
                >
                  {pending ? "Re-opening…" : "Re-open (super admin)"}
                </button>
              </>
            ) : (
              <p className="text-[11px] text-slate-500">
                Locked months need a super admin to re-open.
              </p>
            )
          ) : (
            <>
              <input
                name="reason"
                required
                minLength={5}
                maxLength={500}
                placeholder="Reason to lock"
                className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  name="intent"
                  value="lock"
                  disabled={pending}
                  className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  {pending ? "Locking…" : "Lock month"}
                </button>
                <button
                  type="submit"
                  name="intent"
                  value="delete"
                  formNoValidate
                  disabled={pending}
                  onClick={(event) => {
                    if (!window.confirm("Delete this open payroll period?")) event.preventDefault();
                  }}
                  className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-400 hover:bg-slate-800 disabled:opacity-60"
                >
                  Delete
                </button>
              </div>
            </>
          )}
        </form>

        {state.message ? (
          <p className={`mt-2 text-xs ${state.ok ? "text-emerald-300" : "text-rose-300"}`}>
            {state.message}
          </p>
        ) : null}
      </td>
    </tr>
  );
}

function PreviewSection({ preview }: { preview: PayrollPreviewData }) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">
            {monthLabel(preview.period.month)} —{" "}
            {preview.locked ? "locked snapshot" : "live preview"}
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            {preview.locked
              ? `Frozen at ${preview.period.lockedAt ? stamp(preview.period.lockedAt) : "lock time"}. Later punches and leave decisions cannot change these figures.`
              : `Computed at ${stamp(preview.generatedAt)} from the attendance chain and approved leave.`}
          </p>
        </div>
        {preview.locked ? (
          <a
            href={`/api/payroll/export?period=${preview.period.id}`}
            className="rounded-lg border border-emerald-500/40 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/10"
          >
            Download CSV
          </a>
        ) : (
          <span className="text-xs text-slate-500">Lock the month to export it.</span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Employees" value={String(preview.totals.employees)} />
        <Stat label="Days present" value={days.format(preview.totals.daysPresent)} />
        <Stat label="Leave days" value={days.format(preview.totals.daysLeave)} />
        <Stat label="Payable days" value={days.format(preview.totals.payableDays)} />
        <Stat label="Manual corrections" value={String(preview.totals.manualCorrections)} />
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full min-w-[1000px] text-left text-sm">
          <thead className="bg-slate-900/70 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Code</th>
              <th className="px-4 py-3 font-medium">Employee</th>
              <th className="px-4 py-3 text-right font-medium">Present</th>
              <th className="px-4 py-3 text-right font-medium">Leave</th>
              <th className="px-4 py-3 text-right font-medium">Overlap</th>
              <th className="px-4 py-3 text-right font-medium">Payable</th>
              <th className="px-4 py-3 text-right font-medium">Manual days</th>
              <th className="px-4 py-3 text-right font-medium">Corrections</th>
              <th className="px-4 py-3 text-right font-medium">Events</th>
              <th className="px-4 py-3 font-medium">First in</th>
              <th className="px-4 py-3 font-medium">Last out</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {preview.entries.length === 0 ? (
              <tr>
                <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                  No employees or attendance in this month.
                </td>
              </tr>
            ) : (
              preview.entries.map((entry) => (
                <tr key={entry.employeeId} className="bg-slate-900/30">
                  <td className="px-4 py-3 text-xs text-slate-400">{entry.employeeCode}</td>
                  <td className="px-4 py-3 text-slate-200">{entry.employeeName}</td>
                  <td className="px-4 py-3 text-right text-slate-300">
                    {days.format(entry.daysPresent)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300">
                    {days.format(entry.daysLeave)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400">
                    {days.format(entry.overlapDays)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-emerald-300">
                    {days.format(entry.payableDays)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300">
                    {days.format(entry.daysManual)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300">{entry.manualCorrections}</td>
                  <td className="px-4 py-3 text-right text-slate-400">{entry.eventCount}</td>
                  <td className="px-4 py-3 text-xs text-slate-400">
                    {entry.firstIn ? stamp(entry.firstIn) : "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-400">
                    {entry.lastOut ? stamp(entry.lastOut) : "—"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-slate-500">
        Payable = days present + approved leave − overlap (a day that is both). Half-day leave
        counts 0.5. Manual days are distinct dates whose IN came from an HR correction; corrections
        counts every manual IN and OUT event.
      </p>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
      <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-100">{value}</p>
    </div>
  );
}
