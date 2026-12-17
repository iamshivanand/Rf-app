import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Role } from "@rfapp/policy";
import {
  countWorkingDays,
  type LeaveApplyChannel,
  type LeaveApplyRequest,
  type LeaveApprovalStage,
  type LeaveBalanceView,
  type LeaveCancelRequest,
  type LeaveDecisionRequest,
  type LeaveRequestView,
  type LeaveStatus,
  type LeaveTypeView,
  type LocationProof,
  leaveDayCount,
  ProtectedAction,
} from "@rfapp/shared";
import { and, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import {
  attendanceSettings,
  employees,
  holidays,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  users,
} from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
// Value imports: all are constructor-injected (see scripts/check-di-imports.mjs).
import { AuditService } from "../audit/audit.service.js";
import { ProofStore } from "../identity/proof.store.js";
import { MailService } from "../mail/mail.service.js";

type LeaveTypeRow = typeof leaveTypes.$inferSelect;
type LeaveRequestRow = typeof leaveRequests.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const ORG_WIDE_ROLES: ReadonlySet<Role> = new Set<Role>(["super_admin", "hr_admin", "hr_exec"]);
const OPEN_STATUSES: LeaveStatus[] = ["pending", "approved"];

/**
 * Leave: apply, cancel, decide, balances.
 *
 * Applying and cancelling are AAL2 and consume a single-use step-up proof. The
 * location in that proof is stored as evidence but never gates the request
 * (`record_only` policy) — people apply for leave from home.
 *
 * Decisions can be made from the app with the same AAL2 proof, or from the HR
 * portal at AAL1 with a mandatory written note (see `decide`).
 *
 * Balance arithmetic is serialised per employee with an advisory lock, so two
 * concurrent requests cannot both spend the same remaining day.
 */
@Injectable()
export class LeaveService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly proofs: ProofStore,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  // ---------------------------------------------------------------- reads

  async types(auth: AuthContext): Promise<LeaveTypeView[]> {
    const rows = await this.db
      .select()
      .from(leaveTypes)
      .where(and(eq(leaveTypes.tenantId, auth.tenantId), eq(leaveTypes.active, true)))
      .orderBy(leaveTypes.name);

    return rows.map(toTypeView);
  }

  async balances(auth: AuthContext, year?: number): Promise<LeaveBalanceView[]> {
    const employee = await this.requireEmployee(auth);
    const targetYear = Number.isFinite(year) ? (year as number) : new Date().getUTCFullYear();

    await this.ensureBalances(auth.tenantId, employee.id, targetYear);

    const rows = await this.db
      .select({
        balance: leaveBalances,
        type: leaveTypes,
      })
      .from(leaveBalances)
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveBalances.leaveTypeId))
      .where(
        and(
          eq(leaveBalances.tenantId, auth.tenantId),
          eq(leaveBalances.employeeId, employee.id),
          eq(leaveBalances.year, targetYear),
        ),
      )
      .orderBy(leaveTypes.name);

    return rows.map(({ balance, type }) => toBalanceView(balance, type));
  }

  async mine(auth: AuthContext, limit = 50): Promise<LeaveRequestView[]> {
    const employee = await this.requireEmployee(auth);
    const capped = Math.min(Math.max(limit, 1), 200);

    const rows = await this.db
      .select({ request: leaveRequests, type: leaveTypes })
      .from(leaveRequests)
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(
        and(eq(leaveRequests.tenantId, auth.tenantId), eq(leaveRequests.employeeId, employee.id)),
      )
      .orderBy(desc(leaveRequests.appliedAt))
      .limit(capped);

    return rows.map(({ request, type }) => toRequestView(request, type, true));
  }

  /**
   * Requests awaiting a decision.
   *
   * Managers see their direct reports; HR and super admins see the whole
   * tenant. Anyone else has no `leave.read.team` permission and is stopped by
   * the guard before reaching this method.
   */
  async pending(auth: AuthContext): Promise<LeaveRequestView[]> {
    const approver = await this.requireEmployee(auth);
    const isHr = auth.roles.some((role) => ORG_WIDE_ROLES.has(role));
    const isReadOnly = auth.roles.includes("auditor") || auth.roles.includes("regional_director");

    const filters = [
      eq(leaveRequests.tenantId, auth.tenantId),
      eq(leaveRequests.status, "pending"),
    ];
    if (isReadOnly) {
      // Auditors and regional directors read every pending request but never decide one.
    } else if (isHr) {
      // HR sees the HR tier plus their own direct reports at the manager tier.
      filters.push(
        or(eq(leaveRequests.approvalStage, "hr"), eq(employees.managerId, approver.id))!,
      );
    } else {
      filters.push(
        eq(leaveRequests.approvalStage, "manager"),
        eq(employees.managerId, approver.id),
      );
    }

    const rows = await this.db
      .select({ request: leaveRequests, type: leaveTypes, employee: employees })
      .from(leaveRequests)
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
      .where(and(...filters))
      .orderBy(leaveRequests.fromDate)
      .limit(200);

    return rows.map(({ request, type, employee }) => {
      const stage = request.approvalStage as LeaveApprovalStage;
      const canDecide =
        !isReadOnly &&
        ((stage === "manager" && employee.managerId === approver.id) || (stage === "hr" && isHr));
      return toRequestView(
        request,
        type,
        false,
        employee.employeeCode,
        employee.fullName,
        canDecide,
      );
    });
  }

  // ------------------------------------------------------------ mutations

  /**
   * Create a leave request.
   *
   * `step_up` is the mobile path: an AAL2 action token binds the exact body and
   * its single-use proof supplies location, face and liveness evidence.
   * `portal` is the browser path: no biometric evidence is claimed, so the
   * channel is stored as `portal`, the evidence columns stay null (enforced by
   * a database check), a short written reason is mandatory, and the request
   * still needs a manager/HR decision.
   */
  async apply(
    auth: AuthContext,
    input: LeaveApplyRequest,
    channel: LeaveApplyChannel = "step_up",
  ): Promise<LeaveRequestView> {
    const employee = await this.requireEmployee(auth);

    if (channel === "portal" && input.reason.trim().length < 5) {
      throw new BadRequestException(
        "a short reason (at least 5 characters) is required when applying from the portal",
      );
    }

    // Validate the step-up token before touching balances, but consume its
    // proof only after the idempotency check below.
    const action =
      channel === "step_up" ? this.requireAction(auth, ProtectedAction.LEAVE_APPLY) : null;

    // Idempotency is checked before the proof is consumed, so a retry after a
    // lost response returns the original request instead of failing closed.
    const duplicate = await this.findByIdempotencyKey(auth.tenantId, input.clientRequestId);
    if (duplicate) {
      const type = await this.requireTypeById(auth.tenantId, duplicate.leaveTypeId);
      return toRequestView(duplicate, type, true);
    }

    let location: LocationProof | null = null;
    let faceScore: string | null = null;
    let livenessScore: string | null = null;
    if (action) {
      const proof = await this.consumeProof(auth, action.jti);
      location = proof.location;
      faceScore = proof.faceScore.toFixed(4);
      livenessScore = proof.livenessScore.toFixed(4);
    }

    const type = await this.requireType(auth.tenantId, input.type);

    // Leave is charged in working days: weekly offs and the tenant holiday
    // calendar are excluded, so a Friday-to-Monday request costs two days.
    const dayContext = await this.workingDayContext(auth.tenantId, input.fromDate, input.toDate);
    const calendarDays = leaveDayCount(input.fromDate, input.toDate, input.halfDay);
    const days = countWorkingDays(input.fromDate, input.toDate, dayContext, input.halfDay);
    if (days <= 0) {
      throw new BadRequestException(
        "the selected dates are all weekly offs or holidays, so there is nothing to charge",
      );
    }

    // Manager -> HR: a reporting manager decides first. If there is no manager
    // (or the manager is the employee), the request starts at the HR tier.
    const approvalStage: LeaveApprovalStage =
      type.requiresApproval && employee.managerId && employee.managerId !== employee.id
        ? "manager"
        : type.requiresApproval
          ? "hr"
          : "done";

    const year = Number.parseInt(input.fromDate.slice(0, 4), 10);

    const created = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`leave:${employee.id}`}))`);

      // Re-check inside the lock: a concurrent retry may have won the race.
      const [dup] = await tx
        .select()
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.tenantId, auth.tenantId),
            eq(leaveRequests.clientRequestId, input.clientRequestId),
          ),
        )
        .limit(1);
      if (dup) return dup;

      const [overlap] = await tx
        .select({ id: leaveRequests.id })
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.tenantId, auth.tenantId),
            eq(leaveRequests.employeeId, employee.id),
            inArray(leaveRequests.status, OPEN_STATUSES),
            lte(leaveRequests.fromDate, input.toDate),
            gte(leaveRequests.toDate, input.fromDate),
          ),
        )
        .limit(1);
      if (overlap) {
        throw new BadRequestException("these dates overlap an existing leave request");
      }

      await this.ensureBalanceRow(tx, auth.tenantId, employee.id, type, year);

      const [balance] = await tx
        .select()
        .from(leaveBalances)
        .where(
          and(
            eq(leaveBalances.tenantId, auth.tenantId),
            eq(leaveBalances.employeeId, employee.id),
            eq(leaveBalances.leaveTypeId, type.id),
            eq(leaveBalances.year, year),
          ),
        )
        .limit(1)
        .for("update");

      if (!balance) {
        throw new BadRequestException("could not load the leave balance for this period");
      }

      const available =
        Number(balance.entitledDays) - Number(balance.usedDays) - Number(balance.pendingDays);
      const enforced = type.requiresApproval && Number(type.annualQuotaDays) > 0;
      if (enforced && days > available) {
        throw new BadRequestException(
          `insufficient ${type.name.toLowerCase()} balance: ${available} day(s) available, ${days} requested`,
        );
      }

      // Types that do not require approval are booked straight away.
      const status: LeaveStatus = type.requiresApproval ? "pending" : "approved";
      const bookedColumn =
        status === "approved"
          ? { usedDays: sql`${leaveBalances.usedDays} + ${days.toFixed(1)}::numeric` }
          : { pendingDays: sql`${leaveBalances.pendingDays} + ${days.toFixed(1)}::numeric` };

      await tx.update(leaveBalances).set(bookedColumn).where(eq(leaveBalances.id, balance.id));

      const [inserted] = await tx
        .insert(leaveRequests)
        .values({
          tenantId: auth.tenantId,
          employeeId: employee.id,
          leaveTypeId: type.id,
          fromDate: input.fromDate,
          toDate: input.toDate,
          halfDay: input.halfDay,
          days: days.toFixed(1),
          reason: input.reason,
          status,
          approvalStage,
          clientRequestId: input.clientRequestId,
          channel,
          payloadHash: action?.payloadHash ?? null,
          actionTokenJti: action?.jti ?? null,
          location,
          faceScore,
          livenessScore,
        })
        .returning();

      if (!inserted) {
        throw new BadRequestException("could not record the leave request");
      }
      return inserted;
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "leave.apply",
      resource: `leave_request:${created.id}`,
      detail: {
        type: type.code,
        days,
        calendarDays,
        fromDate: input.fromDate,
        toDate: input.toDate,
        status: created.status,
        approvalStage: created.approvalStage,
        channel,
        actionTokenJti: action?.jti ?? null,
      },
    });

    if (created.status === "pending" && employee.managerId) {
      const [mgr] = await this.db
        .select({ email: users.email, fullName: employees.fullName })
        .from(employees)
        .innerJoin(users, eq(users.id, employees.userId))
        .where(eq(employees.id, employee.managerId))
        .limit(1);
      if (mgr?.email) {
        void this.mail.sendMail({
          to: mgr.email,
          subject: `Leave request from ${employee.fullName} (${type.name})`,
          text: `${employee.fullName} requested ${days} day(s) of ${type.name} (${input.fromDate} to ${input.toDate}).\nReason: ${input.reason}\n\nOpen the RFApp HR portal to review.`,
        });
      }
    }

    return toRequestView(created, type, true);
  }

  async cancel(
    auth: AuthContext,
    input: LeaveCancelRequest,
    channel: "step_up" | "portal" = "step_up",
  ): Promise<LeaveRequestView> {
    const employee = await this.requireEmployee(auth);
    let actionTokenJti: string | null = null;
    if (channel === "step_up") {
      const action = this.requireAction(auth, ProtectedAction.LEAVE_CANCEL);
      await this.consumeProof(auth, action.jti);
      actionTokenJti = action.jti;
    }

    const result = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`leave:${employee.id}`}))`);

      const [row] = await tx
        .select({ request: leaveRequests, type: leaveTypes })
        .from(leaveRequests)
        .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
        .where(
          and(
            eq(leaveRequests.id, input.requestId),
            eq(leaveRequests.tenantId, auth.tenantId),
            eq(leaveRequests.employeeId, employee.id),
          ),
        )
        .limit(1)
        .for("update", { of: leaveRequests });

      if (!row) {
        throw new NotFoundException("leave request not found");
      }
      if (row.request.status !== "pending") {
        throw new BadRequestException(
          `only pending requests can be cancelled (this one is ${row.request.status})`,
        );
      }

      const year = Number.parseInt(row.request.fromDate.slice(0, 4), 10);
      const days = Number(row.request.days);

      await tx
        .update(leaveBalances)
        .set({
          pendingDays: sql`greatest(0, ${leaveBalances.pendingDays} - ${days.toFixed(1)}::numeric)`,
        })
        .where(
          and(
            eq(leaveBalances.tenantId, auth.tenantId),
            eq(leaveBalances.employeeId, employee.id),
            eq(leaveBalances.leaveTypeId, row.request.leaveTypeId),
            eq(leaveBalances.year, year),
          ),
        );

      const [updated] = await tx
        .update(leaveRequests)
        .set({
          status: "cancelled",
          approvalStage: "done",
          decidedAt: new Date(),
          decidedBy: employee.id,
          decisionNote: input.reason ?? null,
        })
        .where(eq(leaveRequests.id, row.request.id))
        .returning();

      return { request: updated ?? row.request, type: row.type };
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "leave.cancel",
      resource: `leave_request:${result.request.id}`,
      detail: { reason: input.reason ?? null, channel, actionTokenJti },
    });

    return toRequestView(result.request, result.type, true);
  }

  /**
   * Approve or reject a pending request.
   *
   * Two channels share one code path:
   *  - `step-up`  : the mobile app mints an AAL2 action token (fingerprint,
   *                 live selfie, location) that is verified and single-use.
   *  - `portal`   : the web portal decides at AAL1. A browser cannot mint a
   *                 biometric proof, so a written note is mandatory and the
   *                 channel is recorded in the audit log instead.
   */
  async decide(
    auth: AuthContext,
    input: LeaveDecisionRequest,
    channel: "step-up" | "portal" = "step-up",
  ): Promise<LeaveRequestView> {
    const approver = await this.requireEmployee(auth);

    let actionTokenJti: string | null = null;
    if (channel === "step-up") {
      const action = this.requireAction(auth, ProtectedAction.LEAVE_APPROVE);
      await this.consumeProof(auth, action.jti);
      actionTokenJti = action.jti;
    } else if (!input.note || input.note.trim().length < 5) {
      throw new BadRequestException(
        "a decision note (at least 5 characters) is required when deciding from the portal",
      );
    }

    const result = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ request: leaveRequests, type: leaveTypes })
        .from(leaveRequests)
        .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
        .where(
          and(eq(leaveRequests.id, input.requestId), eq(leaveRequests.tenantId, auth.tenantId)),
        )
        .limit(1)
        .for("update", { of: leaveRequests });

      if (!row) {
        throw new NotFoundException("leave request not found");
      }
      if (row.request.status !== "pending") {
        throw new BadRequestException(
          `this request has already been decided (${row.request.status})`,
        );
      }
      if (row.request.employeeId === approver.id) {
        throw new ForbiddenException("you cannot decide your own leave request");
      }

      const [target] = await tx
        .select({ managerId: employees.managerId })
        .from(employees)
        .where(eq(employees.id, row.request.employeeId))
        .limit(1);

      const stage = row.request.approvalStage as LeaveApprovalStage;
      const isHr = auth.roles.some((role) => ORG_WIDE_ROLES.has(role));

      if (stage === "manager") {
        if (target?.managerId !== approver.id) {
          throw new ForbiddenException(
            "this request is waiting for the reporting manager, not for you",
          );
        }
      } else if (stage === "hr") {
        if (!isHr) {
          throw new ForbiddenException("this request is waiting for HR");
        }
      } else {
        throw new BadRequestException("this request has already completed its approval chain");
      }

      const year = Number.parseInt(row.request.fromDate.slice(0, 4), 10);
      const days = Number(row.request.days);
      const now = new Date();

      // Manager approval only advances the chain; the balance stays pending
      // until HR gives the final approval.
      if (stage === "manager" && input.decision === "approve") {
        const [advanced] = await tx
          .update(leaveRequests)
          .set({
            approvalStage: "hr",
            managerDecidedAt: now,
            managerDecidedBy: approver.id,
            managerNote: input.note ?? null,
          })
          .where(eq(leaveRequests.id, row.request.id))
          .returning();
        return { request: advanced ?? row.request, type: row.type, stage: "hr" as const };
      }

      await tx
        .update(leaveBalances)
        .set(
          input.decision === "approve"
            ? {
                pendingDays: sql`greatest(0, ${leaveBalances.pendingDays} - ${days.toFixed(1)}::numeric)`,
                usedDays: sql`${leaveBalances.usedDays} + ${days.toFixed(1)}::numeric`,
              }
            : {
                pendingDays: sql`greatest(0, ${leaveBalances.pendingDays} - ${days.toFixed(1)}::numeric)`,
              },
        )
        .where(
          and(
            eq(leaveBalances.tenantId, auth.tenantId),
            eq(leaveBalances.employeeId, row.request.employeeId),
            eq(leaveBalances.leaveTypeId, row.request.leaveTypeId),
            eq(leaveBalances.year, year),
          ),
        );

      const [updated] = await tx
        .update(leaveRequests)
        .set({
          status: input.decision === "approve" ? "approved" : "rejected",
          approvalStage: "done",
          decidedAt: now,
          decidedBy: approver.id,
          decisionNote: input.note ?? null,
        })
        .where(eq(leaveRequests.id, row.request.id))
        .returning();

      return { request: updated ?? row.request, type: row.type, stage: "done" as const };
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action:
        result.stage === "hr" && input.decision === "approve"
          ? "leave.manager_approve"
          : `leave.${input.decision}`,
      resource: `leave_request:${result.request.id}`,
      detail: {
        note: input.note ?? null,
        actionTokenJti,
        channel,
        approvalStage: result.request.approvalStage,
      },
    });

    if (result.request.status === "approved" || result.request.status === "rejected") {
      const [empUser] = await this.db
        .select({ email: users.email, fullName: employees.fullName })
        .from(employees)
        .innerJoin(users, eq(users.id, employees.userId))
        .where(eq(employees.id, result.request.employeeId))
        .limit(1);
      if (empUser?.email) {
        void this.mail.sendMail({
          to: empUser.email,
          subject: `Leave request ${result.request.status} (${result.type.name})`,
          text: `Your ${result.type.name} request (${result.request.fromDate} to ${result.request.toDate}) was ${result.request.status}.\n${input.note ? `Note: ${input.note}` : ""}`,
        });
      }
    }

    return toRequestView(result.request, result.type, false);
  }

  // -------------------------------------------------------------- helpers

  private requireAction(auth: AuthContext, expected: ProtectedAction) {
    if (!auth.action) {
      throw new UnauthorizedException("step-up required");
    }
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
      .select({ id: employees.id, managerId: employees.managerId, fullName: employees.fullName })
      .from(employees)
      .where(and(eq(employees.userId, auth.userId), eq(employees.tenantId, auth.tenantId)))
      .limit(1);
    if (!employee) {
      throw new ForbiddenException("no employee record is linked to this account");
    }
    return employee;
  }

  private async requireType(tenantId: string, code: string): Promise<LeaveTypeRow> {
    const [type] = await this.db
      .select()
      .from(leaveTypes)
      .where(
        and(
          eq(leaveTypes.tenantId, tenantId),
          eq(leaveTypes.code, code),
          eq(leaveTypes.active, true),
        ),
      )
      .limit(1);
    if (!type) {
      throw new BadRequestException(`leave type "${code}" is not available`);
    }
    return type;
  }

  private async requireTypeById(tenantId: string, id: string): Promise<LeaveTypeRow> {
    const [type] = await this.db
      .select()
      .from(leaveTypes)
      .where(and(eq(leaveTypes.tenantId, tenantId), eq(leaveTypes.id, id)))
      .limit(1);
    if (!type) {
      throw new BadRequestException("leave type no longer exists");
    }
    return type;
  }

  private async findByIdempotencyKey(
    tenantId: string,
    clientRequestId: string,
  ): Promise<LeaveRequestRow | null> {
    const [row] = await this.db
      .select()
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.tenantId, tenantId),
          eq(leaveRequests.clientRequestId, clientRequestId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  private async workingDayContext(tenantId: string, fromDate: string, toDate: string) {
    const [settings] = await this.db
      .select({ weeklyOffDays: attendanceSettings.weeklyOffDays })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.tenantId, tenantId))
      .limit(1);

    const holidayRows = await this.db
      .select({ date: holidays.date })
      .from(holidays)
      .where(
        and(
          eq(holidays.tenantId, tenantId),
          gte(holidays.date, fromDate),
          lte(holidays.date, toDate),
        ),
      );

    return {
      weeklyOffDays: settings?.weeklyOffDays ?? [0, 6],
      holidays: new Set(holidayRows.map((row) => row.date)),
    };
  }

  private async ensureBalances(tenantId: string, employeeId: string, year: number) {
    const types = await this.db
      .select()
      .from(leaveTypes)
      .where(and(eq(leaveTypes.tenantId, tenantId), eq(leaveTypes.active, true)));

    for (const type of types) {
      await this.db
        .insert(leaveBalances)
        .values({
          tenantId,
          employeeId,
          leaveTypeId: type.id,
          year,
          entitledDays: type.annualQuotaDays,
          usedDays: "0",
          pendingDays: "0",
        })
        .onConflictDoNothing();
    }
  }

  private async ensureBalanceRow(
    tx: Tx,
    tenantId: string,
    employeeId: string,
    type: LeaveTypeRow,
    year: number,
  ) {
    await tx
      .insert(leaveBalances)
      .values({
        tenantId,
        employeeId,
        leaveTypeId: type.id,
        year,
        entitledDays: type.annualQuotaDays,
        usedDays: "0",
        pendingDays: "0",
      })
      .onConflictDoNothing();
  }
}

function toTypeView(row: LeaveTypeRow): LeaveTypeView {
  return {
    id: row.id,
    code: row.code as LeaveTypeView["code"],
    name: row.name,
    annualQuotaDays: Number(row.annualQuotaDays),
    requiresApproval: row.requiresApproval,
    accrualFrequency: row.accrualFrequency as LeaveTypeView["accrualFrequency"],
    accrualDays: Number(row.accrualDays),
    carryForwardCap: Number(row.carryForwardCap),
    encashable: row.encashable,
  };
}

function toBalanceView(
  balance: typeof leaveBalances.$inferSelect,
  type: LeaveTypeRow,
): LeaveBalanceView {
  const entitled = Number(balance.entitledDays);
  const used = Number(balance.usedDays);
  const pending = Number(balance.pendingDays);
  const hasQuota = Number(type.annualQuotaDays) > 0;

  return {
    leaveTypeId: type.id,
    code: type.code as LeaveBalanceView["code"],
    name: type.name,
    year: balance.year,
    entitledDays: entitled,
    usedDays: used,
    pendingDays: pending,
    availableDays: hasQuota ? Math.max(0, entitled - used - pending) : 0,
  };
}

function toRequestView(
  request: LeaveRequestRow,
  type: LeaveTypeRow,
  ownedByCaller: boolean,
  employeeCode?: string,
  employeeName?: string,
  canDecide = false,
): LeaveRequestView {
  return {
    id: request.id,
    typeCode: type.code as LeaveRequestView["typeCode"],
    typeName: type.name,
    employeeCode,
    employeeName,
    fromDate: request.fromDate,
    toDate: request.toDate,
    halfDay: request.halfDay,
    days: Number(request.days),
    reason: request.reason,
    status: request.status as LeaveStatus,
    channel: request.channel as LeaveRequestView["channel"],
    approvalStage: request.approvalStage as LeaveApprovalStage,
    appliedAt: request.appliedAt.toISOString(),
    managerDecidedAt: request.managerDecidedAt?.toISOString() ?? null,
    managerNote: request.managerNote,
    decidedAt: request.decidedAt?.toISOString() ?? null,
    decisionNote: request.decisionNote,
    canCancel: ownedByCaller && request.status === "pending",
    canDecide,
  };
}
