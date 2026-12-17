import { Body, Controller, Get, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permission } from "@rfapp/policy";
import {
  type LeaveApplyRequest as LeaveApplyInput,
  LeaveApplyRequest,
  type LeaveCancelRequest as LeaveCancelInput,
  LeaveCancelRequest,
  type LeaveDecisionRequest as LeaveDecisionInput,
  LeaveDecisionRequest,
  type LeaveEncashRequest as LeaveEncashInput,
  LeaveEncashRequest,
  ProtectedAction,
} from "@rfapp/shared";
import { ZodPipe } from "../../common/zod.pipe.js";
import type { AuthContext } from "../../security/auth-context.js";
import { CurrentAuth, RequireAction, RequirePermission } from "../../security/decorators.js";
// Value import: LeaveService is constructor-injected (see scripts/check-di-imports.mjs).
import { AccrualService } from "./accrual.service.js";
import { LeaveService } from "./leave.service.js";

@ApiTags("leave")
@ApiBearerAuth()
@Controller("leave")
export class LeaveController {
  constructor(
    private readonly leave: LeaveService,
    private readonly accrual: AccrualService,
  ) {}

  @Get("types")
  @RequirePermission(Permission.LEAVE_READ_SELF)
  @ApiOperation({ summary: "Leave types configured for this tenant." })
  types(@CurrentAuth() auth: AuthContext) {
    return this.leave.types(auth);
  }

  @Get("balances")
  @RequirePermission(Permission.LEAVE_READ_SELF)
  @ApiOperation({ summary: "Leave balances for the current employee (defaults to this year)." })
  balances(@CurrentAuth() auth: AuthContext, @Query("year") year?: string) {
    const parsed = year ? Number.parseInt(year, 10) : undefined;
    return this.leave.balances(auth, Number.isFinite(parsed) ? parsed : undefined);
  }

  @Get("me")
  @RequirePermission(Permission.LEAVE_READ_SELF)
  @ApiOperation({ summary: "The current employee's leave requests, newest first." })
  mine(@CurrentAuth() auth: AuthContext, @Query("limit") limit?: string) {
    const parsed = limit ? Number.parseInt(limit, 10) : 50;
    return this.leave.mine(auth, Number.isFinite(parsed) ? parsed : 50);
  }

  @Get("pending")
  @RequirePermission(Permission.LEAVE_READ_TEAM)
  @ApiOperation({
    summary: "Requests awaiting a decision: direct reports for managers, whole tenant for HR.",
  })
  pending(@CurrentAuth() auth: AuthContext) {
    return this.leave.pending(auth);
  }

  @Post("requests")
  @RequireAction(ProtectedAction.LEAVE_APPLY)
  @RequirePermission(Permission.LEAVE_APPLY)
  @ApiOperation({
    summary: "Apply for leave. Requires an AAL2 action token bound to this exact body.",
  })
  apply(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(LeaveApplyRequest)) body: LeaveApplyInput,
  ) {
    return this.leave.apply(auth, body);
  }

  @Post("requests/portal")
  @RequirePermission(Permission.LEAVE_APPLY_PORTAL)
  @ApiOperation({
    summary: "Apply for leave from the HR portal (AAL1).",
    description:
      "The browser cannot mint the AAL2 proof, so the request is recorded with channel=portal: " +
      "no face, liveness or location evidence, a written reason of at least 5 characters, and the " +
      "actor in the audit log. It still needs a manager or HR decision. The mobile app keeps the " +
      "three-factor (AAL2) path.",
  })
  applyPortal(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(LeaveApplyRequest)) body: LeaveApplyInput,
  ) {
    return this.leave.apply(auth, body, "portal");
  }

  @Post("requests/cancel")
  @RequireAction(ProtectedAction.LEAVE_CANCEL)
  @RequirePermission(Permission.LEAVE_CANCEL)
  @ApiOperation({
    summary: "Cancel a pending request. The target id is in the body, so the token binds to it.",
  })
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(LeaveCancelRequest)) body: LeaveCancelInput,
  ) {
    return this.leave.cancel(auth, body, "step_up");
  }

  @Post("requests/cancel/portal")
  @RequirePermission(Permission.LEAVE_CANCEL_PORTAL)
  @ApiOperation({ summary: "Cancel a pending leave request from the HR portal (AAL1)." })
  cancelPortal(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(LeaveCancelRequest)) body: LeaveCancelInput,
  ) {
    return this.leave.cancel(auth, body, "portal");
  }

  @Post("requests/decision")
  @RequireAction(ProtectedAction.LEAVE_APPROVE)
  @RequirePermission(Permission.LEAVE_APPROVE)
  @ApiOperation({ summary: "Approve or reject a pending request (manager / HR, mobile AAL2)." })
  decide(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(LeaveDecisionRequest)) body: LeaveDecisionInput,
  ) {
    return this.leave.decide(auth, body, "step-up");
  }

  @Post("requests/decision/portal")
  @RequirePermission(Permission.LEAVE_APPROVE)
  @ApiOperation({
    summary: "Approve or reject a pending request from the HR portal (AAL1).",
    description:
      "A browser cannot mint the AAL2 proof, so a written note (>= 5 characters) is required " +
      "and the decision is recorded in the audit log with channel=portal.",
  })
  decidePortal(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(LeaveDecisionRequest)) body: LeaveDecisionInput,
  ) {
    return this.leave.decide(auth, body, "portal");
  }

  @Post("encash")
  @RequirePermission(Permission.LEAVE_ENCASH)
  @ApiOperation({
    summary: "Encash available leave days for a payout (self-service, AAL1, audited).",
    description:
      "Only encashable types can be converted. The days are consumed from the available balance, " +
      "recorded in leave_encashments for payroll, and the move is audited.",
  })
  encash(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(LeaveEncashRequest)) body: LeaveEncashInput,
  ) {
    return this.accrual.encash(auth, body);
  }

  @Get("encashments")
  @RequirePermission(Permission.LEAVE_READ_SELF)
  @ApiOperation({
    summary: "Encashment records for the current year (own records; HR sees the tenant).",
  })
  encashments(@CurrentAuth() auth: AuthContext, @Query("year") year?: string) {
    const parsed = year ? Number.parseInt(year, 10) : undefined;
    return this.accrual.listEncashments(auth, Number.isFinite(parsed) ? parsed : undefined);
  }

  @Post("accrual/run")
  @RequirePermission(Permission.POLICY_READ)
  @ApiOperation({
    summary: "Run the leave accrual/carry-forward now (super admin only, audited).",
    description:
      "Monthly accrual credits every monthly-accrual type; carry-forward runs only in January. " +
      "The scheduler runs the same idempotent logic automatically on the 1st. The service enforces " +
      "the super-admin role, so the permission here only opens the AAL1 gate.",
  })
  runAccrual(@CurrentAuth() auth: AuthContext) {
    return this.accrual.runNow(auth);
  }
}
