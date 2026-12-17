import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permission } from "@rfapp/policy";
import {
  type AssignShiftRequest as AssignShiftInput,
  AssignShiftRequest,
  type CreateEmployeeRequest as CreateEmployeeInput,
  CreateEmployeeRequest,
  type CreateHolidayRequest as CreateHolidayInput,
  CreateHolidayRequest,
  type CreateShiftRequest as CreateShiftInput,
  CreateShiftRequest,
  type CreateSiteRequest as CreateSiteInput,
  CreateSiteRequest,
  type UpdateEmployeeRequest as UpdateEmployeeInput,
  UpdateEmployeeRequest,
  type UpdateShiftRequest as UpdateShiftInput,
  UpdateShiftRequest,
  type UpdateSiteRequest as UpdateSiteInput,
  UpdateSiteRequest,
  Uuid,
} from "@rfapp/shared";
import { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import type { AuthContext } from "../../security/auth-context.js";
import { CurrentAuth, RequirePermission } from "../../security/decorators.js";
// Value import: AdminService is constructor-injected (see scripts/check-di-imports.mjs).
import { AdminService } from "./admin.service.js";

const EmployeeParams = z.object({ id: Uuid });
const SiteParams = z.object({ id: Uuid });
const ShiftParams = z.object({ id: Uuid });
const HolidayParams = z.object({ id: Uuid });
const AssignmentQuery = z.object({ employeeId: Uuid.optional() });

@ApiTags("admin")
@ApiBearerAuth()
@Controller()
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get("employees")
  @RequirePermission(Permission.EMPLOYEE_READ)
  @ApiOperation({
    summary: "List employees with onboarding state (invited, face, devices).",
  })
  list(@CurrentAuth() auth: AuthContext) {
    return this.admin.list(auth);
  }

  @Post("employees")
  @RequirePermission(Permission.EMPLOYEE_WRITE)
  @ApiOperation({
    summary: "Create an employee record and return a one-time invite code.",
    description:
      "HR supplies only basic details. The account is created as 'invited' with no usable " +
      "password; the employee sets their own password, device key and face template.",
  })
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(CreateEmployeeRequest)) body: CreateEmployeeInput,
  ) {
    return this.admin.create(auth, body);
  }

  @Patch("employees/:id")
  @RequirePermission(Permission.EMPLOYEE_WRITE)
  @ApiOperation({
    summary: "Edit an employee's name, site, manager or access level.",
    description:
      "The employee code is immutable. Nobody can change their own access level, and the " +
      "last active super admin cannot lose the role. Every change is audited.",
  })
  update(
    @CurrentAuth() auth: AuthContext,
    @Param(new ZodPipe(EmployeeParams)) params: { id: string },
    @Body(new ZodPipe(UpdateEmployeeRequest)) body: UpdateEmployeeInput,
  ) {
    return this.admin.update(auth, params.id, body);
  }

  @Post("employees/:id/invite")
  @RequirePermission(Permission.EMPLOYEE_WRITE)
  @ApiOperation({ summary: "Reissue the invite code for an employee who has not activated." })
  reissue(
    @CurrentAuth() auth: AuthContext,
    @Param(new ZodPipe(EmployeeParams)) params: { id: string },
  ) {
    return this.admin.reissueInvite(auth, params.id);
  }

  @Post("employees/:id/reset-face")
  @RequirePermission(Permission.EMPLOYEE_WRITE)
  @ApiOperation({ summary: "Reset an employee's active face template so they can re-enrol." })
  resetFace(
    @CurrentAuth() auth: AuthContext,
    @Param(new ZodPipe(EmployeeParams)) params: { id: string },
  ) {
    return this.admin.resetFace(auth, params.id);
  }

  @Post("employees/:id/revoke-devices")
  @RequirePermission(Permission.EMPLOYEE_WRITE)
  @ApiOperation({ summary: "Revoke all registered device keys for an employee." })
  revokeDevices(
    @CurrentAuth() auth: AuthContext,
    @Param(new ZodPipe(EmployeeParams)) params: { id: string },
  ) {
    return this.admin.revokeDevices(auth, params.id);
  }

  @Delete("employees/:id")
  @RequirePermission(Permission.EMPLOYEE_WRITE)
  @ApiOperation({
    summary: "Remove an employee (soft delete). Attendance evidence is preserved.",
    description:
      "The account can no longer sign in, devices are revoked and the face template is " +
      "deactivated. The hash-chained attendance and leave history are kept for payroll and " +
      "audit. Removing your own account or the last active super admin is refused.",
  })
  deactivate(
    @CurrentAuth() auth: AuthContext,
    @Param(new ZodPipe(EmployeeParams)) params: { id: string },
  ) {
    return this.admin.deactivate(auth, params.id);
  }

  @Get("sites")
  @RequirePermission(Permission.EMPLOYEE_READ)
  @ApiOperation({
    summary: "Office locations with coordinates, 10–30 m punch radius and headcount.",
  })
  sites(@CurrentAuth() auth: AuthContext) {
    return this.admin.listSites(auth);
  }

  @Post("sites")
  @RequirePermission(Permission.SITE_WRITE)
  @ApiOperation({
    summary: "Create an office location and geofence.",
    description:
      "The punch geofence is deliberately tight: the radius must be between 10 and 30 metres. " +
      "Employees can only punch in or out within this radius of their assigned office.",
  })
  createSite(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(CreateSiteRequest)) body: CreateSiteInput,
  ) {
    return this.admin.createSite(auth, body);
  }

  @Patch("sites/:id")
  @RequirePermission(Permission.SITE_WRITE)
  @ApiOperation({
    summary: "Move an office, change its radius, rename or deactivate it.",
    description:
      "Moving a site immediately changes where its assigned employees can punch. Every change " +
      "is audited with the previous and new coordinates.",
  })
  updateSite(
    @CurrentAuth() auth: AuthContext,
    @Param(new ZodPipe(SiteParams)) params: { id: string },
    @Body(new ZodPipe(UpdateSiteRequest)) body: UpdateSiteInput,
  ) {
    return this.admin.updateSite(auth, params.id, body);
  }

  @Get("shifts")
  @RequirePermission(Permission.POLICY_READ)
  @ApiOperation({ summary: "List shifts with their rules and assigned headcount." })
  shifts(@CurrentAuth() auth: AuthContext) {
    return this.admin.listShifts(auth);
  }

  @Post("shifts")
  @RequirePermission(Permission.ROSTER_WRITE)
  @ApiOperation({
    summary: "Create a shift (fixed, split or overnight).",
    description:
      "Segments are wall-clock blocks. An end earlier than its start crosses midnight. " +
      "Grace, half-day, full-day and overtime thresholds are stored per shift.",
  })
  createShift(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(CreateShiftRequest)) body: CreateShiftInput,
  ) {
    return this.admin.createShift(auth, body);
  }

  @Patch("shifts/:id")
  @RequirePermission(Permission.ROSTER_WRITE)
  @ApiOperation({ summary: "Edit or deactivate a shift." })
  updateShift(
    @CurrentAuth() auth: AuthContext,
    @Param(new ZodPipe(ShiftParams)) params: { id: string },
    @Body(new ZodPipe(UpdateShiftRequest)) body: UpdateShiftInput,
  ) {
    return this.admin.updateShift(auth, params.id, body);
  }

  @Get("shift-assignments")
  @RequirePermission(Permission.POLICY_READ)
  @ApiOperation({ summary: "List shift assignments, optionally for one employee." })
  shiftAssignments(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(AssignmentQuery)) query: { employeeId?: string },
  ) {
    return this.admin.listShiftAssignments(auth, query.employeeId);
  }

  @Post("shift-assignments")
  @RequirePermission(Permission.ROSTER_WRITE)
  @ApiOperation({
    summary: "Assign a shift to an employee for a date range.",
    description:
      "Rotations are modelled as consecutive assignments. Overlapping assignments for the " +
      "same employee are rejected so a day can never have two shifts.",
  })
  assignShift(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(AssignShiftRequest)) body: AssignShiftInput,
  ) {
    return this.admin.assignShift(auth, body);
  }

  @Get("holidays")
  @RequirePermission(Permission.POLICY_READ)
  @ApiOperation({ summary: "List the tenant holiday calendar." })
  holidays(@CurrentAuth() auth: AuthContext) {
    return this.admin.listHolidays(auth);
  }

  @Post("holidays")
  @RequirePermission(Permission.ROSTER_WRITE)
  @ApiOperation({ summary: "Add a holiday. One holiday per date." })
  createHoliday(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(CreateHolidayRequest)) body: CreateHolidayInput,
  ) {
    return this.admin.createHoliday(auth, body);
  }

  @Delete("holidays/:id")
  @RequirePermission(Permission.ROSTER_WRITE)
  @ApiOperation({ summary: "Remove a holiday." })
  deleteHoliday(
    @CurrentAuth() auth: AuthContext,
    @Param(new ZodPipe(HolidayParams)) params: { id: string },
  ) {
    return this.admin.deleteHoliday(auth, params.id);
  }
}
