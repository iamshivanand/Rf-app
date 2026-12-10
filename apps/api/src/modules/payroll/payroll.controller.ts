import { Body, Controller, Delete, Get, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permission } from "@rfapp/policy";
import {
  type CreatePayrollPeriodRequest as CreatePayrollInput,
  CreatePayrollPeriodRequest,
  type LockPayrollPeriodRequest as LockPayrollInput,
  LockPayrollPeriodRequest,
} from "@rfapp/shared";
import { ZodPipe } from "../../common/zod.pipe.js";
import type { AuthContext } from "../../security/auth-context.js";
import { CurrentAuth, RequirePermission } from "../../security/decorators.js";
// Value import: PayrollService is constructor-injected (see scripts/check-di-imports.mjs).
import { PayrollService } from "./payroll.service.js";

@ApiTags("payroll")
@ApiBearerAuth()
@Controller("payroll/periods")
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  @Get()
  @RequirePermission(Permission.PAYROLL_READ)
  @ApiOperation({
    summary:
      "Payroll periods, newest first. Open periods show live figures; locked ones a snapshot.",
  })
  list(@CurrentAuth() auth: AuthContext) {
    return this.payroll.list(auth);
  }

  @Post()
  @RequirePermission(Permission.PAYROLL_RUN)
  @ApiOperation({
    summary: "Create an open payroll period for a calendar month (YYYY-MM).",
  })
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(CreatePayrollPeriodRequest)) body: CreatePayrollInput,
  ) {
    return this.payroll.create(auth, body);
  }

  @Get(":id/preview")
  @RequirePermission(Permission.PAYROLL_READ)
  @ApiOperation({
    summary: "Per-employee payroll preview: days present, leave, manual corrections.",
    description:
      "Computed live while the period is open. Once locked, the same endpoint returns the " +
      "immutable snapshot that was taken at lock time.",
  })
  preview(@CurrentAuth() auth: AuthContext, @Param("id") id: string) {
    return this.payroll.preview(auth, id);
  }

  @Post(":id/lock")
  @RequirePermission(Permission.PAYROLL_RUN)
  @ApiOperation({
    summary: "Freeze the month into an immutable per-employee snapshot. Requires a reason.",
    description:
      "Portal action at AAL1: payroll role only, a written reason (>= 5 characters) and an " +
      "audit entry. Re-opening a locked month needs a super admin (see unlock).",
  })
  lock(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Body(new ZodPipe(LockPayrollPeriodRequest)) body: LockPayrollInput,
  ) {
    return this.payroll.lock(auth, id, body.reason);
  }

  @Post(":id/unlock")
  @RequirePermission(Permission.PAYROLL_RUN)
  @ApiOperation({
    summary: "Re-open a locked month. Super admin only, requires a reason, is audited.",
  })
  unlock(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Body(new ZodPipe(LockPayrollPeriodRequest)) body: LockPayrollInput,
  ) {
    return this.payroll.unlock(auth, id, body.reason);
  }

  @Delete(":id")
  @RequirePermission(Permission.PAYROLL_RUN)
  @ApiOperation({
    summary: "Delete an open payroll period. A locked month must be re-opened first.",
  })
  remove(@CurrentAuth() auth: AuthContext, @Param("id") id: string) {
    return this.payroll.remove(auth, id);
  }

  @Get(":id/export")
  @RequirePermission(Permission.PAYROLL_EXPORT)
  @ApiOperation({
    summary: "Export a locked period as RFC 4180 CSV. Live months cannot be exported.",
  })
  export(@CurrentAuth() auth: AuthContext, @Param("id") id: string) {
    return this.payroll.export(auth, id);
  }
}
