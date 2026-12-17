import { Body, Controller, Get, Param, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permission } from "@rfapp/policy";
import {
  type ManualAttendanceRequest as ManualAttendanceInput,
  ManualAttendanceRequest,
  ProtectedAction,
  type PunchRequest as PunchInput,
  PunchRequest,
  type RegularisationDecisionRequest as RegularisationDecisionInput,
  RegularisationDecisionRequest,
  type RegularisationSubmitRequest as RegularisationSubmitInput,
  RegularisationSubmitRequest,
  type ShiftSwapDecisionRequest as ShiftSwapDecisionInput,
  ShiftSwapDecisionRequest,
  type ShiftSwapSubmitRequest as ShiftSwapSubmitInput,
  ShiftSwapSubmitRequest,
  type ShiftSwapTargetDecisionRequest as ShiftSwapTargetDecisionInput,
  ShiftSwapTargetDecisionRequest,
  type UpdateAttendanceSettingsRequest as UpdateAttendanceSettingsInput,
  UpdateAttendanceSettingsRequest,
  Uuid,
} from "@rfapp/shared";
import { ZodPipe } from "../../common/zod.pipe.js";
import type { AuthContext } from "../../security/auth-context.js";
import { CurrentAuth, RequireAction, RequirePermission } from "../../security/decorators.js";
// Value import: AttendanceService is constructor-injected (see scripts/check-di-imports.mjs).
import { AttendanceService } from "./attendance.service.js";
import { AttendanceSettingsService } from "./attendance-settings.service.js";
import { AutoPunchOutService } from "./auto-punch-out.service.js";
import { CommandCenterService } from "./command-center.service.js";
import { RegularisationService } from "./regularisation.service.js";
import { ShiftSwapService } from "./shift-swap.service.js";

@ApiTags("attendance")
@ApiBearerAuth()
@Controller("attendance")
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly settings: AttendanceSettingsService,
    private readonly autoPunchOut: AutoPunchOutService,
    private readonly commandCenter: CommandCenterService,
    private readonly regularisation: RegularisationService,
    private readonly swaps: ShiftSwapService,
  ) {}

  @Post("punch")
  @RequireAction(ProtectedAction.ATTENDANCE_PUNCH)
  @RequirePermission(Permission.ATTENDANCE_PUNCH)
  @ApiOperation({
    summary: "Punch in/out. Requires an AAL2 action token bound to this exact body.",
  })
  punch(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(PunchRequest)) body: PunchInput) {
    return this.attendance.punch(auth, body);
  }

  @Get("me")
  @RequirePermission(Permission.ATTENDANCE_READ_SELF)
  @ApiOperation({ summary: "Recent attendance events for the current employee." })
  mine(@CurrentAuth() auth: AuthContext, @Query("limit") limit?: string) {
    const parsed = limit ? Number.parseInt(limit, 10) : 50;
    return this.attendance.history(auth, Number.isFinite(parsed) ? parsed : 50);
  }

  @Get("events/:id/selfie")
  @RequirePermission(Permission.APP_BROWSE)
  @ApiOperation({
    summary: "Presigned URL for a retained selfie.",
    description:
      "Returns a short-lived URL straight to object storage (R2/S3). Only the employee who owns " +
      "the event, or a caller with read scope over that employee, gets a URL. 404-when retention " +
      "is not configured for that event.",
  })
  selfie(@CurrentAuth() auth: AuthContext, @Param("id", new ZodPipe(Uuid)) id: string) {
    return this.attendance.selfieUrl(auth, id);
  }

  @Post("manual")
  @RequirePermission(Permission.ATTENDANCE_EDIT)
  @ApiOperation({
    summary: "HR marks attendance for an employee from the portal. Requires a written reason.",
    description:
      "A portal correction is appended to the same hash chain at AAL1 with source=hr_manual, " +
      "the reason and the acting HR user recorded on the event and in the audit log. " +
      "It is an administrative record, not a biometric assertion.",
  })
  manual(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(ManualAttendanceRequest)) body: ManualAttendanceInput,
  ) {
    return this.attendance.manual(auth, body);
  }

  @Get("team")
  @RequirePermission(Permission.ATTENDANCE_READ_TEAM)
  @ApiOperation({
    summary:
      "Attendance in your scope: direct reports for managers, own site for hr_exec, whole tenant for HR admin/auditor/super admin.",
  })
  team(
    @CurrentAuth() auth: AuthContext,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("limit") limit?: string,
  ) {
    const parsed = limit ? Number.parseInt(limit, 10) : 200;
    return this.attendance.team(auth, from, to, Number.isFinite(parsed) ? parsed : 200);
  }

  @Get("settings")
  @RequirePermission(Permission.POLICY_READ)
  @ApiOperation({
    summary: "Read the tenant's auto punch-out settings.",
  })
  getSettings(@CurrentAuth() auth: AuthContext) {
    return this.settings.get(auth);
  }

  @Put("settings")
  @RequirePermission(Permission.ATTENDANCE_SETTINGS_WRITE)
  @ApiOperation({
    summary: "Enable or change the daily auto punch-out time (HH:MM in an IANA zone).",
    description:
      "At the configured local time the server appends an OUT event to every open session from " +
      "the last 7 days, at AAL1 with source=auto_punch_out. The run is idempotent per tenant/day " +
      "and audited.",
  })
  updateSettings(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(UpdateAttendanceSettingsRequest)) body: UpdateAttendanceSettingsInput,
  ) {
    return this.settings.update(auth, body);
  }

  @Post("auto-punch-out/run")
  @RequirePermission(Permission.ATTENDANCE_SETTINGS_WRITE)
  @ApiOperation({
    summary: "Super admin: run auto punch-out for this tenant now.",
    description:
      "Runs the same idempotent job as the scheduler. A second call on the same local day appends " +
      "nothing. Used to verify the configuration without waiting for the closing time.",
  })
  runAutoPunchOut(@CurrentAuth() auth: AuthContext) {
    return this.autoPunchOut.runNow(auth);
  }

  @Get("command-center")
  @RequirePermission(Permission.ATTENDANCE_READ_COMMAND)
  @ApiOperation({
    summary: "Daily attendance roll-up for the command center.",
    description:
      "One row per active employee for the requested local date: present, late, half day, " +
      "on leave, absent, holiday, week off or in progress. HR admins, payroll, auditors and " +
      "super admins see the whole tenant; an HR executive sees only their assigned site.",
  })
  commandCenterView(@CurrentAuth() auth: AuthContext, @Query("date") date?: string) {
    return this.commandCenter.get(auth, date);
  }

  @Post("regularisations")
  @RequireAction(ProtectedAction.REGULARISATION_SUBMIT)
  @RequirePermission(Permission.REGULARISATION_SUBMIT)
  @ApiOperation({
    summary: "Submit a missed-punch correction. AAL2 action token bound to this exact body.",
    description:
      "Employees request a correction for a past date: an in time, an out time or both, plus a " +
      "written reason. A manager or HR must approve before anything is appended to the ledger.",
  })
  submitRegularisation(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(RegularisationSubmitRequest)) body: RegularisationSubmitInput,
  ) {
    return this.regularisation.submit(auth, body);
  }

  @Get("regularisations/me")
  @RequirePermission(Permission.ATTENDANCE_READ_SELF)
  @ApiOperation({ summary: "The current employee's regularisation requests, newest first." })
  myRegularisations(@CurrentAuth() auth: AuthContext, @Query("limit") limit?: string) {
    const parsed = limit ? Number.parseInt(limit, 10) : 50;
    return this.regularisation.mine(auth, Number.isFinite(parsed) ? parsed : 50);
  }

  @Get("regularisations/pending")
  @RequirePermission(Permission.ATTENDANCE_READ_TEAM)
  @ApiOperation({
    summary: "Regularisations awaiting a decision in your scope (manager/HR/auditor).",
  })
  pendingRegularisations(@CurrentAuth() auth: AuthContext) {
    return this.regularisation.pending(auth);
  }

  @Post("regularisations/decision")
  @RequireAction(ProtectedAction.REGULARISATION_APPROVE)
  @RequirePermission(Permission.REGULARISATION_APPROVE)
  @ApiOperation({ summary: "Approve or reject a regularisation (manager/HR, mobile AAL2)." })
  decideRegularisation(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(RegularisationDecisionRequest)) body: RegularisationDecisionInput,
  ) {
    return this.regularisation.decide(auth, body, "step-up");
  }

  @Post("regularisations/decision/portal")
  @RequirePermission(Permission.REGULARISATION_APPROVE)
  @ApiOperation({
    summary: "Approve or reject a regularisation from the HR portal (AAL1).",
    description:
      "Approval appends IN/OUT events to the attendance chain with source=regularisation and the " +
      "approving user recorded. A written note (>= 5 characters) is mandatory from the portal.",
  })
  decideRegularisationPortal(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(RegularisationDecisionRequest)) body: RegularisationDecisionInput,
  ) {
    return this.regularisation.decide(auth, body, "portal");
  }

  // ---- shift swaps -------------------------------------------------------

  @Post("shift-swaps")
  @RequireAction(ProtectedAction.SHIFT_SWAP_SUBMIT)
  @RequirePermission(Permission.SHIFT_SWAP_SUBMIT)
  @ApiOperation({
    summary: "Offer your shift to a colleague (AAL2 action token bound to this body).",
  })
  submitSwap(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(ShiftSwapSubmitRequest)) body: ShiftSwapSubmitInput,
  ) {
    return this.swaps.submit(auth, body);
  }

  @Post("shift-swaps/portal")
  @RequirePermission(Permission.SHIFT_SWAP_SUBMIT)
  @ApiOperation({ summary: "Offer a shift swap from the portal (AAL1, reason required)." })
  submitSwapPortal(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(ShiftSwapSubmitRequest)) body: ShiftSwapSubmitInput,
  ) {
    return this.swaps.submit(auth, body, "portal");
  }

  @Get("shift-swaps/colleagues")
  @RequirePermission(Permission.SHIFT_SWAP_SUBMIT)
  @ApiOperation({ summary: "Active colleagues eligible for a shift swap." })
  swapColleagues(@CurrentAuth() auth: AuthContext) {
    return this.swaps.colleagues(auth);
  }

  @Get("shift-swaps/me")
  @RequirePermission(Permission.SHIFT_SWAP_SUBMIT)
  @ApiOperation({ summary: "Swaps where you are the requester or the target." })
  mySwaps(@CurrentAuth() auth: AuthContext, @Query("limit") limit?: string) {
    const parsed = limit ? Number.parseInt(limit, 10) : 50;
    return this.swaps.mine(auth, Number.isFinite(parsed) ? parsed : 50);
  }

  @Get("shift-swaps/pending")
  @RequirePermission(Permission.APP_BROWSE)
  @ApiOperation({
    summary: "Swap queue: consent requests for you, accepted swaps for HR.",
  })
  pendingSwaps(@CurrentAuth() auth: AuthContext) {
    return this.swaps.pending(auth);
  }

  @Post("shift-swaps/target-decision")
  @RequireAction(ProtectedAction.SHIFT_SWAP_SUBMIT)
  @RequirePermission(Permission.SHIFT_SWAP_SUBMIT)
  @ApiOperation({ summary: "Accept or decline a swap offered to you (AAL2)." })
  decideSwapTarget(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(ShiftSwapTargetDecisionRequest)) body: ShiftSwapTargetDecisionInput,
  ) {
    return this.swaps.decideTarget(auth, body);
  }

  @Post("shift-swaps/target-decision/portal")
  @RequirePermission(Permission.SHIFT_SWAP_SUBMIT)
  @ApiOperation({ summary: "Accept or decline a swap from the portal (AAL1, note required)." })
  decideSwapTargetPortal(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(ShiftSwapTargetDecisionRequest)) body: ShiftSwapTargetDecisionInput,
  ) {
    return this.swaps.decideTarget(auth, body, "portal");
  }

  @Post("shift-swaps/decision")
  @RequireAction(ProtectedAction.SHIFT_SWAP_SUBMIT)
  @RequirePermission(Permission.SHIFT_SWAP_APPROVE)
  @ApiOperation({
    summary: "HR final decision on an accepted swap; approval writes the day overrides.",
  })
  decideSwap(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(ShiftSwapDecisionRequest)) body: ShiftSwapDecisionInput,
  ) {
    return this.swaps.decide(auth, body);
  }

  @Post("shift-swaps/decision/portal")
  @RequirePermission(Permission.SHIFT_SWAP_APPROVE)
  @ApiOperation({ summary: "HR final decision from the portal (AAL1, note required)." })
  decideSwapPortal(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(ShiftSwapDecisionRequest)) body: ShiftSwapDecisionInput,
  ) {
    return this.swaps.decide(auth, body, "portal");
  }
}
