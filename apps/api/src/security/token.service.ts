import { randomUUID } from "node:crypto";
import { Injectable, UnauthorizedException } from "@nestjs/common";
// Value import on purpose: ConfigService is constructor-injected, so Nest needs
// its runtime metadata. `import type` would erase it and break DI at boot.
import { ConfigService } from "@nestjs/config";
import type { Role } from "@rfapp/policy";
import type { AssuranceLevel } from "@rfapp/shared";
import { jwtVerify, SignJWT } from "jose";

export interface AccessClaims {
  sub: string;
  tid: string;
  roles: Role[];
  aal: AssuranceLevel;
  did?: string;
}

export interface RefreshClaims {
  sub: string;
  tid: string;
  jti: string;
}

export interface ActionClaims {
  sub: string;
  tid: string;
  did: string;
  act: string;
  ph: string;
  jti: string;
}

export interface IssuedToken {
  token: string;
  expiresAt: Date;
}

export function ttlToSeconds(ttl: string): number {
  const match = /^(\d+)\s*([smhd])?$/.exec(ttl.trim());
  if (!match?.[1]) throw new Error(`invalid ttl: ${ttl}`);
  const amount = Number(match[1]);
  const unit = match[2] ?? "s";
  const multiplier = unit === "m" ? 60 : unit === "h" ? 3_600 : unit === "d" ? 86_400 : 1;
  return amount * multiplier;
}

function expiryFrom(ttl: string): Date {
  return new Date(Date.now() + ttlToSeconds(ttl) * 1_000);
}

/**
 * Issues and verifies the three token types:
 *  - access  : AAL1 session (Bearer)
 *  - refresh : long-lived session renewal
 *  - action  : AAL2, single-use, payload-bound step-up proof (X-Action-Token)
 */
@Injectable()
export class TokenService {
  private readonly accessKey: Uint8Array;
  private readonly refreshKey: Uint8Array;
  private readonly accessTtl: string;
  private readonly refreshTtl: string;
  readonly actionTtl: string;

  constructor(config: ConfigService) {
    this.accessKey = new TextEncoder().encode(config.getOrThrow<string>("JWT_ACCESS_SECRET"));
    this.refreshKey = new TextEncoder().encode(config.getOrThrow<string>("JWT_REFRESH_SECRET"));
    this.accessTtl = config.get<string>("JWT_ACCESS_TTL") ?? "15m";
    this.refreshTtl = config.get<string>("JWT_REFRESH_TTL") ?? "30d";
    this.actionTtl = config.get<string>("ACTION_TOKEN_TTL") ?? "120s";
  }

  async signAccess(claims: AccessClaims): Promise<IssuedToken> {
    const expiresAt = expiryFrom(this.accessTtl);
    const token = await new SignJWT({
      tid: claims.tid,
      roles: claims.roles,
      aal: claims.aal,
      did: claims.did,
      typ: "access",
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(claims.sub)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1_000))
      .sign(this.accessKey);
    return { token, expiresAt };
  }

  async verifyAccess(token: string): Promise<AccessClaims> {
    try {
      const { payload } = await jwtVerify(token, this.accessKey, { algorithms: ["HS256"] });
      if (payload.typ !== "access" || typeof payload.sub !== "string") {
        throw new Error("wrong token type");
      }
      return {
        sub: payload.sub,
        tid: String(payload.tid),
        roles: Array.isArray(payload.roles) ? (payload.roles as Role[]) : [],
        aal: payload.aal === 2 ? 2 : 1,
        did: typeof payload.did === "string" ? payload.did : undefined,
      };
    } catch {
      throw new UnauthorizedException("invalid or expired access token");
    }
  }

  async signRefresh(
    claims: Omit<RefreshClaims, "jti"> & { jti?: string },
  ): Promise<IssuedToken & { jti: string }> {
    const expiresAt = expiryFrom(this.refreshTtl);
    const jti = claims.jti ?? randomUUID();
    const token = await new SignJWT({ tid: claims.tid, typ: "refresh" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(claims.sub)
      .setJti(jti)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1_000))
      .sign(this.refreshKey);
    return { token, expiresAt, jti };
  }

  async verifyRefresh(token: string): Promise<RefreshClaims> {
    try {
      const { payload } = await jwtVerify(token, this.refreshKey, { algorithms: ["HS256"] });
      if (
        payload.typ !== "refresh" ||
        typeof payload.sub !== "string" ||
        typeof payload.jti !== "string"
      ) {
        throw new Error("wrong token type");
      }
      return { sub: payload.sub, tid: String(payload.tid), jti: payload.jti };
    } catch {
      throw new UnauthorizedException("invalid or expired refresh token");
    }
  }

  async signAction(input: {
    userId: string;
    tenantId: string;
    deviceId: string;
    action: string;
    payloadHash: string;
  }): Promise<IssuedToken & { jti: string }> {
    const jti = randomUUID();
    const expiresAt = expiryFrom(this.actionTtl);
    const token = await new SignJWT({
      tid: input.tenantId,
      did: input.deviceId,
      act: input.action,
      ph: input.payloadHash,
      typ: "action",
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(input.userId)
      .setJti(jti)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1_000))
      .sign(this.accessKey);
    return { token, expiresAt, jti };
  }

  async verifyAction(token: string): Promise<ActionClaims> {
    try {
      const { payload } = await jwtVerify(token, this.accessKey, { algorithms: ["HS256"] });
      if (
        payload.typ !== "action" ||
        typeof payload.sub !== "string" ||
        typeof payload.jti !== "string"
      ) {
        throw new Error("wrong token type");
      }
      return {
        sub: payload.sub,
        tid: String(payload.tid),
        did: String(payload.did),
        act: String(payload.act),
        ph: String(payload.ph),
        jti: payload.jti,
      };
    } catch {
      throw new UnauthorizedException("invalid or expired action token");
    }
  }
}
