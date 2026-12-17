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
import {
  type LocationProof,
  ProtectedAction,
  type RegularisationDecisionRequest,
  type RegularisationSubmitRequest,
  type RegularisationView,
} from "@rfapp/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import {
  attendanceEvents,
  attendanceRegularisations,
  attendanceSettings,
  employees,
  users,
} from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
import { zonedDateString, zonedTimeToUtc } from "../attendance/time-zone.js";
// Value imports: all are constructor-injected (see scripts/check-di-imports.mjs).
import { AuditService } from "../audit/audit.service.js";
import { ProofStore } from "../identity/proof.store.js";
import { MailService } from "../mail/mail.service.js";

type RegularisationRow = typeof attendanceRegularisations.$inferSelect;

const HR_ROLES: ReadonlySet<Role> = new Set<Role>(["super_admin", "hr_admin", "hr_exec"]);

/**
 * Missed-punch corrections.
 *
 * Employees submit at AAL2 from the app (fingerprint + selfie + location). A
 * manager or HR approves from the app at AAL2 or from the portal at AAL1 with
 * a written note. Approval appends IN/OUT events to the same append-only,
 * hash-chained attendance log as a real punch, so payroll cannot tell the
 * difference between a correction and a device event except by `source`.
 */
@Injectable()
export class RegularisationService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly proofs: ProofStore,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  async submit(
    auth: AuthContext,
    input: RegularisationSubmitRequest,
    channel: "step_up" | "portal" = "step_up",
  ): Promise<RegularisationView> {
    const employee = await this.requireEmployee(auth);

    if (channel === "portal" && input.reason.trim().length < 5) {
      throw new BadRequestException(
        "a short reason (at least 5 characters) is required when submitting from the portal",
      );
    }

    const action =
      channel === "step_up"
        ? this.requireAction(auth, ProtectedAction.REGULARISATION_SUBMIT)
        : null;

    const duplicate = await this.findByIdempotencyKey(auth.tenantId, input.clientRequestId);
    if (duplicate) return toView(duplicate, true);

    let location: LocationProof | null = null;
    let faceScore: string | null = null;
    let livenessScore: string | null = null;
    if (action) {
      const proof = await this.consumeProof(auth, action.jti);
      location = proof.location;
      faceScore = proof.faceScore.toFixed(4);
      livenessScore = proof.livenessScore.toFixed(4);
    }

    const [settings] = await this.db
      .select({ timeZone: attendanceSettings.timeZone })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.tenantId, auth.tenantId))
      .limit(1);
    const timeZone = settings?.timeZone ?? "Asia/Kolkata";
    const today = zonedDateString(new Date(), timeZone);
    if (input.workDate > today) {
      throw new BadRequestException("a correction cannot be requested for a future date");
    }

    const [created] = await this.db
      .insert(attendanceRegularisations)
      .values({
        tenantId: auth.tenantId,
        employeeId: employee.id,
        workDate: input.workDate,
        inTime: input.inTime ?? null,
        outTime: input.outTime ?? null,
        reason: input.reason.trim(),
        channel,
        clientRequestId: input.clientRequestId,
        payloadHash: action?.payloadHash ?? null,
        actionTokenJti: action?.jti ?? null,
        location,
        faceScore,
        livenessScore,
      })
      .returning();
    if (!created) throw new BadRequestException("could not record the regularisation request");

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "regularisation.submit",
      resource: `regularisation:${created.id}`,
      detail: {
        workDate: created.workDate,
        inTime: created.inTime,
        outTime: created.outTime,
        channel,
        actionTokenJti: action?.jti ?? null,
      },
    });

    if (employee.managerId) {
      const [mgr] = await this.db
        .select({ email: users.email })
        .from(employees)
        .innerJoin(users, eq(users.id, employees.userId))
        .where(eq(employees.id, employee.managerId))
        .limit(1);
      if (mgr?.email) {
        void this.mail.sendMail({
          to: mgr.email,
          subject: `Attendance correction requested for ${created.workDate}`,
          text: `An attendance correction was submitted for ${created.workDate} (${created.inTime ?? "—"} to ${created.outTime ?? "—"}).\nReason: ${created.reason}\n\nOpen the RFApp HR portal to review.`,
        });
      }
    }

    return toView(created, true);
  }

  async mine(auth: AuthContext, limit = 50): Promise<RegularisationView[]> {
    const employee = await this.requireEmployee(auth);
    const rows = await this.db
      .select()
      .from(attendanceRegularisations)
      .where(
        and(
          eq(attendanceRegularisations.tenantId, auth.tenantId),
          eq(attendanceRegularisations.employeeId, employee.id),
        ),
      )
      .orderBy(desc(attendanceRegularisations.appliedAt))
      .limit(Math.min(Math.max(limit, 1), 200));

    return rows.map((row) => toView(row, true));
  }

  async pending(auth: AuthContext): Promise<RegularisationView[]> {
    const approver = await this.requireEmployee(auth);
    const isHr = auth.roles.some((role) => HR_ROLES.has(role));
    const isAuditor = auth.roles.includes("auditor");

    const filters = [
      eq(attendanceRegularisations.tenantId, auth.tenantId),
      eq(attendanceRegularisations.status, "pending"),
    ];
    if (!isHr && !isAuditor) filters.push(eq(employees.managerId, approver.id));

    const rows = await this.db
      .select({ request: attendanceRegularisations, employee: employees })
      .from(attendanceRegularisations)
      .innerJoin(employees, eq(employees.id, attendanceRegularisations.employeeId))
      .where(and(...filters))
      .orderBy(attendanceRegularisations.workDate)
      .limit(200);

    return rows.map(({ request, employee }) => {
      const canDecide = !isAuditor && (isHr || employee.managerId === approver.id);
      return toView(request, false, employee.employeeCode, employee.fullName, canDecide);
    });
  }

  async decide(
    auth: AuthContext,
    input: RegularisationDecisionRequest,
    channel: "step-up" | "portal" = "step-up",
  ): Promise<RegularisationView> {
    const approver = await this.requireEmployee(auth);

    let actionTokenJti: string | null = null;
    if (channel === "step-up") {
      const action = this.requireAction(auth, ProtectedAction.REGULARISATION_APPROVE);
      await this.consumeProof(auth, action.jti);
      actionTokenJti = action.jti;
    } else if (!input.note || input.note.trim().length < 5) {
      throw new BadRequestException(
        "a decision note (at least 5 characters) is required when deciding from the portal",
      );
    }

    const [settings] = await this.db
      .select({ timeZone: attendanceSettings.timeZone })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.tenantId, auth.tenantId))
      .limit(1);
    const timeZone = settings?.timeZone ?? "Asia/Kolkata";

    const result = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ request: attendanceRegularisations, employee: employees })
        .from(attendanceRegularisations)
        .innerJoin(employees, eq(employees.id, attendanceRegularisations.employeeId))
        .where(
          and(
            eq(attendanceRegularisations.id, input.requestId),
            eq(attendanceRegularisations.tenantId, auth.tenantId),
          ),
        )
        .limit(1)
        .for("update", { of: attendanceRegularisations });

      if (!row) throw new NotFoundException("regularisation request not found");
      if (row.request.status !== "pending") {
        throw new BadRequestException(
          `this request has already been decided (${row.request.status})`,
        );
      }
      if (row.request.employeeId === approver.id) {
        throw new ForbiddenException("you cannot decide your own regularisation request");
      }

      const isHr = auth.roles.some((role) => HR_ROLES.has(role));
      if (!isHr && row.employee.managerId !== approver.id) {
        throw new ForbiddenException("this employee is not in your team");
      }

      const now = new Date();
      const appliedEventIds: string[] = [];

      if (input.decision === "approve") {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${row.request.employeeId}))`);

        const [last] = await tx
          .select({ hash: attendanceEvents.hash })
          .from(attendanceEvents)
          .where(
            and(
              eq(attendanceEvents.tenantId, auth.tenantId),
              eq(attendanceEvents.employeeId, row.request.employeeId),
            ),
          )
          .orderBy(desc(attendanceEvents.occurredAt), desc(attendanceEvents.recordedAt))
          .limit(1);

        let prevHash = last?.hash ?? null;
        const overnightOut =
          Boolean(row.request.inTime) &&
          Boolean(row.request.outTime) &&
          row.request.outTime! < row.request.inTime!;
        const outWorkDate = overnightOut
          ? new Date(Date.parse(`${row.request.workDate}T00:00:00.000Z`) + 86_400_000)
              .toISOString()
              .slice(0, 10)
          : row.request.workDate;
        const times: Array<{ type: "IN" | "OUT"; clock: string | null; workDate: string }> = [
          { type: "IN", clock: row.request.inTime, workDate: row.request.workDate },
          { type: "OUT", clock: row.request.outTime, workDate: outWorkDate },
        ];

        for (const item of times) {
          if (!item.clock) continue;
          const occurredAt = zonedTimeToUtc(item.workDate, item.clock, timeZone);
          const clientEventId = randomUUID();
          const payloadHash = sha256Hex(
            canonicalJson({
              source: "regularisation",
              regularisationId: row.request.id,
              employeeId: row.request.employeeId,
              eventType: item.type,
              occurredAt: occurredAt.toISOString(),
              actorId: auth.userId,
            }),
          );
          const chainable = {
            tenantId: auth.tenantId,
            employeeId: row.request.employeeId,
            eventType: item.type,
            occurredAt: occurredAt.toISOString(),
            clientEventId,
            payloadHash,
            actionTokenJti,
            prevHash,
          };
          const hash = computeEventHash(chainable);

          const [inserted] = await tx
            .insert(attendanceEvents)
            .values({
              tenantId: auth.tenantId,
              employeeId: row.request.employeeId,
              deviceId: null,
              eventType: item.type,
              occurredAt,
              aal: channel === "step-up" ? 2 : 1,
              inGeofence: null,
              offlineVerified: false,
              clientEventId,
              payloadHash,
              actionTokenJti,
              prevHash,
              hash,
              source: "regularisation",
              manualReason: `Regularisation approved: ${row.request.reason}`,
              recordedBy: auth.userId,
            })
            .returning({ id: attendanceEvents.id });
          if (!inserted) throw new BadRequestException("could not append the correction event");
          appliedEventIds.push(inserted.id);
          prevHash = hash;
        }
      }

      const [updated] = await tx
        .update(attendanceRegularisations)
        .set({
          status: input.decision === "approve" ? "approved" : "rejected",
          decidedAt: now,
          decidedBy: approver.id,
          decisionNote: input.note ?? null,
          appliedEventIds: appliedEventIds.length > 0 ? appliedEventIds : null,
        })
        .where(eq(attendanceRegularisations.id, row.request.id))
        .returning();

      return { request: updated ?? row.request, employee: row.employee };
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: `regularisation.${input.decision}`,
      resource: `regularisation:${result.request.id}`,
      detail: {
        note: input.note ?? null,
        channel,
        actionTokenJti,
        appliedEventIds: result.request.appliedEventIds,
      },
    });

    const [empUser] = await this.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, result.employee.userId))
      .limit(1);
    if (empUser?.email) {
      void this.mail.sendMail({
        to: empUser.email,
        subject: `Attendance correction ${result.request.status} (${result.request.workDate})`,
        text: `Your attendance correction for ${result.request.workDate} was ${result.request.status}.\n${input.note ? `Note: ${input.note}` : ""}`,
      });
    }

    return toView(result.request, false, result.employee.employeeCode, result.employee.fullName);
  }

  // -------------------------------------------------------------- helpers

  private requireAction(auth: AuthContext, expected: ProtectedAction) {
    if (!auth.action) throw new UnauthorizedException("step-up required");
    if (auth.action.action !== expected) {
      throw new ForbiddenException("action token was issued for a different action");
    }
    return auth.action;
  }

  private async consumeProof(auth: AuthContext, jti: string) {
    const proof = await this.proofs.take(jti);
    if (!proof) {
      throw new UnauthorizedException("step-up proof expired; please authenticate again");
    }
    if (proof.tenantId !== auth.tenantId || proof.userId !== auth.userId) {
      throw new ForbiddenException("step-up proof principal mismatch");
    }
    return proof;
  }

  private async requireEmployee(auth: AuthContext) {
    const [employee] = await this.db
      .select({ id: employees.id, managerId: employees.managerId })
      .from(employees)
      .where(and(eq(employees.userId, auth.userId), eq(employees.tenantId, auth.tenantId)))
      .limit(1);
    if (!employee) {
      throw new ForbiddenException("no employee record is linked to this account");
    }
    return employee;
  }

  private async findByIdempotencyKey(
    tenantId: string,
    clientRequestId: string,
  ): Promise<RegularisationRow | null> {
    const [row] = await this.db
      .select()
      .from(attendanceRegularisations)
      .where(
        and(
          eq(attendanceRegularisations.tenantId, tenantId),
          eq(attendanceRegularisations.clientRequestId, clientRequestId),
        ),
      )
      .limit(1);
    return row ?? null;
  }
}

function toView(
  row: RegularisationRow,
  ownedByCaller: boolean,
  employeeCode?: string,
  employeeName?: string,
  canDecide = false,
): RegularisationView {
  return {
    id: row.id,
    employeeId: row.employeeId,
    employeeCode,
    employeeName,
    workDate: row.workDate,
    inTime: row.inTime,
    outTime: row.outTime,
    reason: row.reason,
    status: row.status as RegularisationView["status"],
    channel: row.channel as RegularisationView["channel"],
    appliedAt: row.appliedAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decisionNote: row.decisionNote,
    canCancel: ownedByCaller && row.status === "pending",
    canDecide,
  };
}
