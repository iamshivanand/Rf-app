import type { DailyAttendanceStatus } from "@rfapp/shared";
import { parseClock, zonedDateString, zonedTimeToUtc } from "./time-zone.js";

export interface ShiftRule {
  name: string;
  segments: { start: string; end: string }[];
  graceMinutes: number;
  earlyExitGraceMinutes: number;
  halfDayMinutes: number;
  fullDayMinutes: number;
  overtimeAfterMinutes: number;
}

export interface StatusEvent {
  type: string;
  occurredAt: Date;
}

export interface DailyStatusInput {
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  timeZone: string;
  weeklyOffDays: number[];
  shift: ShiftRule | null;
  holidayName: string | null;
  /** 1 for a full day of approved leave, 0.5 for a half day, 0 otherwise. */
  leaveDays: number;
  events: StatusEvent[];
  now: Date;
}

export interface DailyStatusResult {
  status: DailyAttendanceStatus;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  late: boolean;
  lateMinutes: number;
  earlyExit: boolean;
  earlyExitMinutes: number;
  overtimeMinutes: number;
  missingOut: boolean;
}

function addDays(date: string, days: number): string {
  const [year = "1970", month = "1", day = "1"] = date.split("-");
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + days))
    .toISOString()
    .slice(0, 10);
}

function localWeekday(date: string): number {
  const [year = "1970", month = "1", day = "1"] = date.split("-");
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay();
}

function shiftWindow(date: string, shift: ShiftRule, timeZone: string): { start: Date; end: Date } {
  const first = shift.segments[0];
  const last = shift.segments[shift.segments.length - 1];
  const start = zonedTimeToUtc(date, first?.start ?? "09:00", timeZone);
  const lastStart = parseClock(last?.start ?? "18:00");
  const lastEnd = parseClock(last?.end ?? "18:00");
  const endDate = lastEnd <= lastStart ? addDays(date, 1) : date;
  return { start, end: zonedTimeToUtc(endDate, last?.end ?? "18:00", timeZone) };
}

/**
 * Turn a day's raw events into a status, worked minutes and rule flags.
 *
 * Pure by design: the command center, payroll and future reports all call this
 * same function, so a "late" in the portal cannot disagree with payroll.
 */
export function computeDailyStatus(input: DailyStatusInput): DailyStatusResult {
  const { date, timeZone, weeklyOffDays, shift, holidayName, leaveDays, now } = input;

  const today = zonedDateString(now, timeZone);
  const window = shift
    ? shiftWindow(date, shift, timeZone)
    : {
        start: zonedTimeToUtc(date, "00:00", timeZone),
        end: zonedTimeToUtc(addDays(date, 1), "00:00", timeZone),
      };

  // A little slack either side so an overnight shift or a late OUT is not lost.
  const from = window.start.getTime() - 4 * 3_600_000;
  const to = window.end.getTime() + 6 * 3_600_000;
  const events = input.events
    .filter((event) => {
      const at = event.occurredAt.getTime();
      return at >= from && at <= to;
    })
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());

  let open: Date | null = null;
  let workedMs = 0;
  let firstIn: Date | null = null;
  let lastOut: Date | null = null;

  for (const event of events) {
    if (event.type === "IN" || event.type === "BREAK_END") {
      if (!open) open = event.occurredAt;
      if (event.type === "IN" && !firstIn) firstIn = event.occurredAt;
    } else if (event.type === "OUT" || event.type === "BREAK_START") {
      if (open) {
        workedMs += Math.max(0, event.occurredAt.getTime() - open.getTime());
        open = null;
      }
      if (event.type === "OUT") lastOut = event.occurredAt;
    }
  }

  if (open && date === today && now.getTime() > open.getTime()) {
    workedMs += Math.max(0, Math.min(now.getTime(), to) - open.getTime());
  }

  const workedMinutes = Math.round(workedMs / 60_000);
  const grace = shift?.graceMinutes ?? 10;
  const earlyGrace = shift?.earlyExitGraceMinutes ?? 10;
  const halfDayMinutes = shift?.halfDayMinutes ?? 240;
  const fullDayMinutes = shift?.fullDayMinutes ?? 480;
  const overtimeAfter = shift?.overtimeAfterMinutes ?? 480;

  const lateMinutes = firstIn
    ? Math.max(0, Math.floor((firstIn.getTime() - window.start.getTime()) / 60_000))
    : 0;
  const late = firstIn ? firstIn.getTime() > window.start.getTime() + grace * 60_000 : false;
  const earlyExitMinutes = lastOut
    ? Math.max(0, Math.floor((window.end.getTime() - lastOut.getTime()) / 60_000))
    : 0;
  const earlyExit = lastOut
    ? lastOut.getTime() < window.end.getTime() - earlyGrace * 60_000
    : false;
  const overtimeMinutes = lastOut && shift ? Math.max(0, workedMinutes - overtimeAfter) : 0;
  const missingOut = Boolean(firstIn && !lastOut && date < today);

  let status: DailyAttendanceStatus;
  if (date > today) {
    status = "unscheduled";
  } else if (leaveDays >= 1) {
    status = "on_leave";
  } else if (leaveDays > 0) {
    status = "half_day";
  } else if (!firstIn && holidayName) {
    status = "holiday";
  } else if (!firstIn && weeklyOffDays.includes(localWeekday(date))) {
    status = "week_off";
  } else if (!shift && !firstIn) {
    status = "unscheduled";
  } else if (!firstIn) {
    status = "absent";
  } else if (!lastOut) {
    status = date === today ? "in_progress" : "half_day";
  } else if (workedMinutes < halfDayMinutes) {
    status = "absent";
  } else if (workedMinutes < fullDayMinutes) {
    status = "half_day";
  } else {
    status = "present";
  }

  return {
    status,
    firstIn,
    lastOut,
    workedMinutes,
    late,
    lateMinutes,
    earlyExit,
    earlyExitMinutes,
    overtimeMinutes,
    missingOut,
  };
}
