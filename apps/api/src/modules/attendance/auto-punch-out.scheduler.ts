import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { AutoPunchOutService } from "./auto-punch-out.service.js";

const TICK_MS = 60_000;

/**
 * In-process scheduler for auto punch-out.
 *
 * Deliberately a plain interval rather than a new dependency: the check is
 * idempotent (deterministic `client_event_id` + per-day audit marker), so a
 * missed or duplicated tick is harmless. In a multi-instance deployment every
 * replica may tick; the unique index elects exactly one writer. The timer is
 * `unref`'d so it never keeps the process alive on shutdown.
 */
@Injectable()
export class AutoPunchOutScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(AutoPunchOutScheduler.name);
  private timer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;

  constructor(private readonly auto: AutoPunchOutService) {}

  onModuleInit(): void {
    this.startupTimer = setTimeout(() => void this.tick(), 5_000);
    this.startupTimer.unref();

    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.startupTimer) clearTimeout(this.startupTimer);
  }

  private async tick(): Promise<void> {
    try {
      const result = await this.auto.runDue();
      if (result.events > 0) {
        this.log.log(
          `auto punch-out closed ${result.events} session(s) across ${result.tenants} tenant(s)`,
        );
      }
    } catch (error) {
      this.log.error(`auto punch-out tick failed: ${(error as Error).message}`);
    }
  }
}
