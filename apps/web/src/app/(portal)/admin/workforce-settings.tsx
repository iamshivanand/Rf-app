"use client";

import { useActionState, useState, useTransition } from "react";
import {
  assignShift,
  createHoliday,
  createShift,
  deleteHoliday,
  type WorkforceResult,
} from "./workforce-actions";

const FIELD =
  "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500";

export interface ShiftRow {
  id: string;
  name: string;
  segments: Array<{ start: string; end: string }>;
  graceMinutes: number;
  halfDayMinutes: number;
  fullDayMinutes: number;
  overtimeAfterMinutes: number;
  active: boolean;
  assignedCount: number;
}

export interface HolidayRow {
  id: string;
  date: string;
  name: string;
}

export interface AssignmentRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  shiftName: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export interface PersonRow {
  id: string;
  fullName: string;
  employeeCode: string;
}

function Feedback({ result }: { result: WorkforceResult | null }) {
  if (!result) return null;
  if (result.ok) {
    return <p className="mt-2 text-xs font-medium text-emerald-300">Saved.</p>;
  }
  return <p className="mt-2 text-xs text-rose-300">{result.message}</p>;
}

function SegmentText({ shift }: { shift: ShiftRow }) {
  return (
    <>
      {shift.segments
        .map((segment) =>
          segment.end < segment.start
            ? `${segment.start}→${segment.end}+1`
            : `${segment.start}–${segment.end}`,
        )
        .join(", ")}
    </>
  );
}

/** Shift catalogue + holiday calendar + roster assignments (POLICY_WRITE roles). */
export function WorkforceSettings({
  shifts,
  holidays,
  assignments,
  people,
}: {
  shifts: ShiftRow[];
  holidays: HolidayRow[];
  assignments: AssignmentRow[];
  people: PersonRow[];
}) {
  const [shiftState, shiftAction, shiftPending] = useActionState(createShift, {
    ok: false,
  } as WorkforceResult);
  const [holidayState, holidayAction] = useActionState(createHoliday, {
    ok: false,
  } as WorkforceResult);
  const [assignState, assignAction] = useActionState(assignShift, {
    ok: false,
  } as WorkforceResult);
  const [deleting, startDelete] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function remove(id: string) {
    setDeleteError(null);
    startDelete(async () => {
      const result = await deleteHoliday(id);
      if (!result.ok) setDeleteError(result.message ?? "Could not remove the holiday.");
    });
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
          <h2 className="text-sm font-semibold text-slate-200">Shifts</h2>
          <p className="mt-1 text-xs text-slate-500">
            One or two wall-clock blocks. An end earlier than its start crosses midnight
            (overnight). Rules feed the daily status engine used by the command center, register and
            payroll.
          </p>
          <ul className="mt-4 space-y-3">
            {shifts.map((shift) => (
              <li key={shift.id} className="rounded-lg border border-slate-800 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-100">
                    {shift.name}
                    {shift.active ? null : (
                      <span className="ml-2 text-xs font-normal text-rose-300">inactive</span>
                    )}
                  </p>
                  <span className="text-xs text-slate-500">{shift.assignedCount} assigned</span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  <SegmentText shift={shift} />
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  grace {shift.graceMinutes}m · half-day ≥ {shift.halfDayMinutes}m · full ≥{" "}
                  {shift.fullDayMinutes}m · OT after {shift.overtimeAfterMinutes}m
                </p>
              </li>
            ))}
            {shifts.length === 0 ? (
              <li className="text-xs text-slate-500">No shifts yet.</li>
            ) : null}
          </ul>

          <form action={shiftAction} className="mt-5 grid gap-3 border-t border-slate-800 pt-4">
            <label className="text-xs text-slate-400">
              Shift name
              <input name="name" required maxLength={80} placeholder="General" className={FIELD} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-400">
                Block 1 start
                <input
                  name="start1"
                  required
                  placeholder="09:00"
                  pattern="^([01]\d|2[0-3]):[0-5]\d$"
                  className={FIELD}
                />
              </label>
              <label className="text-xs text-slate-400">
                Block 1 end
                <input
                  name="end1"
                  required
                  placeholder="13:00"
                  pattern="^([01]\d|2[0-3]):[0-5]\d$"
                  className={FIELD}
                />
              </label>
              <label className="text-xs text-slate-400">
                Block 2 start (optional)
                <input
                  name="start2"
                  placeholder="14:00"
                  pattern="^([01]\d|2[0-3]):[0-5]\d$"
                  className={FIELD}
                />
              </label>
              <label className="text-xs text-slate-400">
                Block 2 end
                <input
                  name="end2"
                  placeholder="18:00"
                  pattern="^([01]\d|2[0-3]):[0-5]\d$"
                  className={FIELD}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="text-xs text-slate-400">
                Grace (m)
                <input
                  name="graceMinutes"
                  type="number"
                  min={0}
                  max={120}
                  defaultValue={10}
                  className={FIELD}
                />
              </label>
              <label className="text-xs text-slate-400">
                Half-day (m)
                <input
                  name="halfDayMinutes"
                  type="number"
                  min={30}
                  max={720}
                  defaultValue={240}
                  className={FIELD}
                />
              </label>
              <label className="text-xs text-slate-400">
                Full-day (m)
                <input
                  name="fullDayMinutes"
                  type="number"
                  min={60}
                  max={1440}
                  defaultValue={480}
                  className={FIELD}
                />
              </label>
              <label className="text-xs text-slate-400">
                OT after (m)
                <input
                  name="overtimeAfterMinutes"
                  type="number"
                  min={60}
                  max={1440}
                  defaultValue={480}
                  className={FIELD}
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={shiftPending}
              className="mt-1 w-fit rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              Create shift
            </button>
            <Feedback result={shiftState} />
          </form>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
          <h2 className="text-sm font-semibold text-slate-200">Holiday calendar</h2>
          <p className="mt-1 text-xs text-slate-500">
            Holidays and weekly offs (settings) are excluded from leave charging and from daily
            attendance.
          </p>
          <ul className="mt-4 space-y-2">
            {holidays.map((holiday) => (
              <li
                key={holiday.id}
                className="flex items-center justify-between rounded-lg border border-slate-800 px-3 py-2"
              >
                <p className="text-sm text-slate-200">
                  <span className="font-mono text-xs text-slate-400">{holiday.date}</span>{" "}
                  {holiday.name}
                </p>
                <button
                  type="button"
                  onClick={() => remove(holiday.id)}
                  disabled={deleting}
                  className="rounded border border-rose-500/40 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
                >
                  Remove
                </button>
              </li>
            ))}
            {holidays.length === 0 ? (
              <li className="text-xs text-slate-500">No holidays configured.</li>
            ) : null}
          </ul>
          {deleteError ? <p className="mt-2 text-xs text-rose-300">{deleteError}</p> : null}

          <form action={holidayAction} className="mt-5 grid gap-3 border-t border-slate-800 pt-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-400">
                Date
                <input name="date" type="date" required className={FIELD} />
              </label>
              <label className="text-xs text-slate-400">
                Name
                <input
                  name="name"
                  required
                  maxLength={120}
                  placeholder="Diwali"
                  className={FIELD}
                />
              </label>
            </div>
            <button
              type="submit"
              className="w-fit rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Add holiday
            </button>
            <Feedback result={holidayState} />
          </form>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
        <h2 className="text-sm font-semibold text-slate-200">Roster assignments</h2>
        <p className="mt-1 text-xs text-slate-500">
          Rotations are consecutive date ranges; overlaps are rejected so a day can never have two
          shifts.
        </p>

        <form action={assignAction} className="mt-4 grid gap-3 sm:grid-cols-5">
          <label className="text-xs text-slate-400 sm:col-span-2">
            Employee
            <select name="employeeId" required className={FIELD}>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.employeeCode} · {person.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-400">
            Shift
            <select name="shiftId" required className={FIELD}>
              {shifts
                .filter((shift) => shift.active)
                .map((shift) => (
                  <option key={shift.id} value={shift.id}>
                    {shift.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="text-xs text-slate-400">
            From
            <input name="effectiveFrom" type="date" required className={FIELD} />
          </label>
          <label className="text-xs text-slate-400">
            To (blank = ongoing)
            <input name="effectiveTo" type="date" className={FIELD} />
          </label>
          <div className="sm:col-span-5">
            <button
              type="submit"
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Assign shift
            </button>
            <Feedback result={assignState} />
          </div>
        </form>

        <div className="mt-5 max-h-64 overflow-auto rounded-lg border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-900 text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Employee</th>
                <th className="px-3 py-2 font-medium">Shift</th>
                <th className="px-3 py-2 font-medium">From</th>
                <th className="px-3 py-2 font-medium">To</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {assignments.map((assignment) => (
                <tr key={assignment.id}>
                  <td className="px-3 py-2 text-slate-200">
                    {assignment.employeeName}{" "}
                    <span className="text-slate-500">{assignment.employeeCode}</span>
                  </td>
                  <td className="px-3 py-2 text-slate-300">{assignment.shiftName}</td>
                  <td className="px-3 py-2 font-mono text-slate-400">{assignment.effectiveFrom}</td>
                  <td className="px-3 py-2 font-mono text-slate-400">
                    {assignment.effectiveTo ?? "ongoing"}
                  </td>
                </tr>
              ))}
              {assignments.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                    No assignments yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
