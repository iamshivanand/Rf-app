import { Controller, Get, Inject } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { sql } from "drizzle-orm";
import type Redis from "ioredis";
import { type Database, DB } from "../../db/db.module.js";
import { REDIS } from "../../redis/redis.module.js";
import { Public } from "../../security/decorators.js";

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: "Liveness/readiness probe for the API and its dependencies." })
  async check() {
    const [db, redis] = await Promise.all([this.pingDb(), this.pingRedis()]);
    return {
      status: db && redis ? "ok" : "degraded",
      db,
      redis,
      timestamp: new Date().toISOString(),
    };
  }

  private async pingDb(): Promise<boolean> {
    try {
      await this.db.execute(sql`select 1`);
      return true;
    } catch {
      return false;
    }
  }

  private async pingRedis(): Promise<boolean> {
    try {
      return (await this.redis.ping()) === "PONG";
    } catch {
      return false;
    }
  }
}
