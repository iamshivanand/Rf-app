import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PayrollController, PayrollExtrasController } from "./payroll.controller.js";
import { PayrollService } from "./payroll.service.js";

@Module({
  imports: [AuditModule],
  controllers: [PayrollController, PayrollExtrasController],
  providers: [PayrollService],
})
export class PayrollModule {}
