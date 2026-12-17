import { timingSafeEqual } from "node:crypto";
import { Controller, Get, Header, Headers, UnauthorizedException } from "@nestjs/common";
// Value imports for Nest DI (see scripts/check-di-imports.mjs).
import { ConfigService } from "@nestjs/config";
import { ApiTags } from "@nestjs/swagger";
import { Public } from "../security/decorators.js";
import { TokenService } from "../security/token.service.js";
import { MetricsService } from "./metrics.service.js";

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

@ApiTags("ops")
@Controller("metrics")
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly config: ConfigService,
    private readonly tokens: TokenService,
  ) {}

  @Public()
  @Get()
  @Header("content-type", "text/plain; version=0.0.4; charset=utf-8")
  async getMetrics(@Headers("authorization") authHeader?: string): Promise<string> {
    const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const configuredToken = this.config.get<string>("METRICS_TOKEN");

    if (configuredToken && bearer && constantTimeMatch(bearer, configuredToken)) {
      return this.metrics.renderPrometheus();
    }

    if (bearer) {
      try {
        const claims = await this.tokens.verifyAccess(bearer);
        if (claims.roles.includes("super_admin")) {
          return this.metrics.renderPrometheus();
        }
      } catch {
        // Fall through to 401.
      }
    }

    throw new UnauthorizedException("valid metrics token or super_admin bearer token required");
  }
}
