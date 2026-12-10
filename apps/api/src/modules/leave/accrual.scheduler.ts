import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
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
export class AccrualScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(AccrualScheduler.name);

  constructor(private readonly accrual: AccrualService) {}

  onApplicationBootstrap() {
    const timer = setInterval(() => {
      void this.tick();
    }, HOUR_MS);
    timer.unref();
    this.logger.log("Leave accrual scheduler started (hourly check)");
  }

  private async tick(): Promise<void> {
    // Run shortly after midnight UTC on the 1st / Jan 1 by nature of the
    // period keys; the unique-run guard makes the exact check time harmless.
    if (new Date().getUTCDate() !== 1) return;
    try {
      const credits = await this.accrual.runDueForAllTenants();
      if (credits > 0) this.logger.log(`Accrual run credited ${credits} balance(s)`);
    } catch (error) {
      this.logger.error(`Accrual run failed: ${String(error)}`);
    }
  }
}
