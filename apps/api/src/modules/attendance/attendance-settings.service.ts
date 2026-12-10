import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import type { AttendanceSettingsView, UpdateAttendanceSettingsRequest } from "@rfapp/shared";
import { eq } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import { attendanceSettings, employees, users } from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
// Value import: AuditService is constructor-injected (see scripts/check-di-imports.mjs).
import { AuditService } from "../audit/audit.service.js";
import { isValidTimeZone } from "./time-zone.js";

/** Defaults match the schema when a tenant has never saved settings. */
const DEFAULTS = {
  enabled: false,
  time: "18:30",
  timeZone: "UTC",
  overtimeMode: "daily" as const,
  overtimeWeeklyCapMinutes: 2880,
};

export interface EnabledSettingsRow {
  tenantId: string;
  time: string;
  timeZone: string;
}

/**
 * Tenant-wide attendance automation settings.
 *
 * One row per tenant. The time is a wall-clock HH:MM in `timeZone`, not UTC, so
 * "18:30" keeps meaning 18:30 for the office even when the server or the
 * employees' phones are in a different zone.
 */
@Injectable()
export class AttendanceSettingsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async get(auth: AuthContext): Promise<AttendanceSettingsView> {
    const [row] = await this.db
      .select()
      .from(attendanceSettings)
      .where(eq(attendanceSettings.tenantId, auth.tenantId))
      .limit(1);

    if (!row) {
      return {
        enabled: DEFAULTS.enabled,
        time: DEFAULTS.time,
        timeZone: DEFAULTS.timeZone,
        overtimeMode: DEFAULTS.overtimeMode,
        overtimeWeeklyCapMinutes: DEFAULTS.overtimeWeeklyCapMinutes,
        updatedAt: null,
        updatedByName: null,
      };
    }

    let updatedByName: string | null = null;
    if (row.updatedBy) {
      const [actor] = await this.db
        .select({ fullName: employees.fullName })
        .from(users)
        .leftJoin(employees, eq(employees.userId, users.id))
        .where(eq(users.id, row.updatedBy))
        .limit(1);
      updatedByName = actor?.fullName ?? null;
    }

    return {
      enabled: row.autoPunchOutEnabled,
      time: row.autoPunchOutTime,
      timeZone: row.timeZone,
      overtimeMode: row.overtimeMode as AttendanceSettingsView["overtimeMode"],
      overtimeWeeklyCapMinutes: row.overtimeWeeklyCapMinutes,
      updatedAt: row.updatedAt.toISOString(),
      updatedByName,
    };
  }

  async update(
    auth: AuthContext,
    input: UpdateAttendanceSettingsRequest,
  ): Promise<AttendanceSettingsView> {
    if (!isValidTimeZone(input.timeZone)) {
      throw new BadRequestException(`unknown time zone: ${input.timeZone}`);
    }

    const before = await this.get(auth);

    await this.db
      .insert(attendanceSettings)
      .values({
        tenantId: auth.tenantId,
        autoPunchOutEnabled: input.enabled,
        autoPunchOutTime: input.time,
        timeZone: input.timeZone,
        overtimeMode: input.overtimeMode,
        overtimeWeeklyCapMinutes: input.overtimeWeeklyCapMinutes,
        updatedBy: auth.userId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: attendanceSettings.tenantId,
        set: {
          autoPunchOutEnabled: input.enabled,
          autoPunchOutTime: input.time,
          timeZone: input.timeZone,
          overtimeMode: input.overtimeMode,
          overtimeWeeklyCapMinutes: input.overtimeWeeklyCapMinutes,
          updatedBy: auth.userId,
          updatedAt: new Date(),
        },
      });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "attendance.settings.update",
      resource: `attendance_settings:${auth.tenantId}`,
      detail: {
        before: {
          enabled: before.enabled,
          time: before.time,
          timeZone: before.timeZone,
          overtimeMode: before.overtimeMode,
          overtimeWeeklyCapMinutes: before.overtimeWeeklyCapMinutes,
        },
        after: {
          enabled: input.enabled,
          time: input.time,
          timeZone: input.timeZone,
          overtimeMode: input.overtimeMode,
          overtimeWeeklyCapMinutes: input.overtimeWeeklyCapMinutes,
        },
      },
    });

    return this.get(auth);
  }

  /** Every tenant with auto punch-out enabled — used by the scheduler. */
  async listEnabled(): Promise<EnabledSettingsRow[]> {
    const rows = await this.db
      .select({
        tenantId: attendanceSettings.tenantId,
        time: attendanceSettings.autoPunchOutTime,
        timeZone: attendanceSettings.timeZone,
      })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.autoPunchOutEnabled, true));

    return rows;
  }

  /** Settings for one tenant, or null when auto punch-out is disabled. */
  async enabledFor(tenantId: string): Promise<EnabledSettingsRow | null> {
    const [row] = await this.db
      .select({
        tenantId: attendanceSettings.tenantId,
        time: attendanceSettings.autoPunchOutTime,
        timeZone: attendanceSettings.timeZone,
        enabled: attendanceSettings.autoPunchOutEnabled,
      })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.tenantId, tenantId))
      .limit(1);

    if (!row?.enabled) return null;
    return { tenantId: row.tenantId, time: row.time, timeZone: row.timeZone };
  }
}
