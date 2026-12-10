import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Role } from "@rfapp/policy";
import type {
  CreatePayrollPeriodRequest,
  PayrollEntryView,
  PayrollExportResponse,
  PayrollPeriodView,
  PayrollPreviewView,
} from "@rfapp/shared";
import { and, asc, desc, eq, gte, lt, lte } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import {
  attendanceEvents,
  attendanceSettings,
  employees,
  holidays,
  leaveRequests,
  payrollEntries,
  payrollPeriods,
} from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
import { AuditService } from "../audit/audit.service.js";

type PayrollPeriodRow = typeof payrollPeriods.$inferSelect;
type PayrollEntryRow = typeof payrollEntries.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const DAY_MS = 86_400_000;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Payroll periods.
 *
 * A period is one UTC calendar month. While it is `open`, the preview is
 * computed live from the attendance chain and approved leave, so corrections
 * are reflected immediately. Locking freezes one row per employee in
 * `payroll_entries`: a later punch or leave decision can no longer rewrite a
 * month that has already been paid.
 *
 * Locking and unlocking are administrative (AAL1) but permission-checked,
 * require a written reason, and are audited. Re-opening a locked month is
 * reserved for a super admin and keeps the audit trail of both actions.
 */
@Injectable()
export class PayrollService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthContext): Promise<PayrollPeriodView[]> {
    const rows = await this.db
      .select({
        period: payrollPeriods,
        lockedByName: employees.fullName,
      })
      .from(payrollPeriods)
      .leftJoin(employees, eq(employees.userId, payrollPeriods.lockedBy))
      .where(eq(payrollPeriods.tenantId, auth.tenantId))
      .orderBy(desc(payrollPeriods.periodStart));

    const periods: PayrollPeriodView[] = [];
    for (const { period, lockedByName } of rows) {
      periods.push(await this.toPeriodView(this.db, auth.tenantId, period, lockedByName));
    }
    return periods;
  }

  async create(auth: AuthContext, input: CreatePayrollPeriodRequest): Promise<PayrollPeriodView> {
    const { periodStart, periodEnd } = monthRange(input.month);

    const [existing] = await this.db
      .select({ id: payrollPeriods.id })
      .from(payrollPeriods)
      .where(
        and(
          eq(payrollPeriods.tenantId, auth.tenantId),
          eq(payrollPeriods.periodStart, periodStart),
        ),
      )
      .limit(1);
    if (existing) {
      throw new ConflictException(`a payroll period already exists for ${input.month}`);
    }

    const [inserted] = await this.db
      .insert(payrollPeriods)
      .values({ tenantId: auth.tenantId, periodStart, periodEnd, status: "open" })
      .returning();
    if (!inserted) throw new BadRequestException("could not create the payroll period");

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "payroll.period.create",
      resource: `payroll_period:${inserted.id}`,
      detail: { month: input.month, periodStart, periodEnd },
    });

    return this.toPeriodView(this.db, auth.tenantId, inserted, null);
  }

  async preview(auth: AuthContext, periodId: string): Promise<PayrollPreviewView> {
    const period = await this.requirePeriod(auth.tenantId, periodId);
    const locked = period.status === "locked";

    const [entries, lockedByName] = await Promise.all([
      locked
        ? this.readSnapshot(auth.tenantId, period.id)
        : this.computeEntries(this.db, auth.tenantId, period.periodStart, period.periodEnd),
      this.lockedByName(period),
    ]);

    const periodView = this.periodView(period, lockedByName, entries);
    return {
      period: periodView,
      entries,
      totals: {
        employees: entries.length,
        daysPresent: round2(entries.reduce((sum, entry) => sum + entry.daysPresent, 0)),
        daysLeave: round2(entries.reduce((sum, entry) => sum + entry.daysLeave, 0)),
        payableDays: round2(entries.reduce((sum, entry) => sum + entry.payableDays, 0)),
        manualCorrections: entries.reduce((sum, entry) => sum + entry.manualCorrections, 0),
      },
      locked,
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Lock a month.
   *
   * The live figures are computed inside the transaction and written as an
   * immutable per-employee snapshot. The period row is taken `for update`, so
   * two concurrent lock requests cannot both snapshot the month.
   */
  async lock(auth: AuthContext, periodId: string, reason: string): Promise<PayrollPreviewView> {
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      throw new BadRequestException("a reason of at least 5 characters is required to lock");
    }

    const entries = await this.db.transaction(async (tx) => {
      const period = await this.lockPeriodRow(tx, auth.tenantId, periodId);
      if (period.status === "locked") {
        throw new ConflictException("this payroll period is already locked");
      }

      const computed = await this.computeEntries(
        tx,
        auth.tenantId,
        period.periodStart,
        period.periodEnd,
      );

      if (computed.length > 0) {
        await tx.insert(payrollEntries).values(
          computed.map((entry) => ({
            tenantId: auth.tenantId,
            periodId: period.id,
            employeeId: entry.employeeId,
            employeeCode: entry.employeeCode,
            employeeName: entry.employeeName,
            daysPresent: entry.daysPresent.toFixed(2),
            daysLeave: entry.daysLeave.toFixed(2),
            overlapDays: entry.overlapDays.toFixed(2),
            payableDays: entry.payableDays.toFixed(2),
            lopDays: entry.lopDays.toFixed(2),
            overtimeMinutes: entry.overtimeMinutes,
            daysManual: entry.daysManual.toFixed(2),
            manualCorrections: entry.manualCorrections,
            eventCount: entry.eventCount,
            firstIn: entry.firstIn ? new Date(entry.firstIn) : null,
            lastOut: entry.lastOut ? new Date(entry.lastOut) : null,
          })),
        );
      }

      await tx
        .update(payrollPeriods)
        .set({ status: "locked", lockedAt: new Date(), lockedBy: auth.userId })
        .where(eq(payrollPeriods.id, period.id));

      return computed;
    });

    const [period] = await this.db
      .select()
      .from(payrollPeriods)
      .where(and(eq(payrollPeriods.tenantId, auth.tenantId), eq(payrollPeriods.id, periodId)))
      .limit(1);
    if (!period) throw new NotFoundException("payroll period not found");

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "payroll.period.lock",
      resource: `payroll_period:${period.id}`,
      detail: {
        month: period.periodStart.slice(0, 7),
        reason: trimmedReason,
        employees: entries.length,
        payableDays: round2(entries.reduce((sum, entry) => sum + entry.payableDays, 0)),
      },
    });

    return this.preview(auth, periodId);
  }

  /**
   * Re-open a locked month. One-way lock would be safer, but real payroll
   * corrections happen; the escape hatch is a super admin with a written
   * reason, and both the lock and the re-open stay in the audit log.
   */
  async unlock(auth: AuthContext, periodId: string, reason: string): Promise<PayrollPreviewView> {
    requireSuperAdmin(auth);
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      throw new BadRequestException("a reason of at least 5 characters is required to re-open");
    }

    const period = await this.db.transaction(async (tx) => {
      const row = await this.lockPeriodRow(tx, auth.tenantId, periodId);
      if (row.status !== "locked") {
        throw new ConflictException("this payroll period is not locked");
      }

      await tx.delete(payrollEntries).where(eq(payrollEntries.periodId, row.id));
      const [updated] = await tx
        .update(payrollPeriods)
        .set({ status: "open", lockedAt: null, lockedBy: null })
        .where(eq(payrollPeriods.id, row.id))
        .returning();
      if (!updated) throw new BadRequestException("could not re-open the payroll period");
      return updated;
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "payroll.period.unlock",
      resource: `payroll_period:${period.id}`,
      detail: { month: period.periodStart.slice(0, 7), reason: trimmedReason },
    });

    return this.preview(auth, periodId);
  }

  /** Delete an open period. A locked month must be re-opened first, so the snapshot survives. */
  async remove(auth: AuthContext, periodId: string): Promise<{ id: string; deleted: true }> {
    const period = await this.requirePeriod(auth.tenantId, periodId);
    if (period.status === "locked") {
      throw new ConflictException("re-open the period before deleting it");
    }

    await this.db.delete(payrollPeriods).where(eq(payrollPeriods.id, period.id));

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "payroll.period.delete",
      resource: `payroll_period:${period.id}`,
      detail: { month: period.periodStart.slice(0, 7) },
    });

    return { id: period.id, deleted: true };
  }

  /**
   * Export a locked period as RFC 4180 CSV. Only the frozen snapshot is
   * exported — a live month is not payable evidence yet.
   */
  async export(auth: AuthContext, periodId: string): Promise<PayrollExportResponse> {
    const period = await this.requirePeriod(auth.tenantId, periodId);
    if (period.status !== "locked") {
      throw new ConflictException("lock the period before exporting it");
    }

    const entries = await this.readSnapshot(auth.tenantId, period.id);
    const month = period.periodStart.slice(0, 7);

    const header = [
      "employee_code",
      "employee_name",
      "days_present",
      "days_leave",
      "overlap_days",
      "payable_days",
      "lop_days",
      "overtime_minutes",
      "days_manual",
      "manual_corrections",
      "event_count",
      "first_in",
      "last_out",
    ];

    const lines = [header.join(",")];
    for (const entry of entries) {
      lines.push(
        [
          csvCell(entry.employeeCode),
          csvCell(entry.employeeName),
          entry.daysPresent.toFixed(2),
          entry.daysLeave.toFixed(2),
          entry.overlapDays.toFixed(2),
          entry.payableDays.toFixed(2),
          entry.lopDays.toFixed(2),
          String(entry.overtimeMinutes),
          entry.daysManual.toFixed(2),
          String(entry.manualCorrections),
          String(entry.eventCount),
          csvCell(entry.firstIn ?? ""),
          csvCell(entry.lastOut ?? ""),
        ].join(","),
      );
    }

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "payroll.period.export",
      resource: `payroll_period:${period.id}`,
      detail: { month, employees: entries.length },
    });

    return {
      filename: `payroll-${month}.csv`,
      contentType: "text/csv; charset=utf-8",
      csv: `${lines.join("\r\n")}\r\n`,
    };
  }

  private async requirePeriod(tenantId: string, periodId: string): Promise<PayrollPeriodRow> {
    const [period] = await this.db
      .select()
      .from(payrollPeriods)
      .where(and(eq(payrollPeriods.tenantId, tenantId), eq(payrollPeriods.id, periodId)))
      .limit(1);
    if (!period) throw new NotFoundException("payroll period not found");
    return period;
  }

  /** Load a period inside a transaction and hold its row until commit. */
  private async lockPeriodRow(
    tx: Tx,
    tenantId: string,
    periodId: string,
  ): Promise<PayrollPeriodRow> {
    const [period] = await tx
      .select()
      .from(payrollPeriods)
      .where(and(eq(payrollPeriods.tenantId, tenantId), eq(payrollPeriods.id, periodId)))
      .for("update")
      .limit(1);
    if (!period) throw new NotFoundException("payroll period not found");
    return period;
  }

  private async lockedByName(period: PayrollPeriodRow): Promise<string | null> {
    if (!period.lockedBy) return null;
    const [row] = await this.db
      .select({ fullName: employees.fullName })
      .from(employees)
      .where(eq(employees.userId, period.lockedBy))
      .limit(1);
    return row?.fullName ?? null;
  }

  private async toPeriodView(
    reader: Database | Tx,
    tenantId: string,
    period: PayrollPeriodRow,
    lockedByName: string | null,
  ): Promise<PayrollPeriodView> {
    const entries =
      period.status === "locked"
        ? await this.readSnapshot(tenantId, period.id)
        : await this.computeEntries(reader, tenantId, period.periodStart, period.periodEnd);
    return this.periodView(period, lockedByName, entries);
  }

  private periodView(
    period: PayrollPeriodRow,
    lockedByName: string | null,
    entries: PayrollEntryView[],
  ): PayrollPeriodView {
    return {
      id: period.id,
      month: period.periodStart.slice(0, 7),
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      status: period.status === "locked" ? "locked" : "open",
      lockedAt: period.lockedAt ? period.lockedAt.toISOString() : null,
      lockedByName,
      employeeCount: entries.length,
      payableDays: round2(entries.reduce((sum, entry) => sum + entry.payableDays, 0)),
      manualCorrections: entries.reduce((sum, entry) => sum + entry.manualCorrections, 0),
    };
  }

  private async readSnapshot(tenantId: string, periodId: string): Promise<PayrollEntryView[]> {
    const rows = await this.db
      .select()
      .from(payrollEntries)
      .where(and(eq(payrollEntries.tenantId, tenantId), eq(payrollEntries.periodId, periodId)))
      .orderBy(asc(payrollEntries.employeeCode));

    return rows.map((row) => entryFromRow(row));
  }

  /**
   * Compute the month from the attendance chain and approved leave.
   *
   * - daysPresent   distinct UTC dates with an IN (device punch or HR manual)
   * - daysLeave     approved leave days overlapping the period
   * - overlapDays   leave days that also have a punch, counted once
   * - payableDays   daysPresent + daysLeave − overlapDays
   * - daysManual    distinct dates whose IN came from an HR correction
   * - manualCorrections every hr_manual event (IN and OUT)
   *
   * Employees with no activity in the month are skipped unless they are still
   * active, so the sheet lists the current roster but not departed staff.
   */
  private async computeEntries(
    reader: Database | Tx,
    tenantId: string,
    periodStart: string,
    periodEnd: string,
  ): Promise<PayrollEntryView[]> {
    const start = new Date(`${periodStart}T00:00:00.000Z`);
    const endExclusive = new Date(new Date(`${periodEnd}T00:00:00.000Z`).getTime() + DAY_MS);

    const [employeeRows, eventRows, leaveRows, settingsRows, holidayRows] = await Promise.all([
      reader
        .select({
          id: employees.id,
          employeeCode: employees.employeeCode,
          fullName: employees.fullName,
          status: employees.status,
        })
        .from(employees)
        .where(eq(employees.tenantId, tenantId))
        .orderBy(asc(employees.employeeCode)),
      reader
        .select({
          employeeId: attendanceEvents.employeeId,
          eventType: attendanceEvents.eventType,
          occurredAt: attendanceEvents.occurredAt,
          source: attendanceEvents.source,
        })
        .from(attendanceEvents)
        .where(
          and(
            eq(attendanceEvents.tenantId, tenantId),
            gte(attendanceEvents.occurredAt, start),
            lt(attendanceEvents.occurredAt, endExclusive),
          ),
        ),
      reader
        .select({
          employeeId: leaveRequests.employeeId,
          fromDate: leaveRequests.fromDate,
          toDate: leaveRequests.toDate,
          halfDay: leaveRequests.halfDay,
        })
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.tenantId, tenantId),
            eq(leaveRequests.status, "approved"),
            lte(leaveRequests.fromDate, periodEnd),
            gte(leaveRequests.toDate, periodStart),
          ),
        ),
      reader
        .select({
          weeklyOffDays: attendanceSettings.weeklyOffDays,
          overtimeMode: attendanceSettings.overtimeMode,
          overtimeWeeklyCapMinutes: attendanceSettings.overtimeWeeklyCapMinutes,
        })
        .from(attendanceSettings)
        .where(eq(attendanceSettings.tenantId, tenantId))
        .limit(1),
      reader
        .select({ date: holidays.date })
        .from(holidays)
        .where(
          and(
            eq(holidays.tenantId, tenantId),
            gte(holidays.date, periodStart),
            lte(holidays.date, periodEnd),
          ),
        ),
    ]);

    const weeklyOffDays = settingsRows[0]?.weeklyOffDays ?? [0, 6];
    const overtimeMode = settingsRows[0]?.overtimeMode ?? "daily";
    const weeklyCapMinutes = settingsRows[0]?.overtimeWeeklyCapMinutes ?? 2880;
    const holidaySet = new Set(holidayRows.map((row) => row.date));

    // Working days in the period: weekly offs and the holiday calendar are
    // excluded, matching the leave-charging rule. LOP ties to this number.
    let workingDays = 0;
    for (let cursor = start.getTime(); cursor < endExclusive.getTime(); cursor += DAY_MS) {
      const date = new Date(cursor).toISOString().slice(0, 10);
      const weekday = new Date(cursor).getUTCDay();
      if (weeklyOffDays.includes(weekday)) continue;
      if (holidaySet.has(date)) continue;
      workingDays += 1;
    }

    const weekKeyOf = (date: string): string => {
      // ISO week starts Monday; anchor to the UTC Monday of that week.
      const time = Date.parse(`${date}T00:00:00.000Z`);
      const day = new Date(time).getUTCDay();
      const monday = time - ((day + 6) % 7) * DAY_MS;
      return new Date(monday).toISOString().slice(0, 10);
    };

    const acc = new Map<string, Accumulator>();
    const get = (employeeId: string): Accumulator => {
      let value = acc.get(employeeId);
      if (!value) {
        value = {
          present: new Set<string>(),
          manualDates: new Set<string>(),
          leaveDates: new Map<string, number>(),
          manualCorrections: 0,
          eventCount: 0,
          firstIn: null,
          lastOut: null,
          openIn: null,
          weekWorked: new Map<string, number>(),
        };
        acc.set(employeeId, value);
      }
      return value;
    };

    for (const event of eventRows) {
      const day = event.occurredAt.toISOString().slice(0, 10);
      const entry = get(event.employeeId);
      entry.eventCount += 1;

      if (event.source === "hr_manual") {
        entry.manualCorrections += 1;
      }
      if (event.eventType === "IN" || event.eventType === "BREAK_END") {
        if (event.eventType === "IN") {
          entry.present.add(day);
          if (event.source === "hr_manual") entry.manualDates.add(day);
          if (!entry.firstIn || event.occurredAt < entry.firstIn) entry.firstIn = event.occurredAt;
        }
        // Breaks are excluded from worked time; an IN while open is ignored.
        if (!entry.openIn) entry.openIn = event.occurredAt;
      } else if (event.eventType === "OUT" || event.eventType === "BREAK_START") {
        if (entry.openIn) {
          const minutes = Math.max(
            0,
            (event.occurredAt.getTime() - entry.openIn.getTime()) / 60_000,
          );
          const weekKey = weekKeyOf(day);
          entry.weekWorked.set(weekKey, (entry.weekWorked.get(weekKey) ?? 0) + minutes);
          entry.openIn = null;
        }
        if (event.eventType === "OUT") {
          if (!entry.lastOut || event.occurredAt > entry.lastOut) entry.lastOut = event.occurredAt;
        }
      }
    }

    for (const leave of leaveRows) {
      const from = leave.fromDate > periodStart ? leave.fromDate : periodStart;
      const to = leave.toDate < periodEnd ? leave.toDate : periodEnd;
      const entry = get(leave.employeeId);
      const days = dateRange(from, to);

      days.forEach((day, index) => {
        // A half-day request counts 0.5 once; it is normally single-day.
        const value = leave.halfDay && index === 0 ? 0.5 : 1;
        entry.leaveDates.set(day, (entry.leaveDates.get(day) ?? 0) + value);
      });
    }

    const entries: PayrollEntryView[] = [];
    for (const employee of employeeRows) {
      const entry = acc.get(employee.id);
      const active = employee.status === "active";
      if (!active && !entry) continue;

      const present = entry?.present.size ?? 0;
      const leaveValues = entry ? [...entry.leaveDates.values()] : [];
      const daysLeave = round2(leaveValues.reduce((sum, value) => sum + value, 0));
      const overlapDays = entry
        ? round2(
            [...entry.leaveDates.entries()].reduce(
              (sum, [day, value]) => (entry.present.has(day) ? sum + value : sum),
              0,
            ),
          )
        : 0;
      const payableDays = round2(present + daysLeave - overlapDays);

      // Weekly OT: minutes beyond the tenant's weekly cap, summed per
      // ISO week. Daily OT is computed per day by the register engine.
      const overtimeMinutes =
        overtimeMode === "weekly" && entry
          ? Math.round(
              [...entry.weekWorked.values()].reduce(
                (sum, minutes) => sum + Math.max(0, minutes - weeklyCapMinutes),
                0,
              ),
            )
          : 0;

      // Loss of pay: working days the ledger cannot cover with a punch or
      // approved leave. Never negative.
      const lopDays = Math.max(0, round2(workingDays - payableDays));

      entries.push({
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        employeeName: employee.fullName,
        daysPresent: present,
        daysLeave,
        overlapDays,
        payableDays,
        lopDays,
        overtimeMinutes,
        daysManual: entry?.manualDates.size ?? 0,
        manualCorrections: entry?.manualCorrections ?? 0,
        eventCount: entry?.eventCount ?? 0,
        firstIn: entry?.firstIn ? entry.firstIn.toISOString() : null,
        lastOut: entry?.lastOut ? entry.lastOut.toISOString() : null,
      });
    }

    return entries;
  }
}

interface Accumulator {
  present: Set<string>;
  manualDates: Set<string>;
  leaveDates: Map<string, number>;
  manualCorrections: number;
  eventCount: number;
  firstIn: Date | null;
  lastOut: Date | null;
  /** Open IN awaiting its OUT, for worked-minute pairing. */
  openIn: Date | null;
  /** Worked minutes per ISO-week start (Monday). */
  weekWorked: Map<string, number>;
}

function entryFromRow(row: PayrollEntryRow): PayrollEntryView {
  return {
    employeeId: row.employeeId,
    employeeCode: row.employeeCode,
    employeeName: row.employeeName,
    daysPresent: Number(row.daysPresent),
    daysLeave: Number(row.daysLeave),
    overlapDays: Number(row.overlapDays),
    payableDays: Number(row.payableDays),
    lopDays: Number(row.lopDays),
    overtimeMinutes: row.overtimeMinutes,
    daysManual: Number(row.daysManual),
    manualCorrections: row.manualCorrections,
    eventCount: row.eventCount,
    firstIn: row.firstIn ? row.firstIn.toISOString() : null,
    lastOut: row.lastOut ? row.lastOut.toISOString() : null,
  };
}

function requireSuperAdmin(auth: AuthContext): void {
  const roles: readonly Role[] = auth.roles;
  if (!roles.includes("super_admin")) {
    throw new ForbiddenException("only a super admin can re-open a locked payroll period");
  }
}

/** First and last day of a UTC calendar month as YYYY-MM-DD strings. */
function monthRange(month: string): { periodStart: string; periodEnd: string } {
  if (!MONTH_PATTERN.test(month)) {
    throw new BadRequestException("month must be in YYYY-MM format");
  }
  const [yearText, monthText] = month.split("-");
  const year = Number(yearText);
  const monthIndex = Number(monthText);
  const lastDay = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  return {
    periodStart: `${month}-01`,
    periodEnd: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

/** Inclusive list of YYYY-MM-DD dates between two date-only strings. */
function dateRange(from: string, to: string): string[] {
  const days: string[] = [];
  if (from > to) return days;
  const cursor = new Date(`${from}T00:00:00.000Z`);
  const last = new Date(`${to}T00:00:00.000Z`).getTime();
  while (cursor.getTime() <= last) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function csvCell(value: string): string {
  if (!value) return "";
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
