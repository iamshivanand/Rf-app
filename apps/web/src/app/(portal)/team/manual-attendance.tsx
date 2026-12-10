"use client";

import { useActionState } from "react";
import { type ManualMarkResult, markAttendance } from "./actions";

export interface ManualAttendanceEmployee {
  id: string;
  fullName: string;
  employeeCode: string;
}

const INITIAL: ManualMarkResult = { ok: false };

/**
 * HR-only form on the team page. Attendance corrections are appended to the
 * hash chain with the reason and the acting HR user — nothing is edited in
 * place, and the employee sees the reason on their own history.
 */
export function ManualAttendanceForm({ employees }: { employees: ManualAttendanceEmployee[] }) {
  const [state, formAction, pending] = useActionState<ManualMarkResult, FormData>(
    markAttendance,
    INITIAL,
  );

  // datetime-local needs a local-time string without the Z suffix.
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000);
  const defaultStamp = now.toISOString().slice(0, 16);

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
      <h2 className="text-sm font-semibold">Mark attendance manually</h2>
      <p className="mt-1 text-xs text-slate-400">
        Appends a correction to the employee&apos;s hash chain with your reason recorded on the
        event and in the audit log. Nothing is ever edited in place.
      </p>

      <form action={formAction} className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-xs text-slate-400">
          Employee
          <select
            name="employeeId"
            required
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
          >
            <option value="">Choose an employee…</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.fullName} ({employee.employeeCode})
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-400">
          Punch
          <select
            name="type"
            defaultValue="IN"
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
          >
            <option value="IN">IN</option>
            <option value="OUT">OUT</option>
          </select>
        </label>
        <label className="text-xs text-slate-400">
          Punch time
          <input
            name="occurredAt"
            type="datetime-local"
            required
            defaultValue={defaultStamp}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
          />
        </label>
        <label className="text-xs text-slate-400">
          Reason (required)
          <input
            name="reason"
            required
            minLength={5}
            maxLength={500}
            placeholder="e.g. Forgot to punch — gate CCTV confirms 09:02 entry"
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
          />
        </label>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
          >
            {pending ? "Recording…" : "Record correction"}
          </button>
        </div>
      </form>

      {state.message ? (
        <p className={`mt-3 text-sm ${state.ok ? "text-emerald-300" : "text-rose-300"}`}>
          {state.message}
        </p>
      ) : null}
      {state.ok ? (
        <p className="mt-3 text-sm text-emerald-300">
          Correction recorded. It is visible to the employee with your reason attached.
        </p>
      ) : null}
    </section>
  );
}
