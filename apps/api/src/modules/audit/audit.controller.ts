import { Controller, Get, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permission } from "@rfapp/policy";
import type { AuthContext } from "../../security/auth-context.js";
import { CurrentAuth, RequirePermission } from "../../security/decorators.js";
// Value import: AuditService is constructor-injected (see scripts/check-di-imports.mjs).
import { AuditService } from "./audit.service.js";

@ApiTags("audit")
@ApiBearerAuth()
@Controller("audit")
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermission(Permission.AUDIT_READ)
  @ApiOperation({
    summary: "Read the tenant's hash-chained audit log (newest first).",
    description:
      "Auditor and super admin only. Every entry commits to the previous one, so edits or " +
      "deletions are detectable. Read-only at AAL1 — the log itself is the integrity proof.",
  })
  list(@CurrentAuth() auth: AuthContext, @Query("limit") limit?: string) {
    const parsed = limit ? Number.parseInt(limit, 10) : 100;
    return this.audit.list(auth.tenantId, Number.isFinite(parsed) ? parsed : 100);
  }

  @Get("verify")
  @RequirePermission(Permission.AUDIT_READ)
  @ApiOperation({
    summary: "Verify the integrity of the tenant's hash-chained audit log.",
  })
  verify(@CurrentAuth() auth: AuthContext) {
    return this.audit.verifyChain(auth.tenantId);
  }
}
