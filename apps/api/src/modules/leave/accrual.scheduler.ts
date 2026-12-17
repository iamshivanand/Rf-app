import { Injectable, Logger, OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { AccrualService } from "./accrual.service.js";

const HOUR_MS = 3_600_000;

/**
 * Leave accrual scheduler.
 *
 * Checks hourly; the accrual service itself is idempotent per period
 * (`leave_accrual_runs` unique key), so running the check often is safe and a
 * restart never skips or double-credits a month.
 */
@Injectable()
export class AccrualScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AccrualScheduler.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly accrual: AccrualService) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      void this.tick();
    }, HOUR_MS);
    this.timer.unref();
    this.logger.log("Leave accrual scheduler started (hourly check)");
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    try {
      const credits = await this.accrual.runDueForAllTenants();
      if (credits > 0) this.logger.log(`Accrual run credited ${credits} balance(s)`);
    } catch (error) {
      this.logger.error(`Accrual run failed: ${String(error)}`);
    }
  }
}
