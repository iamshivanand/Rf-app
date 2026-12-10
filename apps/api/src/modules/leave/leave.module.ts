import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { AccrualScheduler } from "./accrual.scheduler.js";
import { AccrualService } from "./accrual.service.js";
import { LeaveController } from "./leave.controller.js";
import { LeaveService } from "./leave.service.js";

@Module({
  imports: [IdentityModule, AuditModule],
  controllers: [LeaveController],
  providers: [LeaveService, AccrualService, AccrualScheduler],
})
export class LeaveModule {}
