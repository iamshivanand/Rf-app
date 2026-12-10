import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { validateEnv } from "./config/env.js";
import { DatabaseModule } from "./db/db.module.js";
import { AdminModule } from "./modules/admin/admin.module.js";
import { AttendanceModule } from "./modules/attendance/attendance.module.js";
import { AuditModule } from "./modules/audit/audit.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { IdentityModule } from "./modules/identity/identity.module.js";
import { LeaveModule } from "./modules/leave/leave.module.js";
import { PayrollModule } from "./modules/payroll/payroll.module.js";
import { RedisModule } from "./redis/redis.module.js";
import { AuthorizeGuard } from "./security/authorize.guard.js";
import { SecurityModule } from "./security/security.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    DatabaseModule,
    RedisModule,
    SecurityModule,
    IdentityModule,
    AttendanceModule,
    LeaveModule,
    AuditModule,
    PayrollModule,
    AdminModule,
    HealthModule,
  ],
  providers: [
    // One global guard enforces: session -> action token -> permission -> AAL.
    { provide: APP_GUARD, useClass: AuthorizeGuard },
  ],
})
export class AppModule {}
