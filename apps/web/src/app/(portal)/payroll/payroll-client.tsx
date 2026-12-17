"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  createPayrollPeriod,
  managePayrollPeriod,
  type PayrollActionResult,
  saveSalaryStructure,
} from "./actions";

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
  lopDays: number;
  overtimeMinutes: number;
  daysManual: number;
  manualCorrections: number;
  eventCount: number;
  firstIn: string | null;
  lastOut: string | null;
  hasSalaryStructure: boolean;
  grossEarnings: number;
  basicEarned: number;
  hraEarned: number;
  allowancesEarned: number;
  overtimePay: number;
  lopDeduction: number;
  pfEmployee: number;
  pfEmployer: number;
  esiEmployee: number;
  esiEmployer: number;
  professionalTax: number;
  tds: number;
  totalDeductions: number;
  netPay: number;
}

export interface SalaryStructureRow {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  effectiveFrom: string;
  basicMonthly: number;
  hraMonthly: number;
  specialAllowanceMonthly: number;
  otherAllowanceMonthly: number;
  grossMonthly: number;
  pfApplicable: boolean;
  pfWageCap: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  tdsMonthlyOverride: number | null;
  overtimeHourlyRate: number | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  bankName: string | null;
  pan: string | null;
  uan: string | null;
  updatedAt: string | null;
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
    grossEarnings: number;
    overtimePay: number;
    totalDeductions: number;
    netPay: number;
  };
  locked: boolean;
  generatedAt: string;
}

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});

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
  structures,
  canUnlock,
}: {
  periods: PayrollPeriodSummary[];
  preview: PayrollPreviewData | null;
  structures: SalaryStructureRow[];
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

      <StructuresSection structures={structures} />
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
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/payroll/export?period=${preview.period.id}`}
              className="rounded-lg border border-emerald-500/40 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/10"
            >
              Download CSV
            </a>
            <a
              href={`/api/payroll/bank-export?period=${preview.period.id}`}
              className="rounded-lg border border-cyan-500/40 px-4 py-2 text-sm font-semibold text-cyan-300 hover:bg-cyan-500/10"
            >
              Bank NEFT CSV
            </a>
          </div>
        ) : (
          <span className="text-xs text-slate-500">Lock the month to export it.</span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Employees" value={String(preview.totals.employees)} />
        <Stat label="Payable days" value={days.format(preview.totals.payableDays)} />
        <Stat
          label="Gross + OT"
          value={inr.format(preview.totals.grossEarnings + preview.totals.overtimePay)}
        />
        <Stat label="Total Net Pay" value={inr.format(preview.totals.netPay)} />
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full min-w-[1250px] text-left text-sm">
          <thead className="bg-slate-900/70 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Code</th>
              <th className="px-4 py-3 font-medium">Employee</th>
              <th className="px-4 py-3 text-right font-medium">Payable</th>
              <th className="px-4 py-3 text-right font-medium">LOP</th>
              <th className="px-4 py-3 text-right font-medium">Gross</th>
              <th className="px-4 py-3 text-right font-medium">OT Pay</th>
              <th className="px-4 py-3 text-right font-medium">PF</th>
              <th className="px-4 py-3 text-right font-medium">ESI</th>
              <th className="px-4 py-3 text-right font-medium">PT</th>
              <th className="px-4 py-3 text-right font-medium">TDS</th>
              <th className="px-4 py-3 text-right font-medium">Net Pay</th>
              {preview.locked ? <th className="px-4 py-3 font-medium">Payslip</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {preview.entries.length === 0 ? (
              <tr>
                <td
                  colSpan={preview.locked ? 12 : 11}
                  className="px-4 py-10 text-center text-slate-500"
                >
                  No employees or attendance in this month.
                </td>
              </tr>
            ) : (
              preview.entries.map((entry) => (
                <tr key={entry.employeeId} className="bg-slate-900/30">
                  <td className="px-4 py-3 text-xs text-slate-400">{entry.employeeCode}</td>
                  <td className="px-4 py-3 text-slate-200">{entry.employeeName}</td>
                  <td className="px-4 py-3 text-right font-semibold text-emerald-300">
                    {days.format(entry.payableDays)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400">
                    {days.format(entry.lopDays)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300">
                    {inr.format(entry.grossEarnings)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300">
                    {inr.format(entry.overtimePay)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400">
                    {inr.format(entry.pfEmployee)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400">
                    {inr.format(entry.esiEmployee)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400">
                    {inr.format(entry.professionalTax)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400">{inr.format(entry.tds)}</td>
                  <td className="px-4 py-3 text-right font-semibold text-emerald-300">
                    {inr.format(entry.netPay)}
                  </td>
                  {preview.locked ? (
                    <td className="px-4 py-3">
                      <a
                        href={`/api/payroll/payslip?period=${encodeURIComponent(preview.period.id)}&employee=${encodeURIComponent(entry.employeeId)}`}
                        className="rounded-md border border-emerald-500/40 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10"
                      >
                        PDF
                      </a>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-slate-500">
        Payable = days present + approved leave − overlap. Statutory EPF (12%), ESIC (0.75% when
        fixed monthly gross ≤ ₹21,000), Professional Tax (₹200), and FY25-26 New Regime TDS are
        computed from each employee’s salary structure.
      </p>
    </section>
  );
}

function StructuresSection({ structures }: { structures: SalaryStructureRow[] }) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold">Salary structures</h2>
        <p className="mt-1 text-xs text-slate-400">
          Monthly earnings, statutory flags (EPF, ESIC, PT, TDS override), and NEFT payout bank
          details per employee.
        </p>
      </div>
      <div className="space-y-3">
        {structures.map((row) => (
          <StructureRowForm key={row.employeeId} row={row} />
        ))}
      </div>
    </section>
  );
}

function StructureRowForm({ row }: { row: SalaryStructureRow }) {
  const [state, formAction, pending] = useActionState<PayrollActionResult, FormData>(
    saveSalaryStructure,
    INITIAL,
  );
  return (
    <form
      action={formAction}
      className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3"
    >
      <input type="hidden" name="employeeId" value={row.employeeId} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs text-slate-400">{row.employeeCode}</span>{" "}
          <span className="text-sm font-semibold text-slate-200">{row.employeeName}</span>
        </div>
        <span className="text-xs text-emerald-300">
          Fixed Gross: {inr.format(row.grossMonthly)}
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-4 lg:grid-cols-6">
        <label className="text-[11px] text-slate-400">
          Basic (INR)
          <input
            type="number"
            step="0.01"
            name="basicMonthly"
            defaultValue={row.basicMonthly}
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          HRA (INR)
          <input
            type="number"
            step="0.01"
            name="hraMonthly"
            defaultValue={row.hraMonthly}
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          Special Allow.
          <input
            type="number"
            step="0.01"
            name="specialAllowanceMonthly"
            defaultValue={row.specialAllowanceMonthly}
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          Other Allow.
          <input
            type="number"
            step="0.01"
            name="otherAllowanceMonthly"
            defaultValue={row.otherAllowanceMonthly}
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          Bank Account
          <input
            type="text"
            name="bankAccountNumber"
            defaultValue={row.bankAccountNumber ?? ""}
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          IFSC
          <input
            type="text"
            name="bankIfsc"
            defaultValue={row.bankIfsc ?? ""}
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs uppercase text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          Bank Name
          <input
            type="text"
            name="bankName"
            defaultValue={row.bankName ?? ""}
            placeholder="HDFC Bank"
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          PAN
          <input
            type="text"
            name="pan"
            maxLength={16}
            defaultValue={row.pan ?? ""}
            placeholder="ABCDE1234F"
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs uppercase text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          UAN
          <input
            type="text"
            name="uan"
            maxLength={24}
            defaultValue={row.uan ?? ""}
            placeholder="100123456789"
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          TDS Override (INR)
          <input
            type="number"
            step="0.01"
            min="0"
            name="tdsMonthlyOverride"
            defaultValue={row.tdsMonthlyOverride ?? ""}
            placeholder="Auto"
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>
        <label className="text-[11px] text-slate-400">
          OT Rate / hr (INR)
          <input
            type="number"
            step="0.01"
            min="0"
            name="overtimeHourlyRate"
            defaultValue={row.overtimeHourlyRate ?? ""}
            placeholder="Auto"
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-4 text-xs text-slate-300">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="pfApplicable" defaultChecked={row.pfApplicable} /> EPF
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="pfWageCap" defaultChecked={row.pfWageCap} /> PF 15k Cap
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="esiApplicable" defaultChecked={row.esiApplicable} /> ESIC
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="ptApplicable" defaultChecked={row.ptApplicable} /> PT
          </label>
        </div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save structure"}
        </button>
      </div>
      {state.message ? (
        <p className={`text-xs ${state.ok ? "text-emerald-300" : "text-rose-300"}`}>
          {state.message}
        </p>
      ) : null}
    </form>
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
