import { randomUUID } from "node:crypto";
import { Injectable, Logger, type NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
// Value import for Nest DI (see scripts/check-di-imports.mjs).
import { MetricsService } from "./metrics.service.js";

const UUID_SEGMENT = /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

@Injectable()
export class RequestLoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger("HTTP");

  constructor(private readonly metrics: MetricsService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const start = process.hrtime.bigint();
    const incomingId = req.header("x-request-id")?.trim();
    const requestId = incomingId && incomingId.length <= 64 ? incomingId : randomUUID();
    res.setHeader("x-request-id", requestId);

    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      const rawPath = (req.originalUrl || req.url || "/").split("?")[0] || "/";
      const normalizedPath = rawPath.replace(UUID_SEGMENT, "/:id");
      this.metrics.recordRequest(req.method, normalizedPath, res.statusCode, durationMs);
      if (process.env.NODE_ENV !== "test") {
        this.logger.log(
          JSON.stringify({
            ts: new Date().toISOString(),
            level: res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
            requestId,
            method: req.method,
            path: normalizedPath,
            status: res.statusCode,
            durationMs: Number(durationMs.toFixed(1)),
          }),
        );
      }
    });

    next();
  }
}
