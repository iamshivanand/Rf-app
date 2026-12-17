import { randomUUID } from "node:crypto";
import { ForbiddenException, Inject, Injectable, Logger } from "@nestjs/common";
import { canonicalJson, computeEventHash, sha256Hex } from "@rfapp/crypto";
import type { AutoPunchOutRunResponse, ChainableEvent } from "@rfapp/shared";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import { attendanceEvents, auditLog } from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
import { AuditService } from "../audit/audit.service.js";
import {
  AttendanceSettingsService,
  type EnabledSettingsRow,
} from "./attendance-settings.service.js";
import { zonedDateString, zonedTimeToUtc } from "./time-zone.js";

const DAY_MS = 86_400_000;
/** Only sessions that started within this window are auto-closed. */
const LOOKBACK_DAYS = 7;

/**
 * Deterministic UUID derived from a SHA-256 digest.
 *
 * Auto punch-out must be idempotent across process restarts, overlapping
 * scheduler ticks and multiple API instances. Deriving `client_event_id` from
 * (tenant, local date, employee) means a second attempt collides on the unique
 * index instead of appending a duplicate OUT.
 */
export function deterministicUuid(seed: string): string {
  const hex = sha256Hex(seed);
  const variant = ((Number.parseInt(hex[16] ?? "0", 16) & 0x3) | 0x8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

/**
 * Closes forgotten sessions at the office closing time.
 *
 * The OUT event is appended to the same per-employee hash chain as a device
 * punch, with `source = "auto_punch_out"` and no device or action token: it is
 * a server-made administrative event, not a biometric assertion. Payroll and
 * the audit page see it as a distinct source.
 */
@Injectable()
export class AutoPunchOutService {
  private readonly log = new Logger(AutoPunchOutService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly settings: AttendanceSettingsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Close open sessions for one tenant on one local date. Returns the number of
   * OUT events appended; 0 means the day was already processed or nothing was
   * open.
   */
  async runForTenant(
    tenantId: string,
    date: string,
    time: string,
    timeZone: string,
    now = new Date(),
    immediate = false,
    force = false,
  ): Promise<number> {
    // Scheduled runs use the configured closing instant. A manual "run now"
    // stamps the OUT at the moment it executes, so it also closes sessions
    // opened earlier in the same minute.
    const scheduled = zonedTimeToUtc(date, time, timeZone);
    const occurredAt = immediate || scheduled.getTime() > now.getTime() ? now : scheduled;

    // The scheduler stops once the day is marked; a manual run always scans so
    // repeat runs return 0 naturally instead of failing on the marker.
    const marked = await this.wasRun(tenantId, date);
    if (marked && !force) return 0;

    // Scheduled runs use a deterministic id per tenant/day/employee so repeated
    // ticks and other instances collide instead of double-writing. A manual
    // "run now" uses a per-invocation nonce: it is still idempotent at the
    // session level (the last event check), but it can close a session the
    // scheduler already handled earlier that day if the employee punched in
    // again afterwards.
    const idempotencyKey = immediate ? randomUUID() : date;

    const since = new Date(occurredAt.getTime() - LOOKBACK_DAYS * DAY_MS);

    const candidates = await this.db
      .select({ employeeId: attendanceEvents.employeeId })
      .from(attendanceEvents)
      .where(and(eq(attendanceEvents.tenantId, tenantId), gte(attendanceEvents.occurredAt, since)))
      .groupBy(attendanceEvents.employeeId);

    let appended = 0;
    for (const { employeeId } of candidates) {
      const closed = await this.closeIfOpen(
        tenantId,
        employeeId,
        idempotencyKey,
        occurredAt,
        since,
      );
      if (closed) appended += 1;
    }

    if (!marked) {
      await this.audit.record({
        tenantId,
        actorId: null,
        action: "attendance.auto_punch_out",
        resource: `attendance_auto:${tenantId}:${date}`,
        detail: { date, time, timeZone, employees: appended },
      });
    }

    return appended;
  }

  /** Every due tenant for the current minute. Called by the scheduler. */
  async runDue(now = new Date()): Promise<{ tenants: number; events: number }> {
    let tenants = 0;
    let events = 0;

    for (const setting of await this.settings.listEnabled()) {
      try {
        const date = zonedDateString(now, setting.timeZone);
        if (!this.isDue(setting, date, now)) continue;

        const appended = await this.runForTenant(
          setting.tenantId,
          date,
          setting.time,
          setting.timeZone,
          now,
        );
        if (appended > 0) {
          tenants += 1;
          events += appended;
        }
      } catch (error) {
        this.log.error(
          `auto punch-out failed for tenant ${setting.tenantId}: ${(error as Error).message}`,
        );
      }
    }

    return { tenants, events };
  }

  /**
   * Super-admin manual trigger. Runs the caller's tenant immediately, regardless
   * of whether the configured time has passed, so operations can test the job.
   */
  async runNow(auth: AuthContext): Promise<AutoPunchOutRunResponse> {
    if (!auth.roles.includes("super_admin")) {
      throw new ForbiddenException("only a super admin can run auto punch-out");
    }

    const setting = await this.settings.enabledFor(auth.tenantId);
    if (!setting) {
      throw new ForbiddenException("auto punch-out is disabled for this tenant");
    }

    const now = new Date();
    const date = zonedDateString(now, setting.timeZone);
    const appended = await this.runForTenant(
      setting.tenantId,
      date,
      setting.time,
      setting.timeZone,
      now,
      true,
      true,
    );

    return { days: appended > 0 ? 1 : 0, employees: appended };
  }

  private isDue(setting: EnabledSettingsRow, date: string, now: Date): boolean {
    return now.getTime() >= zonedTimeToUtc(date, setting.time, setting.timeZone).getTime();
  }

  private async wasRun(tenantId: string, date: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenantId, tenantId),
          eq(auditLog.action, "attendance.auto_punch_out"),
          eq(auditLog.resource, `attendance_auto:${tenantId}:${date}`),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  private async closeIfOpen(
    tenantId: string,
    employeeId: string,
    idempotencyKey: string,
    occurredAt: Date,
    since: Date,
  ): Promise<boolean> {
    try {
      return await this.db.transaction(async (tx) => {
        // Serialise with device punches and HR corrections on the same employee.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${employeeId}))`);

        const [last] = await tx
          .select({
            hash: attendanceEvents.hash,
            eventType: attendanceEvents.eventType,
            occurredAt: attendanceEvents.occurredAt,
          })
          .from(attendanceEvents)
          .where(
            and(
              eq(attendanceEvents.tenantId, tenantId),
              eq(attendanceEvents.employeeId, employeeId),
            ),
          )
          .orderBy(desc(attendanceEvents.occurredAt), desc(attendanceEvents.recordedAt))
          .limit(1);

        if (!last) return false;
        // Already out or on break (only close open IN / BREAK_END sessions).
        if (last.eventType !== "IN" && last.eventType !== "BREAK_END") return false;
        // The session started before the lookback window: leave it for HR.
        if (last.occurredAt < since) return false;
        // The employee punched after closing time; their own OUT should win.
        if (last.occurredAt >= occurredAt) return false;

        const clientEventId = deterministicUuid(
          `auto_punch_out:${tenantId}:${idempotencyKey}:${employeeId}`,
        );

        // A scheduled retry re-derives the same id; if it is already on the
        // chain there is nothing to append.
        const [existing] = await tx
          .select({ id: attendanceEvents.id })
          .from(attendanceEvents)
          .where(
            and(
              eq(attendanceEvents.tenantId, tenantId),
              eq(attendanceEvents.clientEventId, clientEventId),
            ),
          )
          .limit(1);
        if (existing) return false;
        const occurredIso = occurredAt.toISOString();
        const payloadHash = sha256Hex(
          canonicalJson({
            source: "auto_punch_out",
            tenantId,
            employeeId,
            eventType: "OUT",
            occurredAt: occurredIso,
            idempotencyKey,
          }),
        );

        const chainable: ChainableEvent = {
          tenantId,
          employeeId,
          eventType: "OUT",
          occurredAt: occurredIso,
          clientEventId,
          payloadHash,
          actionTokenJti: null,
          prevHash: last.hash,
        };
        const hash = computeEventHash(chainable);

        await tx.insert(attendanceEvents).values({
          tenantId,
          employeeId,
          deviceId: null,
          eventType: "OUT",
          occurredAt,
          aal: 1,
          faceScore: null,
          livenessScore: null,
          location: null,
          inGeofence: null,
          offlineVerified: false,
          clientEventId,
          payloadHash,
          actionTokenJti: null,
          prevHash: chainable.prevHash,
          hash,
          source: "auto_punch_out",
          manualReason: null,
          recordedBy: null,
        });

        return true;
      });
    } catch (error) {
      // Another instance won the race on the unique (tenant, client_event_id)
      // index: the event already exists, so this tick is a no-op. Drizzle may
      // surface the Postgres error directly or wrap it in `cause`.
      const code =
        (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code;
      if (code === "23505") return false;
      throw error;
    }
  }
}
