import { HttpStatus, Inject, Injectable, Logger, type NestMiddleware } from "@nestjs/common";
// Value import for Nest DI (see scripts/check-di-imports.mjs).
import { ConfigService } from "@nestjs/config";
import type { NextFunction, Request, Response } from "express";
import type { Redis } from "ioredis";
import { REDIS } from "../redis/redis.module.js";

const RATE_LIMIT_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("TTL", KEYS[1])
return { current, ttl }
`;

@Injectable()
export class RateLimitMiddleware implements NestMiddleware {
  private readonly logger = new Logger(RateLimitMiddleware.name);

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly config: ConfigService,
  ) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const path = (req.originalUrl || req.url || "").split("?")[0] ?? "";
    if (path.endsWith("/health")) {
      next();
      return;
    }

    const defaultMax = this.config.get<string>("NODE_ENV") === "production" ? 300 : 1000;
    const max = this.config.get<number>("RATE_LIMIT_MAX") ?? defaultMax;
    const windowSec = this.config.get<number>("RATE_LIMIT_WINDOW_SEC") ?? 60;
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const key = `rl:ip:${ip}`;

    try {
      const [countRaw, ttlRaw] = (await this.redis.eval(
        RATE_LIMIT_LUA,
        1,
        key,
        String(windowSec),
      )) as [number, number];
      const count = Number(countRaw);
      const ttl = Math.max(1, Number(ttlRaw));
      const remaining = Math.max(0, max - count);

      res.setHeader("X-RateLimit-Limit", String(max));
      res.setHeader("X-RateLimit-Remaining", String(remaining));
      res.setHeader("X-RateLimit-Reset", String(ttl));

      if (count > max) {
        res.setHeader("Retry-After", String(ttl));
        res.status(HttpStatus.TOO_MANY_REQUESTS).json({
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: "Too Many Requests",
          message: "Rate limit exceeded. Please slow down and try again.",
        });
        return;
      }
    } catch (error) {
      // Fail open on transient Redis outage so API availability is preserved.
      this.logger.warn(`Rate limiter bypassed due to Redis error: ${String(error)}`);
    }

    next();
  }
}
