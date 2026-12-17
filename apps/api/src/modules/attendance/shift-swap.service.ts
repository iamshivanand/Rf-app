import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ProtectedAction,
  type ShiftSwapDecisionRequest,
  ShiftSwapSubmitRequest,
  ShiftSwapTargetDecisionRequest,
  ShiftSwapView,
} from "@rfapp/shared";
import { and, asc, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import { employees, shiftAssignments, shiftOverrides, shiftSwaps, users } from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
// Value imports: all are constructor-injected (see scripts/check-di-imports.mjs).
import { AuditService } from "../audit/audit.service.js";
import { ProofStore } from "../identity/proof.store.js";
import { MailService } from "../mail/mail.service.js";

type SwapRow = typeof shiftSwaps.$inferSelect;

const HR_ROLES = new Set(["hr_admin", "hr_exec", "super_admin"]);

/**
 * Shift swaps.
 *
 * Requester offers their shift on `requesterDate` to a colleague and, when
 * `targetDate` is set, takes the colleague's shift that day. Flow:
 * target accepts/declines -> HR gives the final approval. On approval the
 * engine writes per-day `shift_overrides`, which the command center, register
 * and payroll all read instead of the standing assignment.
 *
 * Submitting is AAL2 from the app; target consent and the HR decision work
 * from both the app (AAL2) and the portal (AAL1 + mandatory note).
 */
@Injectable()
export class ShiftSwapService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly proofs: ProofStore,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  async submit(
    auth: AuthContext,
    input: ShiftSwapSubmitRequest,
    channel: "step_up" | "portal" = "step_up",
  ): Promise<ShiftSwapView> {
    const requester = await this.requireEmployee(auth);
    if (channel === "portal" && input.reason.trim().length < 5) {
      throw new BadRequestException(
        "a short reason (at least 5 characters) is required when submitting from the portal",
      );
    }

    const action =
      channel === "step_up" ? this.requireAction(auth, "shift.swap" as ProtectedAction) : null;

    const duplicate = await this.findByIdempotencyKey(auth.tenantId, input.clientRequestId);
    if (duplicate) return this.toView(duplicate, auth, true);

    if (input.targetEmployeeId === requester.id) {
      throw new BadRequestException("you cannot swap shifts with yourself");
    }
    const today = new Date().toISOString().slice(0, 10);
    if (input.requesterDate < today) {
      throw new BadRequestException("the swap date is in the past");
    }

    if (action) {
      await this.consumeProof(auth, action.jti);
    }

    const [target] = await this.db
      .select({ id: employees.id, fullName: employees.fullName })
      .from(employees)
      .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.id, input.targetEmployeeId)))
      .limit(1);
    if (!target) throw new BadRequestException("the chosen employee does not exist");

    const [created] = await this.db
      .insert(shiftSwaps)
      .values({
        tenantId: auth.tenantId,
        requesterId: requester.id,
        targetId: input.targetEmployeeId,
        requesterDate: input.requesterDate,
        targetDate: input.targetDate ?? null,
        reason: input.reason.trim(),
        channel,
        clientRequestId: input.clientRequestId,
        payloadHash: action?.payloadHash ?? null,
        actionTokenJti: action?.jti ?? null,
      })
      .returning();
    if (!created) throw new BadRequestException("could not record the swap request");

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "shift_swap.submit",
      resource: `shift_swap:${created.id}`,
      detail: {
        target: input.targetEmployeeId,
        requesterDate: created.requesterDate,
        targetDate: created.targetDate,
        channel,
        actionTokenJti: action?.jti ?? null,
      },
    });

    const [targetUser] = await this.db
      .select({ email: users.email })
      .from(employees)
      .innerJoin(users, eq(users.id, employees.userId))
      .where(eq(employees.id, input.targetEmployeeId))
      .limit(1);
    if (targetUser?.email) {
      void this.mail.sendMail({
        to: targetUser.email,
        subject: `Shift swap offer from ${requester.fullName} (${created.requesterDate})`,
        text: `${requester.fullName} offered to swap shifts on ${created.requesterDate}.\nReason: ${created.reason}\n\nOpen RFApp to accept or decline.`,
      });
    }

    return this.toView(created, auth, true);
  }

  /** Active colleagues in the same tenant who can be picked as a shift swap target. */
  async colleagues(
    auth: AuthContext,
  ): Promise<Array<{ id: string; fullName: string; employeeCode: string }>> {
    const me = await this.requireEmployee(auth);
    return this.db
      .select({
        id: employees.id,
        fullName: employees.fullName,
        employeeCode: employees.employeeCode,
      })
      .from(employees)
      .where(
        and(
          eq(employees.tenantId, auth.tenantId),
          eq(employees.status, "active"),
          ne(employees.id, me.id),
        ),
      )
      .orderBy(asc(employees.fullName));
  }

  /** Swaps where the signed-in user is requester or target. */
  async mine(auth: AuthContext, limit = 50): Promise<ShiftSwapView[]> {
    const employee = await this.requireEmployee(auth);
    const rows = await this.db
      .select()
      .from(shiftSwaps)
      .where(
        and(
          eq(shiftSwaps.tenantId, auth.tenantId),
          or(eq(shiftSwaps.requesterId, employee.id), eq(shiftSwaps.targetId, employee.id))!,
        ),
      )
      .orderBy(desc(shiftSwaps.createdAt))
      .limit(Math.min(Math.max(limit, 1), 200));

    return Promise.all(rows.map((row) => this.toView(row, auth, false)));
  }

  /**
   * Queue: the target sees swaps waiting for their consent; HR also sees
   * accepted swaps waiting for the final decision; managers see accepted swaps
   * involving their direct reports. Oversight roles read everything.
   */
  async pending(auth: AuthContext): Promise<ShiftSwapView[]> {
    const isHr = auth.roles.some((role) => HR_ROLES.has(role));
    const isOversight = auth.roles.includes("auditor") || auth.roles.includes("regional_director");
    const isManager = auth.roles.includes("manager");

    const employee = isOversight ? await this.findEmployee(auth) : await this.requireEmployee(auth);

    const filters = [eq(shiftSwaps.tenantId, auth.tenantId), eq(shiftSwaps.status, "pending")];
    if (!isHr && !isOversight) {
      if (isManager && employee) {
        filters.push(
          or(
            and(eq(shiftSwaps.targetId, employee.id), eq(shiftSwaps.targetDecision, "pending")),
            eq(shiftSwaps.targetDecision, "accepted"),
          )!,
        );
      } else if (employee) {
        filters.push(eq(shiftSwaps.targetId, employee.id));
        filters.push(eq(shiftSwaps.targetDecision, "pending"));
      }
    } else if (isHr) {
      filters.push(
        or(eq(shiftSwaps.targetDecision, "accepted"), eq(shiftSwaps.targetDecision, "pending"))!,
      );
    }

    const rows = await this.db
      .select()
      .from(shiftSwaps)
      .where(and(...filters))
      .orderBy(shiftSwaps.requesterDate)
      .limit(200);

    let reportIds = new Set<string>();
    if (isManager && !isHr && employee) {
      const reports = await this.db
        .select({ id: employees.id })
        .from(employees)
        .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.managerId, employee.id)));
      reportIds = new Set(reports.map((r) => r.id));
    }

    const visible = rows.filter(
      (row) =>
        isOversight ||
        isHr ||
        (employee && row.targetId === employee.id && row.targetDecision === "pending") ||
        (isManager &&
          employee &&
          row.targetDecision === "accepted" &&
          row.requesterId !== employee.id &&
          row.targetId !== employee.id &&
          (reportIds.has(row.requesterId) || reportIds.has(row.targetId))),
    );
    return Promise.all(visible.map((row) => this.toView(row, auth, false, reportIds)));
  }

  async decideTarget(
    auth: AuthContext,
    input: ShiftSwapTargetDecisionRequest,
    channel: "step-up" | "portal" = "step-up",
  ): Promise<ShiftSwapView> {
    const employee = await this.requireEmployee(auth);
    if (channel === "step-up") {
      const action = this.requireAction(auth, ProtectedAction.SHIFT_SWAP_SUBMIT);
      await this.consumeProof(auth, action.jti);
    } else if (!input.note || input.note.trim().length < 5) {
      throw new BadRequestException(
        "a note (at least 5 characters) is required when deciding from the portal",
      );
    }

    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(shiftSwaps)
        .where(and(eq(shiftSwaps.id, input.requestId), eq(shiftSwaps.tenantId, auth.tenantId)))
        .limit(1)
        .for("update", { of: shiftSwaps });
      if (!row) throw new NotFoundException("swap request not found");
      if (row.targetId !== employee.id) {
        throw new ForbiddenException("this swap was not offered to you");
      }
      if (row.status !== "pending") {
        throw new BadRequestException(`this swap is already ${row.status}`);
      }
      if (row.targetDecision !== "pending") {
        throw new BadRequestException(`you already ${row.targetDecision} this swap`);
      }

      const [saved] = await tx
        .update(shiftSwaps)
        .set({
          targetDecision: input.decision === "accept" ? "accepted" : "declined",
          targetDecidedAt: new Date(),
          status: input.decision === "accept" ? "pending" : "rejected",
          decisionNote: input.note?.trim() || row.decisionNote,
        })
        .where(eq(shiftSwaps.id, row.id))
        .returning();
      if (!saved) throw new BadRequestException("could not record your decision");
      return saved;
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: `shift_swap.target_${input.decision}`,
      resource: `shift_swap:${updated.id}`,
      detail: { decision: input.decision, channel },
    });

    const [reqUser] = await this.db
      .select({ email: users.email })
      .from(employees)
      .innerJoin(users, eq(users.id, employees.userId))
      .where(eq(employees.id, updated.requesterId))
      .limit(1);
    if (reqUser?.email) {
      void this.mail.sendMail({
        to: reqUser.email,
        subject: `Shift swap ${updated.targetDecision} by ${employee.fullName}`,
        text: `${employee.fullName} ${updated.targetDecision} your shift swap for ${updated.requesterDate}.`,
      });
    }

    return this.toView(updated, auth, updated.requesterId === employee.id);
  }

  async decide(
    auth: AuthContext,
    input: ShiftSwapDecisionRequest,
    channel: "step-up" | "portal" = "step-up",
  ): Promise<ShiftSwapView> {
    const approver = await this.requireEmployee(auth);
    if (channel === "step-up") {
      const action = this.requireAction(auth, ProtectedAction.SHIFT_SWAP_SUBMIT);
      await this.consumeProof(auth, action.jti);
    } else if (!input.note || input.note.trim().length < 5) {
      throw new BadRequestException(
        "a note (at least 5 characters) is required when deciding from the portal",
      );
    }

    const result = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(shiftSwaps)
        .where(and(eq(shiftSwaps.id, input.requestId), eq(shiftSwaps.tenantId, auth.tenantId)))
        .limit(1)
        .for("update", { of: shiftSwaps });
      if (!row) throw new NotFoundException("swap request not found");
      if (row.status !== "pending") {
        throw new BadRequestException(`this swap is already ${row.status}`);
      }
      if (row.targetDecision !== "accepted") {
        throw new BadRequestException("the target has not accepted this swap yet");
      }
      if (row.requesterId === approver.id || row.targetId === approver.id) {
        throw new ForbiddenException("HR must decide the swap, not the two parties in it");
      }
      const isHr = auth.roles.some((role) => HR_ROLES.has(role));
      if (!isHr) {
        const parties = await tx
          .select({ id: employees.id, managerId: employees.managerId })
          .from(employees)
          .where(
            and(
              eq(employees.tenantId, auth.tenantId),
              or(eq(employees.id, row.requesterId), eq(employees.id, row.targetId))!,
            ),
          );
        if (!parties.some((p) => p.managerId === approver.id)) {
          throw new ForbiddenException("neither party reports to you");
        }
      }

      if (input.decision === "approve") {
        const requesterShift = await this.shiftForEmployeeOn(
          tx,
          auth.tenantId,
          row.requesterId,
          row.requesterDate,
        );
        if (!requesterShift) {
          throw new BadRequestException(
            "the requester has no shift on the offered date, so there is nothing to swap",
          );
        }
        if (row.targetDate) {
          const targetShift = await this.shiftForEmployeeOn(
            tx,
            auth.tenantId,
            row.targetId,
            row.targetDate,
          );
          if (!targetShift) {
            throw new BadRequestException(
              "the target has no shift on the requested date, so the exchange is impossible",
            );
          }
        }

        const targetShiftOnRequesterDate = await this.shiftForEmployeeOn(
          tx,
          auth.tenantId,
          row.targetId,
          row.requesterDate,
        );
        // Requester's date: requester works the target's shift that day (or
        // rests if the target is off), the target covers the requester's shift.
        await this.writeOverride(
          tx,
          auth.tenantId,
          row.targetId,
          row.requesterDate,
          requesterShift,
          `Swap approved (${row.id.slice(0, 8)})`,
          auth.userId,
        );
        await this.writeOverride(
          tx,
          auth.tenantId,
          row.requesterId,
          row.requesterDate,
          row.targetDate ? targetShiftOnRequesterDate : null,
          `Swap approved (${row.id.slice(0, 8)})`,
          auth.userId,
        );
        if (row.targetDate) {
          const targetShift = await this.shiftForEmployeeOn(
            tx,
            auth.tenantId,
            row.targetId,
            row.targetDate,
          );
          await this.writeOverride(
            tx,
            auth.tenantId,
            row.requesterId,
            row.targetDate,
            targetShift,
            `Swap approved (${row.id.slice(0, 8)})`,
            auth.userId,
          );
          const requesterShiftOnTargetDate = await this.shiftForEmployeeOn(
            tx,
            auth.tenantId,
            row.requesterId,
            row.targetDate,
          );
          await this.writeOverride(
            tx,
            auth.tenantId,
            row.targetId,
            row.targetDate,
            requesterShiftOnTargetDate,
            `Swap approved (${row.id.slice(0, 8)})`,
            auth.userId,
          );
        }
      }

      const [updated] = await tx
        .update(shiftSwaps)
        .set({
          status: input.decision === "approve" ? "approved" : "rejected",
          decidedAt: new Date(),
          decidedBy: approver.id,
          decisionNote: input.note?.trim() || row.decisionNote,
          appliedAt: input.decision === "approve" ? new Date() : null,
        })
        .where(eq(shiftSwaps.id, row.id))
        .returning();
      if (!updated) throw new BadRequestException("could not record the decision");
      return updated;
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: `shift_swap.${input.decision}`,
      resource: `shift_swap:${result.id}`,
      detail: {
        decision: input.decision,
        channel,
        requesterDate: result.requesterDate,
        targetDate: result.targetDate,
      },
    });

    const partyRows = await this.db
      .select({ email: users.email })
      .from(employees)
      .innerJoin(users, eq(users.id, employees.userId))
      .where(or(eq(employees.id, result.requesterId), eq(employees.id, result.targetId))!);
    for (const party of partyRows) {
      if (party.email) {
        void this.mail.sendMail({
          to: party.email,
          subject: `Shift swap ${result.status} (${result.requesterDate})`,
          text: `Your shift swap for ${result.requesterDate} was ${result.status}.\n${input.note ? `Note: ${input.note}` : ""}`,
        });
      }
    }

    return this.toView(result, auth, false);
  }

  // -------------------------------------------------------------- helpers

  private async shiftForEmployeeOn(
    tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
    tenantId: string,
    employeeId: string,
    date: string,
  ): Promise<string | null> {
    const [override] = await tx
      .select({ shiftId: shiftOverrides.shiftId })
      .from(shiftOverrides)
      .where(
        and(
          eq(shiftOverrides.tenantId, tenantId),
          eq(shiftOverrides.employeeId, employeeId),
          eq(shiftOverrides.workDate, date),
        ),
      )
      .limit(1);
    if (override) return override.shiftId;

    const rows = await tx
      .select({ shiftId: shiftAssignments.shiftId })
      .from(shiftAssignments)
      .where(
        and(
          eq(shiftAssignments.tenantId, tenantId),
          eq(shiftAssignments.employeeId, employeeId),
          sql`${shiftAssignments.effectiveFrom} <= ${date}::date`,
          sql`(${shiftAssignments.effectiveTo} IS NULL OR ${shiftAssignments.effectiveTo} >= ${date}::date)`,
        ),
      )
      .orderBy(desc(shiftAssignments.effectiveFrom))
      .limit(1);
    return rows[0]?.shiftId ?? null;
  }

  private async writeOverride(
    tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
    tenantId: string,
    employeeId: string,
    workDate: string,
    shiftId: string | null,
    reason: string,
    userId: string,
  ): Promise<void> {
    await tx
      .insert(shiftOverrides)
      .values({ tenantId, employeeId, workDate, shiftId, reason, createdBy: userId })
      .onConflictDoUpdate({
        target: [shiftOverrides.tenantId, shiftOverrides.employeeId, shiftOverrides.workDate],
        set: { shiftId, reason },
      });
  }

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

  private async findEmployee(
    auth: AuthContext,
  ): Promise<{ id: string; userId: string; fullName: string } | null> {
    const [employee] = await this.db
      .select({
        id: employees.id,
        userId: employees.userId,
        fullName: employees.fullName,
        email: users.email,
      })
      .from(employees)
      .innerJoin(users, eq(users.id, employees.userId))
      .where(and(eq(employees.userId, auth.userId), eq(employees.tenantId, auth.tenantId)))
      .limit(1);
    return employee ?? null;
  }

  private async requireEmployee(
    auth: AuthContext,
  ): Promise<{ id: string; userId: string; fullName: string }> {
    const employee = await this.findEmployee(auth);
    if (!employee) {
      throw new ForbiddenException("no employee record is linked to this account");
    }
    return employee;
  }

  private async findByIdempotencyKey(tenantId: string, clientRequestId: string) {
    const [row] = await this.db
      .select()
      .from(shiftSwaps)
      .where(
        and(eq(shiftSwaps.tenantId, tenantId), eq(shiftSwaps.clientRequestId, clientRequestId)),
      )
      .limit(1);
    return row ?? null;
  }

  private async toView(
    row: SwapRow,
    auth: AuthContext,
    ownedByCaller: boolean,
    reportIds?: Set<string>,
  ): Promise<ShiftSwapView> {
    const names = await this.namesFor(auth.tenantId, [row.requesterId, row.targetId]);
    const me = await this.findEmployee(auth);
    const meId = me?.id ?? null;
    const isHr = auth.roles.some((role) => HR_ROLES.has(role));
    const isManager = auth.roles.includes("manager");

    let isPartyManager = false;
    if (isManager && !isHr && meId) {
      if (reportIds) {
        isPartyManager = reportIds.has(row.requesterId) || reportIds.has(row.targetId);
      } else {
        const parties = await this.db
          .select({ managerId: employees.managerId })
          .from(employees)
          .where(
            and(
              eq(employees.tenantId, auth.tenantId),
              or(eq(employees.id, row.requesterId), eq(employees.id, row.targetId))!,
            ),
          );
        isPartyManager = parties.some((p) => p.managerId === meId);
      }
    }

    return {
      id: row.id,
      requesterId: row.requesterId,
      requesterName: names.get(row.requesterId),
      targetId: row.targetId,
      targetName: names.get(row.targetId),
      requesterDate: row.requesterDate,
      targetDate: row.targetDate,
      reason: row.reason,
      targetDecision: row.targetDecision as ShiftSwapView["targetDecision"],
      status: row.status as ShiftSwapView["status"],
      channel: row.channel as ShiftSwapView["channel"],
      createdAt: row.createdAt.toISOString(),
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decisionNote: row.decisionNote,
      canAcceptDecline:
        Boolean(meId) &&
        row.status === "pending" &&
        row.targetDecision === "pending" &&
        row.targetId === meId,
      canDecide:
        row.status === "pending" &&
        row.targetDecision === "accepted" &&
        row.requesterId !== meId &&
        row.targetId !== meId &&
        (isHr || isPartyManager),
      canCancel: ownedByCaller && row.status === "pending" && row.targetDecision === "pending",
    };
  }

  private async namesFor(tenantId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.db
      .select({ id: employees.id, fullName: employees.fullName, code: employees.employeeCode })
      .from(employees)
      .where(and(eq(employees.tenantId, tenantId), inArray(employees.id, unique)));
    return new Map(rows.map((row) => [row.id, `${row.fullName} (${row.code})`]));
  }
}
