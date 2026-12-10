import { z } from "zod";
import { Uuid } from "./auth.js";

/** Calendar date in the tenant's time zone, YYYY-MM-DD. */
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");
export type IsoDate = z.infer<typeof IsoDate>;

/** Wall-clock HH:MM (24-hour). */
const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:MM");

/**
 * One working block of a shift. `end` earlier than `start` means the block
 * crosses midnight, which is how overnight shifts are represented.
 */
export const ShiftSegment = z.object({ start: Clock, end: Clock });
export type ShiftSegment = z.infer<typeof ShiftSegment>;

const ShiftSegments = z.array(ShiftSegment).min(1).max(3);

export const CreateShiftRequest = z.object({
  name: z.string().trim().min(1).max(80),
  segments: ShiftSegments,
  /** Minutes after the shift start before a punch counts as late. */
  graceMinutes: z.number().int().min(0).max(120).default(10),
  /** Minutes before the shift end that still count as on time. */
  earlyExitGraceMinutes: z.number().int().min(0).max(120).default(10),
  /** Minimum worked minutes for a half day. */
  halfDayMinutes: z.number().int().min(30).max(720).default(240),
  /** Minimum worked minutes for a full day. */
  fullDayMinutes: z.number().int().min(60).max(1440).default(480),
  /** Worked minutes after which the surplus is overtime. */
  overtimeAfterMinutes: z.number().int().min(60).max(1440).default(480),
});

export type CreateShiftRequest = z.infer<typeof CreateShiftRequest>;

export const UpdateShiftRequest = CreateShiftRequest.partial()
  .extend({ active: z.boolean().optional() })
  .refine((value) => Object.keys(value).length > 0, "at least one field is required");

export type UpdateShiftRequest = z.infer<typeof UpdateShiftRequest>;

export interface ShiftView {
  id: string;
  name: string;
  segments: ShiftSegment[];
  graceMinutes: number;
  earlyExitGraceMinutes: number;
  halfDayMinutes: number;
  fullDayMinutes: number;
  overtimeAfterMinutes: number;
  active: boolean;
  assignedCount: number;
}

export const AssignShiftRequest = z.object({
  employeeId: Uuid,
  shiftId: Uuid,
  effectiveFrom: IsoDate,
  effectiveTo: IsoDate.nullish(),
});

export type AssignShiftRequest = z.infer<typeof AssignShiftRequest>;

export interface ShiftAssignmentView {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  shiftId: string;
  shiftName: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export const CreateHolidayRequest = z.object({
  date: IsoDate,
  name: z.string().trim().min(1).max(120),
});

export type CreateHolidayRequest = z.infer<typeof CreateHolidayRequest>;

export interface HolidayView {
  id: string;
  date: string;
  name: string;
}

/**
 * Daily attendance outcome. `late` and `earlyExit` are flags on the row, not
 * separate statuses, so a late employee still counts as present.
 */
export const DailyAttendanceStatus = z.enum([
  "present",
  "half_day",
  "absent",
  "on_leave",
  "holiday",
  "week_off",
  "in_progress",
  "unscheduled",
]);

export type DailyAttendanceStatus = z.infer<typeof DailyAttendanceStatus>;

export interface DailyAttendanceRow {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  siteId: string | null;
  siteName: string | null;
  shiftId: string | null;
  shiftName: string | null;
  status: DailyAttendanceStatus;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  /** True when the first IN is later than shift start + grace. */
  late: boolean;
  lateMinutes: number;
  /** True when the last OUT is earlier than shift end − grace. */
  earlyExit: boolean;
  earlyExitMinutes: number;
  overtimeMinutes: number;
  /** An IN with no OUT on a past day. */
  missingOut: boolean;
  leaveDays: number;
  holidayName: string | null;
}

export interface CommandCenterCounts {
  total: number;
  present: number;
  late: number;
  halfDay: number;
  onLeave: number;
  absent: number;
  holiday: number;
  weekOff: number;
  inProgress: number;
  unscheduled: number;
}

export interface CommandCenterSiteGroup {
  siteId: string | null;
  siteName: string;
  counts: CommandCenterCounts;
}

export interface CommandCenterView {
  date: string;
  timeZone: string;
  generatedAt: string;
  counts: CommandCenterCounts;
  sites: CommandCenterSiteGroup[];
  rows: DailyAttendanceRow[];
}

/** One employee-day in the statutory attendance register. */
export interface AttendanceRegisterRow extends DailyAttendanceRow {
  date: string;
}

export interface AttendanceRegisterView {
  from: string;
  to: string;
  timeZone: string;
  generatedAt: string;
  rows: AttendanceRegisterRow[];
}
