import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { SelfieStoreService } from "../storage/selfie-store.service.js";
import { AttendanceController } from "./attendance.controller.js";
import { AttendanceService } from "./attendance.service.js";
import { AttendanceSettingsService } from "./attendance-settings.service.js";
import { AutoPunchOutScheduler } from "./auto-punch-out.scheduler.js";
import { AutoPunchOutService } from "./auto-punch-out.service.js";
import { CommandCenterService } from "./command-center.service.js";
import { RegularisationService } from "./regularisation.service.js";
import { ReportsController } from "./reports.controller.js";
import { ShiftSwapService } from "./shift-swap.service.js";

@Module({
  imports: [AuditModule, IdentityModule],
  controllers: [AttendanceController, ReportsController],
  providers: [
    AttendanceService,
    AttendanceSettingsService,
    AutoPunchOutService,
    AutoPunchOutScheduler,
    CommandCenterService,
    RegularisationService,
    ShiftSwapService,
    SelfieStoreService,
  ],
  exports: [AttendanceSettingsService, AutoPunchOutService],
})
export class AttendanceModule {}
