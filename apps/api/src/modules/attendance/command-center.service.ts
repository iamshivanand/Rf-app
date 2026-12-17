import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import type {
  AttendanceRegisterRow,
  AttendanceRegisterView,
  CommandCenterCounts,
  CommandCenterSiteGroup,
  CommandCenterView,
  DailyAttendanceRow,
} from "@rfapp/shared";
import { and, eq, gte, lte } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import {
  attendanceEvents,
  attendanceSettings,
  employees,
  holidays,
  leaveRequests,
  shiftAssignments,
  shiftOverrides,
  shifts,
  sites,
} from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
import { computeDailyStatus, type ShiftRule } from "./daily-status.js";
import { zonedDateString } from "./time-zone.js";

const ORG_WIDE_ROLES = ["hr_admin", "payroll", "auditor", "regional_director", "super_admin"];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function emptyCounts(): CommandCenterCounts {
  return {
    total: 0,
    present: 0,
    late: 0,
    halfDay: 0,
    onLeave: 0,
    absent: 0,
    holiday: 0,
    weekOff: 0,
    inProgress: 0,
    unscheduled: 0,
  };
}

function addToCounts(counts: CommandCenterCounts, row: DailyAttendanceRow): void {
  counts.total += 1;
  if (row.late) counts.late += 1;
  switch (row.status) {
    case "present":
      counts.present += 1;
      break;
    case "half_day":
      counts.halfDay += 1;
      break;
    case "on_leave":
      counts.onLeave += 1;
      break;
    case "absent":
      counts.absent += 1;
      break;
    case "holiday":
      counts.holiday += 1;
      break;
    case "week_off":
      counts.weekOff += 1;
      break;
    case "in_progress":
      counts.inProgress += 1;
      break;
    case "unscheduled":
      counts.unscheduled += 1;
      break;
  }
}

/**
 * Daily attendance roll-up for the HR command center.
 *
 * One row per active employee, computed from the same pure `computeDailyStatus`
 * used everywhere else. The caller's role decides the scope: HR admin, payroll,
 * auditor and super admin see the whole tenant; an HR executive sees only the
 * site they are assigned to.
 */
@Injectable()
export class CommandCenterService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async get(auth: AuthContext, requestedDate?: string): Promise<CommandCenterView> {
    const [settings] = await this.db
      .select()
      .from(attendanceSettings)
      .where(eq(attendanceSettings.tenantId, auth.tenantId))
      .limit(1);

    const timeZone = settings?.timeZone ?? "Asia/Kolkata";
    const weeklyOffDays = settings?.weeklyOffDays ?? [0, 6];
    const now = new Date();
    const date = requestedDate ?? zonedDateString(now, timeZone);
    if (!DATE_PATTERN.test(date)) {
      throw new BadRequestException("date must be YYYY-MM-DD");
    }

    const orgWide = auth.roles.some((role) => ORG_WIDE_ROLES.includes(role));
    const isHrExec = auth.roles.includes("hr_exec");
    let scopedSiteId: string | null = null;
    let scopedManagerId: string | null = null;
    if (!orgWide) {
      const [caller] = await this.db
        .select({ id: employees.id, siteId: employees.siteId })
        .from(employees)
        .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.userId, auth.userId)))
        .limit(1);
      if (isHrExec) {
        scopedSiteId = caller?.siteId ?? null;
        if (!scopedSiteId) {
          return {
            date,
            timeZone,
            generatedAt: now.toISOString(),
            counts: emptyCounts(),
            sites: [],
            rows: [],
          };
        }
      } else {
        scopedManagerId = caller?.id ?? null;
        if (!scopedManagerId) {
          return {
            date,
            timeZone,
            generatedAt: now.toISOString(),
            counts: emptyCounts(),
            sites: [],
            rows: [],
          };
        }
      }
    }

    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const eventFrom = new Date(dayStart.getTime() - 2 * DAY_MS);
    const eventTo = new Date(dayStart.getTime() + 3 * DAY_MS);

    const [
      employeeRows,
      siteRows,
      shiftRows,
      assignmentRows,
      overrideRows,
      holidayRows,
      leaveRows,
      eventRows,
    ] = await Promise.all([
      this.db
        .select({
          id: employees.id,
          code: employees.employeeCode,
          name: employees.fullName,
          siteId: employees.siteId,
          managerId: employees.managerId,
          status: employees.status,
        })
        .from(employees)
        .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.status, "active"))),
      this.db
        .select({ id: sites.id, name: sites.name })
        .from(sites)
        .where(eq(sites.tenantId, auth.tenantId)),
      this.db.select().from(shifts).where(eq(shifts.tenantId, auth.tenantId)),
      this.db.select().from(shiftAssignments).where(eq(shiftAssignments.tenantId, auth.tenantId)),
      this.db
        .select({ employeeId: shiftOverrides.employeeId, shiftId: shiftOverrides.shiftId })
        .from(shiftOverrides)
        .where(and(eq(shiftOverrides.tenantId, auth.tenantId), eq(shiftOverrides.workDate, date))),
      this.db
        .select()
        .from(holidays)
        .where(and(eq(holidays.tenantId, auth.tenantId), eq(holidays.date, date))),
      this.db
        .select({
          employeeId: leaveRequests.employeeId,
          halfDay: leaveRequests.halfDay,
        })
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.tenantId, auth.tenantId),
            eq(leaveRequests.status, "approved"),
            lte(leaveRequests.fromDate, date),
            gte(leaveRequests.toDate, date),
          ),
        ),
      this.db
        .select({
          employeeId: attendanceEvents.employeeId,
          eventType: attendanceEvents.eventType,
          occurredAt: attendanceEvents.occurredAt,
        })
        .from(attendanceEvents)
        .where(
          and(
            eq(attendanceEvents.tenantId, auth.tenantId),
            gte(attendanceEvents.occurredAt, eventFrom),
            lte(attendanceEvents.occurredAt, eventTo),
          ),
        ),
    ]);

    const siteNames = new Map(siteRows.map((site) => [site.id, site.name]));
    const shiftById = new Map(
      shiftRows.map((shift) => [
        shift.id,
        {
          name: shift.name,
          segments: shift.segments,
          graceMinutes: shift.graceMinutes,
          earlyExitGraceMinutes: shift.earlyExitGraceMinutes,
          halfDayMinutes: shift.halfDayMinutes,
          fullDayMinutes: shift.fullDayMinutes,
          overtimeAfterMinutes: shift.overtimeAfterMinutes,
        } satisfies ShiftRule,
      ]),
    );

    // A per-day override (shift swap or rota change) beats the standing
    // assignment; a null shiftId means the employee is off that day.
    const overrideByEmployee = new Map<string, string | null>();
    for (const override of overrideRows) {
      overrideByEmployee.set(override.employeeId, override.shiftId);
    }

    const assignmentsByEmployee = new Map<string, typeof assignmentRows>();
    for (const assignment of assignmentRows) {
      if (assignment.effectiveFrom > date) continue;
      if (assignment.effectiveTo && assignment.effectiveTo < date) continue;
      const list = assignmentsByEmployee.get(assignment.employeeId) ?? [];
      list.push(assignment);
      assignmentsByEmployee.set(assignment.employeeId, list);
    }

    const leaveByEmployee = new Map<string, number>();
    for (const leave of leaveRows) {
      leaveByEmployee.set(leave.employeeId, leave.halfDay ? 0.5 : 1);
    }

    const eventsByEmployee = new Map<string, { type: string; occurredAt: Date }[]>();
    for (const event of eventRows) {
      const list = eventsByEmployee.get(event.employeeId) ?? [];
      list.push({ type: event.eventType, occurredAt: event.occurredAt });
      eventsByEmployee.set(event.employeeId, list);
    }

    const holidayName = holidayRows[0]?.name ?? null;
    const rows: DailyAttendanceRow[] = [];

    for (const employee of employeeRows) {
      if (scopedSiteId && employee.siteId !== scopedSiteId) continue;
      if (scopedManagerId && employee.managerId !== scopedManagerId) continue;

      const overrideShiftId = overrideByEmployee.get(employee.id);
      const hasOverride = overrideByEmployee.has(employee.id);

      const assignments = (assignmentsByEmployee.get(employee.id) ?? []).sort((a, b) =>
        a.effectiveFrom < b.effectiveFrom ? 1 : -1,
      );
      const assignment = assignments[0];
      const shift = hasOverride
        ? overrideShiftId
          ? (shiftById.get(overrideShiftId) ?? null)
          : null
        : assignment
          ? (shiftById.get(assignment.shiftId) ?? null)
          : null;

      const result = computeDailyStatus({
        date,
        timeZone,
        weeklyOffDays,
        shift,
        holidayName,
        leaveDays: leaveByEmployee.get(employee.id) ?? 0,
        events: eventsByEmployee.get(employee.id) ?? [],
        now,
      });

      rows.push({
        employeeId: employee.id,
        employeeCode: employee.code,
        employeeName: employee.name,
        siteId: employee.siteId,
        siteName: employee.siteId ? (siteNames.get(employee.siteId) ?? null) : null,
        shiftId: hasOverride ? (overrideShiftId ?? null) : (assignment?.shiftId ?? null),
        shiftName: shift?.name ?? null,
        status: result.status,
        firstIn: result.firstIn?.toISOString() ?? null,
        lastOut: result.lastOut?.toISOString() ?? null,
        workedMinutes: result.workedMinutes,
        late: result.late,
        lateMinutes: result.lateMinutes,
        earlyExit: result.earlyExit,
        earlyExitMinutes: result.earlyExitMinutes,
        overtimeMinutes: result.overtimeMinutes,
        missingOut: result.missingOut,
        leaveDays: leaveByEmployee.get(employee.id) ?? 0,
        holidayName,
      });
    }

    rows.sort((a, b) => a.employeeName.localeCompare(b.employeeName));

    const counts = emptyCounts();
    const groups = new Map<string | null, CommandCenterSiteGroup>();
    for (const row of rows) {
      addToCounts(counts, row);
      const key = row.siteId;
      const group = groups.get(key) ?? {
        siteId: key,
        siteName: row.siteName ?? "Unassigned",
        counts: emptyCounts(),
      };
      addToCounts(group.counts, row);
      groups.set(key, group);
    }

    return {
      date,
      timeZone,
      generatedAt: now.toISOString(),
      counts,
      sites: [...groups.values()].sort((a, b) => a.siteName.localeCompare(b.siteName)),
      rows,
    };
  }

  /**
   * Statutory attendance register: one row per employee per calendar day.
   *
   * Reuses the exact same per-day computation as the command center, so the
   * register, the dashboard and payroll can never disagree. The range is
   * capped to keep the request bounded; exports are meant for a month at a
   * time.
   */
  async register(
    auth: AuthContext,
    from: string,
    to: string,
    siteId?: string,
  ): Promise<AttendanceRegisterView> {
    if (!DATE_PATTERN.test(from) || !DATE_PATTERN.test(to)) {
      throw new BadRequestException("from and to must be YYYY-MM-DD");
    }
    if (to < from) {
      throw new BadRequestException("to cannot be before from");
    }

    const start = Date.parse(`${from}T00:00:00.000Z`);
    const end = Date.parse(`${to}T00:00:00.000Z`);
    const spanDays = Math.round((end - start) / DAY_MS) + 1;
    if (!Number.isFinite(spanDays) || spanDays < 1) {
      throw new BadRequestException("invalid date range");
    }
    if (spanDays > 62) {
      throw new BadRequestException("the register covers at most 62 days at a time");
    }

    const now = new Date();
    const [settings] = await this.db
      .select()
      .from(attendanceSettings)
      .where(eq(attendanceSettings.tenantId, auth.tenantId))
      .limit(1);
    const timeZone = settings?.timeZone ?? "Asia/Kolkata";
    const weeklyOffDays = settings?.weeklyOffDays ?? [0, 6];

    const orgWide = auth.roles.some((role) => ORG_WIDE_ROLES.includes(role));
    const isHrExec = auth.roles.includes("hr_exec");
    let scopedSiteId: string | null = null;
    let scopedManagerId: string | null = null;
    if (!orgWide) {
      const [caller] = await this.db
        .select({ id: employees.id, siteId: employees.siteId })
        .from(employees)
        .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.userId, auth.userId)))
        .limit(1);
      if (isHrExec) {
        scopedSiteId = caller?.siteId ?? null;
        if (!scopedSiteId) return { from, to, timeZone, generatedAt: now.toISOString(), rows: [] };
      } else {
        scopedManagerId = caller?.id ?? null;
        if (!scopedManagerId)
          return { from, to, timeZone, generatedAt: now.toISOString(), rows: [] };
      }
    }

    const eventFrom = new Date(start - 2 * DAY_MS);
    const eventTo = new Date(end + 3 * DAY_MS);

    const [
      employeeRows,
      siteRows,
      shiftRows,
      assignmentRows,
      overrideRows,
      holidayRows,
      leaveRows,
      eventRows,
    ] = await Promise.all([
      this.db
        .select({
          id: employees.id,
          code: employees.employeeCode,
          name: employees.fullName,
          siteId: employees.siteId,
          managerId: employees.managerId,
        })
        .from(employees)
        .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.status, "active"))),
      this.db
        .select({ id: sites.id, name: sites.name })
        .from(sites)
        .where(eq(sites.tenantId, auth.tenantId)),
      this.db.select().from(shifts).where(eq(shifts.tenantId, auth.tenantId)),
      this.db.select().from(shiftAssignments).where(eq(shiftAssignments.tenantId, auth.tenantId)),
      this.db
        .select({
          employeeId: shiftOverrides.employeeId,
          workDate: shiftOverrides.workDate,
          shiftId: shiftOverrides.shiftId,
        })
        .from(shiftOverrides)
        .where(
          and(
            eq(shiftOverrides.tenantId, auth.tenantId),
            gte(shiftOverrides.workDate, from),
            lte(shiftOverrides.workDate, to),
          ),
        ),
      this.db
        .select()
        .from(holidays)
        .where(
          and(
            eq(holidays.tenantId, auth.tenantId),
            gte(holidays.date, from),
            lte(holidays.date, to),
          ),
        ),
      this.db
        .select({
          employeeId: leaveRequests.employeeId,
          fromDate: leaveRequests.fromDate,
          toDate: leaveRequests.toDate,
          halfDay: leaveRequests.halfDay,
        })
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.tenantId, auth.tenantId),
            eq(leaveRequests.status, "approved"),
            lte(leaveRequests.fromDate, to),
            gte(leaveRequests.toDate, from),
          ),
        ),
      this.db
        .select({
          employeeId: attendanceEvents.employeeId,
          eventType: attendanceEvents.eventType,
          occurredAt: attendanceEvents.occurredAt,
        })
        .from(attendanceEvents)
        .where(
          and(
            eq(attendanceEvents.tenantId, auth.tenantId),
            gte(attendanceEvents.occurredAt, eventFrom),
            lte(attendanceEvents.occurredAt, eventTo),
          ),
        ),
    ]);

    const filteredEmployees = employeeRows
      .filter((e) => {
        if (scopedSiteId && e.siteId !== scopedSiteId) return false;
        if (scopedManagerId && e.managerId !== scopedManagerId) return false;
        if (siteId && e.siteId !== siteId) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const siteNames = new Map(siteRows.map((s) => [s.id, s.name]));
    const shiftById = new Map(
      shiftRows.map((s) => [
        s.id,
        {
          name: s.name,
          segments: s.segments,
          graceMinutes: s.graceMinutes,
          earlyExitGraceMinutes: s.earlyExitGraceMinutes,
          halfDayMinutes: s.halfDayMinutes,
          fullDayMinutes: s.fullDayMinutes,
          overtimeAfterMinutes: s.overtimeAfterMinutes,
        } satisfies ShiftRule,
      ]),
    );
    const holidayByDate = new Map(holidayRows.map((h) => [h.date, h.name]));
    const overridesByKey = new Map(
      overrideRows.map((o) => [`${o.employeeId}:${o.workDate}`, o.shiftId]),
    );
    const assignmentsByEmp = new Map<string, typeof assignmentRows>();
    for (const a of assignmentRows) {
      const list = assignmentsByEmp.get(a.employeeId) ?? [];
      list.push(a);
      assignmentsByEmp.set(a.employeeId, list);
    }
    const eventsByEmp = new Map<string, { type: string; occurredAt: Date }[]>();
    for (const ev of eventRows) {
      const list = eventsByEmp.get(ev.employeeId) ?? [];
      list.push({ type: ev.eventType, occurredAt: ev.occurredAt });
      eventsByEmp.set(ev.employeeId, list);
    }

    const rows: AttendanceRegisterRow[] = [];
    for (let cursor = start; cursor <= end; cursor += DAY_MS) {
      const date = new Date(cursor).toISOString().slice(0, 10);
      const holidayName = holidayByDate.get(date) ?? null;

      for (const employee of filteredEmployees) {
        const key = `${employee.id}:${date}`;
        const hasOverride = overridesByKey.has(key);
        const overrideShiftId = overridesByKey.get(key);
        const assignment = (assignmentsByEmp.get(employee.id) ?? [])
          .filter((a) => a.effectiveFrom <= date && (!a.effectiveTo || a.effectiveTo >= date))
          .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
        const shift = hasOverride
          ? overrideShiftId
            ? (shiftById.get(overrideShiftId) ?? null)
            : null
          : assignment
            ? (shiftById.get(assignment.shiftId) ?? null)
            : null;
        const leaveForDay = leaveRows.find(
          (l) => l.employeeId === employee.id && l.fromDate <= date && l.toDate >= date,
        );
        const leaveDays = leaveForDay ? (leaveForDay.halfDay ? 0.5 : 1) : 0;

        const result = computeDailyStatus({
          date,
          timeZone,
          weeklyOffDays,
          shift,
          holidayName,
          leaveDays,
          events: eventsByEmp.get(employee.id) ?? [],
          now,
        });

        rows.push({
          date,
          employeeId: employee.id,
          employeeCode: employee.code,
          employeeName: employee.name,
          siteId: employee.siteId,
          siteName: employee.siteId ? (siteNames.get(employee.siteId) ?? null) : null,
          shiftId: hasOverride ? (overrideShiftId ?? null) : (assignment?.shiftId ?? null),
          shiftName: shift?.name ?? null,
          status: result.status,
          firstIn: result.firstIn?.toISOString() ?? null,
          lastOut: result.lastOut?.toISOString() ?? null,
          workedMinutes: result.workedMinutes,
          late: result.late,
          lateMinutes: result.lateMinutes,
          earlyExit: result.earlyExit,
          earlyExitMinutes: result.earlyExitMinutes,
          overtimeMinutes: result.overtimeMinutes,
          missingOut: result.missingOut,
          leaveDays,
          holidayName,
        });
      }
    }

    return { from, to, timeZone, generatedAt: now.toISOString(), rows };
  }
}
