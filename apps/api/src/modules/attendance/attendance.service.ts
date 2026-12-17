import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { canonicalJson, computeEventHash, sha256Hex } from "@rfapp/crypto";
import type { Role } from "@rfapp/policy";
import type {
  ChainableEvent,
  ManualAttendanceRequest,
  ManualAttendanceResponse,
  PunchRequest,
  PunchResponse,
} from "@rfapp/shared";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import { attendanceEvents, employees } from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
import { AuditService } from "../audit/audit.service.js";
// Value import: ProofStore is constructor-injected (see scripts/check-di-imports.mjs).
import { ProofStore } from "../identity/proof.store.js";
import { SelfieStoreService } from "../storage/selfie-store.service.js";

export interface AttendanceHistoryItem {
  id: string;
  eventType: string;
  occurredAt: string;
  recordedAt: string;
  inGeofence: boolean | null;
  offlineVerified: boolean;
  /** Object-storage key of the retained selfie; null when retention is off. */
  selfieKey: string | null;
  hash: string;
  source: string;
  manualReason: string | null;
  recordedByName: string | null;
}

export interface TeamAttendanceItem extends AttendanceHistoryItem {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
}

/** Roles that may read attendance across the whole tenant. */
const ORG_WIDE_ROLES: ReadonlySet<Role> = new Set<Role>([
  "super_admin",
  "hr_admin",
  "regional_director",
  "auditor",
]);

/** Roles scoped to the employees at their own site. */
const SITE_SCOPED_ROLES: ReadonlySet<Role> = new Set<Role>(["hr_exec"]);

const DAY_MS = 86_400_000;
const MAX_RANGE_DAYS = 92;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class AttendanceService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly proofs: ProofStore,
    private readonly selfies: SelfieStoreService,
    private readonly audit: AuditService,
  ) {}

  async punch(auth: AuthContext, input: PunchRequest): Promise<PunchResponse> {
    if (!auth.action) {
      throw new UnauthorizedException("step-up required");
    }

    const proof = await this.proofs.take(auth.action.jti);
    if (!proof) {
      throw new UnauthorizedException("step-up proof expired; please authenticate again");
    }
    if (proof.tenantId !== auth.tenantId || proof.userId !== auth.userId) {
      throw new ForbiddenException("step-up proof principal mismatch");
    }
    if (!proof.inGeofence) {
      throw new ForbiddenException("punch rejected: you are outside the office geofence");
    }

    const employee = await this.requireEmployee(auth);
    if (!employee.siteId) {
      throw new ForbiddenException(
        "no office is assigned to your account; ask HR to assign one before punching",
      );
    }
    // The step-up already resolved presence against this office, but re-check:
    // HR may have moved the employee between the step-up and the punch.
    if (proof.siteId !== employee.siteId) {
      throw new ForbiddenException(
        "your assigned office changed during authentication; please punch again",
      );
    }

    const existing = await this.findByClientEventId(auth.tenantId, input.clientEventId);
    if (existing) return existing;

    const occurredAt = new Date(input.occurredAt);
    const nowMs = Date.now();
    if (occurredAt.getTime() > nowMs + 5 * 60_000) {
      throw new BadRequestException("occurredAt cannot be more than 5 minutes in the future");
    }
    if (occurredAt.getTime() < nowMs - 7 * DAY_MS) {
      throw new BadRequestException("occurredAt is too old for a live punch");
    }
    const payloadHash = auth.action.payloadHash;
    const actionTokenJti = auth.action.jti;

    return this.db.transaction(async (tx) => {
      // Serialise appends per employee so the hash chain cannot fork.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${employee.id}))`);

      const [last] = await tx
        .select({ hash: attendanceEvents.hash })
        .from(attendanceEvents)
        .where(
          and(
            eq(attendanceEvents.tenantId, auth.tenantId),
            eq(attendanceEvents.employeeId, employee.id),
          ),
        )
        .orderBy(desc(attendanceEvents.recordedAt), desc(attendanceEvents.id))
        .limit(1);

      const chainable: ChainableEvent = {
        tenantId: auth.tenantId,
        employeeId: employee.id,
        eventType: input.type,
        occurredAt: input.occurredAt,
        clientEventId: input.clientEventId,
        payloadHash,
        actionTokenJti,
        prevHash: last?.hash ?? null,
      };
      const hash = computeEventHash(chainable);

      const [inserted] = await tx
        .insert(attendanceEvents)
        .values({
          tenantId: auth.tenantId,
          employeeId: employee.id,
          deviceId: proof.deviceId,
          eventType: input.type,
          occurredAt,
          aal: 2,
          faceScore: proof.faceScore.toFixed(4),
          livenessScore: proof.livenessScore.toFixed(4),
          location: proof.location,
          inGeofence: proof.inGeofence,
          selfieKey: proof.selfieKey,
          offlineVerified: false,
          clientEventId: input.clientEventId,
          payloadHash,
          actionTokenJti,
          prevHash: chainable.prevHash,
          hash,
        })
        .returning({ id: attendanceEvents.id, recordedAt: attendanceEvents.recordedAt });

      if (!inserted) {
        throw new BadRequestException("could not append attendance event");
      }

      return {
        eventId: inserted.id,
        hash,
        recordedAt: inserted.recordedAt.toISOString(),
        offlineVerified: false,
        dailyStatus: null,
      } satisfies PunchResponse;
    });
  }

  /**
   * Presigned URL for a retained selfie.
   *
   * Only the employee who owns the event, or a caller with team/org read
   * scope over that employee, may view the frame. The URL is short-lived and
   * points straight at object storage, so the image never flows through this
   * API.
   */
  async selfieUrl(
    auth: AuthContext,
    eventId: string,
  ): Promise<{ url: string | null; expiresIn: number }> {
    const [row] = await this.db
      .select({
        selfieKey: attendanceEvents.selfieKey,
        employeeId: attendanceEvents.employeeId,
      })
      .from(attendanceEvents)
      .where(and(eq(attendanceEvents.tenantId, auth.tenantId), eq(attendanceEvents.id, eventId)))
      .limit(1);
    if (!row) throw new NotFoundException("attendance event not found");
    if (!row.selfieKey) return { url: null, expiresIn: 0 };

    const employee = await this.requireEmployee(auth);
    const isOwner = row.employeeId === employee.id;
    const orgWide = auth.roles.some((role) =>
      ["hr_admin", "payroll", "auditor", "regional_director", "super_admin"].includes(role),
    );
    if (!isOwner && !orgWide) {
      let inScope = false;
      if (auth.roles.includes("manager")) {
        const [target] = await this.db
          .select({ managerId: employees.managerId })
          .from(employees)
          .where(eq(employees.id, row.employeeId))
          .limit(1);
        inScope = target?.managerId === employee.id;
      }
      if (!inScope && auth.roles.includes("hr_exec")) {
        const [caller] = await this.db
          .select({ siteId: employees.siteId })
          .from(employees)
          .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.id, employee.id)))
          .limit(1);
        const [target] = await this.db
          .select({ siteId: employees.siteId })
          .from(employees)
          .where(eq(employees.id, row.employeeId))
          .limit(1);
        inScope = Boolean(caller?.siteId && target?.siteId && caller.siteId === target.siteId);
      }
      if (!inScope) {
        throw new ForbiddenException("you cannot view this employee's selfie");
      }
    }

    const url = this.selfies.presignUrl(row.selfieKey);
    if (!url) throw new BadRequestException("selfie retention is not configured");
    return { url, expiresIn: 600 };
  }

  async history(auth: AuthContext, limit = 50): Promise<AttendanceHistoryItem[]> {
    const employee = await this.requireEmployee(auth);
    const capped = Math.min(Math.max(limit, 1), 200);

    const rows = await this.db
      .select({ event: attendanceEvents, recordedByName: employees.fullName })
      .from(attendanceEvents)
      .leftJoin(employees, eq(employees.userId, attendanceEvents.recordedBy))
      .where(
        and(
          eq(attendanceEvents.tenantId, auth.tenantId),
          eq(attendanceEvents.employeeId, employee.id),
        ),
      )
      .orderBy(desc(attendanceEvents.occurredAt), desc(attendanceEvents.recordedAt))
      .limit(capped);

    return rows.map(({ event, recordedByName }) => ({
      id: event.id,
      eventType: event.eventType,
      occurredAt: event.occurredAt.toISOString(),
      recordedAt: event.recordedAt.toISOString(),
      inGeofence: event.inGeofence,
      selfieKey: event.selfieKey,
      offlineVerified: event.offlineVerified,
      hash: event.hash,
      source: event.source,
      manualReason: event.manualReason,
      recordedByName,
    }));
  }

  /**
   * Attendance for the caller's scope.
   *
   * Managers see their direct reports; `hr_exec` sees employees at their own
   * site; HR admin, auditor and super admin see the whole tenant. The scope is
   * derived from the caller's roles on the server, never from a query param.
   */
  async team(
    auth: AuthContext,
    fromDate?: string,
    toDate?: string,
    limit = 200,
  ): Promise<TeamAttendanceItem[]> {
    const caller = await this.requireEmployee(auth);
    const { from, toExclusive } = resolveRange(fromDate, toDate);
    const capped = Math.min(Math.max(limit, 1), 500);

    const filters = [
      eq(attendanceEvents.tenantId, auth.tenantId),
      gte(attendanceEvents.occurredAt, from),
      lt(attendanceEvents.occurredAt, toExclusive),
    ];

    const orgWide = auth.roles.some((role) => ORG_WIDE_ROLES.has(role));
    const siteScoped = !orgWide && auth.roles.some((role) => SITE_SCOPED_ROLES.has(role));

    if (siteScoped) {
      if (!caller.siteId) {
        throw new ForbiddenException("no site is assigned to this account");
      }
      filters.push(eq(employees.siteId, caller.siteId));
    } else if (!orgWide) {
      filters.push(eq(employees.managerId, caller.id));
    }

    const rows = await this.db
      .select({ event: attendanceEvents, employee: employees })
      .from(attendanceEvents)
      .innerJoin(employees, eq(employees.id, attendanceEvents.employeeId))
      .where(and(...filters))
      .orderBy(desc(attendanceEvents.occurredAt), desc(attendanceEvents.recordedAt))
      .limit(capped);

    const recorderUserIds = [
      ...new Set(rows.map((r) => r.event.recordedBy).filter((id): id is string => Boolean(id))),
    ];
    const recorderNames = new Map<string, string>();
    if (recorderUserIds.length > 0) {
      const recorders = await this.db
        .select({ userId: employees.userId, fullName: employees.fullName })
        .from(employees)
        .where(eq(employees.tenantId, auth.tenantId));
      for (const rec of recorders) {
        if (recorderUserIds.includes(rec.userId)) {
          recorderNames.set(rec.userId, rec.fullName);
        }
      }
    }

    return rows.map(({ event, employee }) => ({
      id: event.id,
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      employeeName: employee.fullName,
      eventType: event.eventType,
      occurredAt: event.occurredAt.toISOString(),
      recordedAt: event.recordedAt.toISOString(),
      inGeofence: event.inGeofence,
      selfieKey: event.selfieKey,
      offlineVerified: event.offlineVerified,
      hash: event.hash,
      source: event.source,
      manualReason: event.manualReason,
      recordedByName: event.recordedBy ? (recorderNames.get(event.recordedBy) ?? null) : null,
    }));
  }

  /**
   * HR marks attendance for someone else.
   *
   * A portal correction is not a biometric assertion, so it is appended at
   * AAL1 with a mandatory reason, the acting HR user recorded on the event and
   * in the audit log, and `source = "hr_manual"`. It lands in the same
   * append-only hash chain as a device punch; nothing is ever edited in place.
   */
  async manual(
    auth: AuthContext,
    input: ManualAttendanceRequest,
  ): Promise<ManualAttendanceResponse> {
    const [target] = await this.db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.id, input.employeeId)))
      .limit(1);
    if (!target) throw new NotFoundException("employee not found");

    const occurredAt = new Date(input.occurredAt);
    if (occurredAt.getTime() > Date.now() + 5 * 60_000) {
      throw new BadRequestException("occurredAt cannot be more than 5 minutes in the future");
    }

    const occurredIso = occurredAt.toISOString();
    const reason = input.reason.trim();
    const payloadHash = sha256Hex(
      canonicalJson({
        source: "hr_manual",
        employeeId: input.employeeId,
        eventType: input.type,
        occurredAt: occurredIso,
        reason,
        actorId: auth.userId,
      }),
    );
    const clientEventId = randomUUID();

    const created = await this.db.transaction(async (tx) => {
      // Serialise appends per employee so the hash chain cannot fork.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${target.id}))`);

      const [last] = await tx
        .select({ hash: attendanceEvents.hash })
        .from(attendanceEvents)
        .where(
          and(
            eq(attendanceEvents.tenantId, auth.tenantId),
            eq(attendanceEvents.employeeId, target.id),
          ),
        )
        .orderBy(desc(attendanceEvents.recordedAt), desc(attendanceEvents.id))
        .limit(1);

      const chainable: ChainableEvent = {
        tenantId: auth.tenantId,
        employeeId: target.id,
        eventType: input.type,
        occurredAt: occurredIso,
        clientEventId,
        payloadHash,
        actionTokenJti: null,
        prevHash: last?.hash ?? null,
      };
      const hash = computeEventHash(chainable);

      const [inserted] = await tx
        .insert(attendanceEvents)
        .values({
          tenantId: auth.tenantId,
          employeeId: target.id,
          deviceId: null,
          eventType: input.type,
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
          source: "hr_manual",
          manualReason: reason,
          recordedBy: auth.userId,
        })
        .returning({ id: attendanceEvents.id, recordedAt: attendanceEvents.recordedAt });
      if (!inserted) throw new BadRequestException("could not append attendance event");

      return {
        eventId: inserted.id,
        hash,
        recordedAt: inserted.recordedAt.toISOString(),
        employeeId: target.id,
        eventType: input.type,
        occurredAt: occurredIso,
        source: "hr_manual",
        manualReason: reason,
      } satisfies ManualAttendanceResponse;
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "attendance.manual",
      resource: `attendance_event:${created.eventId}`,
      detail: {
        employeeId: target.id,
        eventType: input.type,
        occurredAt: occurredIso,
        reason,
      },
    });

    return created;
  }

  private async requireEmployee(auth: AuthContext) {
    const [employee] = await this.db
      .select({ id: employees.id, siteId: employees.siteId })
      .from(employees)
      .where(and(eq(employees.userId, auth.userId), eq(employees.tenantId, auth.tenantId)))
      .limit(1);
    if (!employee) {
      throw new ForbiddenException("no employee record is linked to this account");
    }
    return employee;
  }

  private async findByClientEventId(
    tenantId: string,
    clientEventId: string,
  ): Promise<PunchResponse | null> {
    const [row] = await this.db
      .select()
      .from(attendanceEvents)
      .where(
        and(
          eq(attendanceEvents.tenantId, tenantId),
          eq(attendanceEvents.clientEventId, clientEventId),
        ),
      )
      .limit(1);

    if (!row) return null;

    return {
      eventId: row.id,
      hash: row.hash,
      recordedAt: row.recordedAt.toISOString(),
      offlineVerified: row.offlineVerified,
      dailyStatus: null,
    };
  }
}

/**
 * Inclusive calendar-date range in UTC. Defaults to the last 7 days and is
 * capped so a single request cannot scan an unbounded slice of the chain.
 */
function resolveRange(fromDate?: string, toDate?: string): { from: Date; toExclusive: Date } {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const to = toDate ? parseDateOnly(toDate) : today;
  if (!to) throw new BadRequestException("to must be a valid YYYY-MM-DD date");

  const from = fromDate ? parseDateOnly(fromDate) : new Date(to.getTime() - 6 * DAY_MS);
  if (!from) throw new BadRequestException("from must be a valid YYYY-MM-DD date");
  if (from.getTime() > to.getTime()) {
    throw new BadRequestException("from must be on or before to");
  }

  const toExclusive = new Date(to.getTime() + DAY_MS);
  if ((toExclusive.getTime() - from.getTime()) / DAY_MS > MAX_RANGE_DAYS) {
    throw new BadRequestException(`range must be ${MAX_RANGE_DAYS} days or fewer`);
  }

  return { from, toExclusive };
}

function parseDateOnly(value: string): Date | null {
  if (!DATE_ONLY.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10) === value ? parsed : null;
}
