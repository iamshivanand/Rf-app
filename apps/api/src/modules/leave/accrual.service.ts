import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { LeaveEncashmentView, LeaveEncashRequest } from "@rfapp/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import {
  employees,
  leaveAccrualRuns,
  leaveBalances,
  leaveEncashments,
  leaveTypes,
  tenants,
  users,
} from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
// Value import: AuditService is constructor-injected (see scripts/check-di-imports.mjs).
import { AuditService } from "../audit/audit.service.js";

const HR_ROLES = new Set(["hr_admin", "hr_exec", "super_admin"]);

/**
 * Leave accrual, carry-forward, encashment.
 *
 * - Monthly accrual: on the 1st, every type with accrual_frequency = 'monthly'
 *   adds `accrualDays` to each active employee's entitled balance.
 * - Carry-forward: on Jan 1, each type with a carry_forward_cap rolls the
 *   unused available balance (capped) into the new year.
 * - Encashment: HR converts available days into a payout record; the balance
 *   is consumed permanently and the entry is audited.
 *
 * Every run is logged in `leave_accrual_runs` with a unique key, so a
 * scheduler hiccup can never double-credit a period.
 */
@Injectable()
export class AccrualService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async runMonthly(tenantId: string, period: string): Promise<number> {
    const inserted = await this.db
      .insert(leaveAccrualRuns)
      .values({ tenantId, kind: "monthly", period })
      .onConflictDoNothing()
      .returning({ id: leaveAccrualRuns.id });
    if (inserted.length === 0) return 0; // already run for this period

    const accruals = await this.db
      .select({
        typeId: leaveTypes.id,
        accrualDays: leaveTypes.accrualDays,
      })
      .from(leaveTypes)
      .where(
        and(
          eq(leaveTypes.tenantId, tenantId),
          eq(leaveTypes.active, true),
          eq(leaveTypes.accrualFrequency, "monthly"),
        ),
      );
    if (accruals.length === 0) return 0;

    const staff = await this.db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, tenantId), eq(employees.status, "active")));

    const year = Number(period.slice(0, 4));
    let touched = 0;
    for (const person of staff) {
      for (const accrual of accruals) {
        if (Number(accrual.accrualDays) <= 0) continue;
        await this.db
          .insert(leaveBalances)
          .values({
            tenantId,
            employeeId: person.id,
            leaveTypeId: accrual.typeId,
            year,
            entitledDays: accrual.accrualDays,
            usedDays: "0",
            pendingDays: "0",
          })
          .onConflictDoUpdate({
            target: [
              leaveBalances.tenantId,
              leaveBalances.employeeId,
              leaveBalances.leaveTypeId,
              leaveBalances.year,
            ],
            set: {
              entitledDays: sql`${leaveBalances.entitledDays} + ${accrual.accrualDays}`,
            },
          });
        touched += 1;
      }
    }

    await this.db
      .update(leaveAccrualRuns)
      .set({ employeesTouched: touched })
      .where(
        and(
          eq(leaveAccrualRuns.tenantId, tenantId),
          eq(leaveAccrualRuns.kind, "monthly"),
          eq(leaveAccrualRuns.period, period),
        ),
      );

    await this.audit.record({
      tenantId,
      actorId: null,
      action: "leave.accrual.monthly",
      resource: `leave_accrual:${period}`,
      detail: { employees: staff.length, credits: touched },
    });

    return touched;
  }

  async runCarryForward(tenantId: string, newYear: number): Promise<number> {
    const inserted = await this.db
      .insert(leaveAccrualRuns)
      .values({ tenantId, kind: "carry_forward", period: String(newYear) })
      .onConflictDoNothing()
      .returning({ id: leaveAccrualRuns.id });
    if (inserted.length === 0) return 0;

    const prevYear = newYear - 1;
    const types = await this.db
      .select()
      .from(leaveTypes)
      .where(
        and(
          eq(leaveTypes.tenantId, tenantId),
          eq(leaveTypes.active, true),
          sql`${leaveTypes.carryForwardCap} > 0`,
        ),
      );
    if (types.length === 0) return 0;

    const staff = await this.db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, tenantId), eq(employees.status, "active")));

    let touched = 0;
    for (const person of staff) {
      for (const type of types) {
        const [previous] = await this.db
          .select()
          .from(leaveBalances)
          .where(
            and(
              eq(leaveBalances.tenantId, tenantId),
              eq(leaveBalances.employeeId, person.id),
              eq(leaveBalances.leaveTypeId, type.id),
              eq(leaveBalances.year, prevYear),
            ),
          )
          .limit(1);

        const available = previous
          ? Math.max(
              0,
              Number(previous.entitledDays) -
                Number(previous.usedDays) -
                Number(previous.pendingDays),
            )
          : 0;
        const carried = Math.min(available, Number(type.carryForwardCap));

        await this.db
          .insert(leaveBalances)
          .values({
            tenantId,
            employeeId: person.id,
            leaveTypeId: type.id,
            year: newYear,
            entitledDays: (Number(type.annualQuotaDays) + carried).toFixed(1),
            usedDays: "0",
            pendingDays: "0",
            carriedInDays: carried.toFixed(1),
          })
          .onConflictDoNothing();
        touched += 1;
      }
    }

    await this.db
      .update(leaveAccrualRuns)
      .set({ employeesTouched: touched })
      .where(
        and(
          eq(leaveAccrualRuns.tenantId, tenantId),
          eq(leaveAccrualRuns.kind, "carry_forward"),
          eq(leaveAccrualRuns.period, String(newYear)),
        ),
      );

    await this.audit.record({
      tenantId,
      actorId: null,
      action: "leave.accrual.carry_forward",
      resource: `leave_accrual:${newYear}`,
      detail: { employees: staff.length, credits: touched },
    });

    return touched;
  }

  /** Run everything that is due for every tenant. Called by the scheduler. */
  async runDueForAllTenants(): Promise<number> {
    const now = new Date();
    const rows = await this.db.select({ id: tenants.id }).from(tenants);
    let touched = 0;
    for (const row of rows) {
      touched += await this.runMonthly(row.id, now.toISOString().slice(0, 7));
      if (now.getUTCMonth() === 0) {
        touched += await this.runCarryForward(row.id, now.getUTCFullYear());
      }
    }
    return touched;
  }

  /** Manual trigger from the portal (super admin, audited). */
  async runNow(
    auth: AuthContext,
  ): Promise<{ monthly: string; carryForward: string; credits: number }> {
    if (!auth.roles.includes("super_admin")) {
      throw new ForbiddenException("only a super admin can run accrual manually");
    }
    const now = new Date();
    const period = now.toISOString().slice(0, 7);
    const credits = await this.runMonthly(auth.tenantId, period);
    let carryForward = "skipped (not January)";
    if (now.getUTCMonth() === 0) {
      await this.runCarryForward(auth.tenantId, now.getUTCFullYear());
      carryForward = `ran for ${now.getUTCFullYear()}`;
    }
    return { monthly: period, carryForward, credits };
  }

  /**
   * Encash available days: HR exchanges part of an employee's balance for
   * payout. Consumed days are recorded in `leave_encashments` (payroll reads
   * these) and the balance move is audited.
   */
  async encash(auth: AuthContext, input: LeaveEncashRequest): Promise<LeaveEncashmentView> {
    const employeeId = await this.requireEmployee(auth);

    const result = await this.db.transaction(async (tx) => {
      const [type] = await tx
        .select()
        .from(leaveTypes)
        .where(and(eq(leaveTypes.tenantId, auth.tenantId), eq(leaveTypes.code, input.type)))
        .limit(1);
      if (!type) throw new BadRequestException(`leave type "${input.type}" is not available`);
      if (!type.encashable) {
        throw new BadRequestException(`${type.name} is not encashable`);
      }

      const year = new Date().getUTCFullYear();
      const [balance] = await tx
        .select()
        .from(leaveBalances)
        .where(
          and(
            eq(leaveBalances.tenantId, auth.tenantId),
            eq(leaveBalances.employeeId, employeeId),
            eq(leaveBalances.leaveTypeId, type.id),
            eq(leaveBalances.year, year),
          ),
        )
        .limit(1)
        .for("update");
      if (!balance) throw new NotFoundException("no leave balance for this year");

      const available =
        Number(balance.entitledDays) - Number(balance.usedDays) - Number(balance.pendingDays);
      if (input.days > available) {
        throw new BadRequestException(
          `only ${available} day(s) of ${type.name.toLowerCase()} are available to encash`,
        );
      }

      await tx
        .update(leaveBalances)
        .set({ usedDays: sql`${leaveBalances.usedDays} + ${input.days.toFixed(1)}::numeric` })
        .where(eq(leaveBalances.id, balance.id));

      const [created] = await tx
        .insert(leaveEncashments)
        .values({
          tenantId: auth.tenantId,
          employeeId: employeeId,
          leaveTypeId: type.id,
          year,
          days: input.days.toFixed(1),
          note: input.note?.trim() || null,
          createdBy: auth.userId,
        })
        .returning();
      if (!created) throw new BadRequestException("could not record the encashment");
      return { encashment: created, typeName: type.name };
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "leave.encash",
      resource: `leave_encashment:${result.encashment.id}`,
      detail: {
        employeeId,
        type: input.type,
        days: input.days,
        year: result.encashment.year,
        note: input.note ?? null,
      },
    });

    return {
      id: result.encashment.id,
      employeeId: result.encashment.employeeId,
      typeCode: input.type,
      typeName: result.typeName,
      year: result.encashment.year,
      days: Number(result.encashment.days),
      note: result.encashment.note,
      createdAt: result.encashment.createdAt.toISOString(),
    };
  }

  async listEncashments(auth: AuthContext, year?: number): Promise<LeaveEncashmentView[]> {
    const isHr =
      auth.roles.some((role) => HR_ROLES.has(role)) || auth.roles.includes("super_admin");
    const employeeId = isHr ? null : await this.requireEmployee(auth);
    const targetYear = year ?? new Date().getUTCFullYear();

    const filters = [
      eq(leaveEncashments.tenantId, auth.tenantId),
      eq(leaveEncashments.year, targetYear),
    ];
    if (employeeId) filters.push(eq(leaveEncashments.employeeId, employeeId));

    const rows = await this.db
      .select({
        encashment: leaveEncashments,
        typeName: leaveTypes.name,
        typeCode: leaveTypes.code,
        employeeName: employees.fullName,
        actorEmail: users.email,
      })
      .from(leaveEncashments)
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveEncashments.leaveTypeId))
      .innerJoin(employees, eq(employees.id, leaveEncashments.employeeId))
      .leftJoin(users, eq(users.id, leaveEncashments.createdBy))
      .where(and(...filters))
      .orderBy(desc(leaveEncashments.createdAt))
      .limit(200);

    return rows.map(({ encashment, typeName, typeCode, employeeName }) => ({
      id: encashment.id,
      employeeId: encashment.employeeId,
      employeeName,
      typeCode: typeCode as LeaveEncashmentView["typeCode"],
      typeName,
      year: encashment.year,
      days: Number(encashment.days),
      note: encashment.note,
      createdAt: encashment.createdAt.toISOString(),
    }));
  }

  private async requireEmployee(auth: AuthContext): Promise<string> {
    const [employee] = await this.db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.userId, auth.userId), eq(employees.tenantId, auth.tenantId)))
      .limit(1);
    if (!employee) {
      throw new ForbiddenException("no employee record is linked to this account");
    }
    return employee.id;
  }
}
