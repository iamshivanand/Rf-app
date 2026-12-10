import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { payloadHashOf } from "@rfapp/crypto";
import { authorize, type Permission } from "@rfapp/policy";
import { AssuranceLevel, type ProtectedAction } from "@rfapp/shared";
import type { AuthContext, AuthedRequest } from "./auth-context.js";
import { IS_PUBLIC, REQUIRE_ACTION, REQUIRE_PERMISSION } from "./decorators.js";
// Value import: TokenService is constructor-injected (see scripts/check-di-imports.mjs).
import { TokenService } from "./token.service.js";

/**
 * The single global authorisation guard.
 *
 * Order is deliberate and fixed:
 *   1. public route        → allow
 *   2. bearer session      → establishes AAL1
 *   3. action token        → verifies + upgrades to AAL2, bound to this body
 *   4. permission + AAL    → policy decision
 *
 * Doing all four in one guard removes any ordering ambiguity between
 * controller-level and method-level guards.
 */
@Injectable()
export class AuthorizeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];

    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthedRequest>();

    const bearer = this.readHeader(request, "authorization");
    if (!bearer?.startsWith("Bearer ")) {
      throw new UnauthorizedException("missing bearer token");
    }
    const session = await this.tokens.verifyAccess(bearer.slice("Bearer ".length).trim());

    const auth: AuthContext = {
      userId: session.sub,
      tenantId: session.tid,
      roles: session.roles,
      aal: session.aal,
      deviceId: session.did,
    };

    const requiredAction = this.reflector.getAllAndOverride<ProtectedAction | undefined>(
      REQUIRE_ACTION,
      targets,
    );

    if (requiredAction) {
      const rawAction = this.readHeader(request, "x-action-token");
      if (!rawAction) {
        throw new UnauthorizedException("missing action token (step-up required)");
      }
      const action = await this.tokens.verifyAction(rawAction);

      if (action.act !== requiredAction) {
        throw new ForbiddenException("action token was issued for a different action");
      }
      if (action.sub !== session.sub || action.tid !== session.tid) {
        throw new ForbiddenException("action token principal mismatch");
      }
      if (session.did && action.did !== session.did) {
        throw new ForbiddenException("action token device mismatch");
      }

      const bodyHash = payloadHashOf(request.body);
      if (bodyHash !== action.ph) {
        throw new ForbiddenException("action token is not bound to this request body");
      }

      auth.aal = AssuranceLevel.AAL2;
      auth.deviceId = action.did;
      auth.action = { jti: action.jti, action: action.act, payloadHash: action.ph };
    }

    const permission = this.reflector.getAllAndOverride<Permission | undefined>(
      REQUIRE_PERMISSION,
      targets,
    );

    if (permission) {
      const decision = authorize({ roles: auth.roles, permission, aal: auth.aal });
      if (!decision.allowed) {
        if (decision.reason === "insufficient_assurance") {
          throw new ForbiddenException(
            `step-up required: this action needs assurance level ${decision.requiredAal}`,
          );
        }
        throw new ForbiddenException("you do not have permission to perform this action");
      }
    }

    request.auth = auth;
    return true;
  }

  private readHeader(request: AuthedRequest, name: string): string | undefined {
    const value = request.headers[name];
    if (Array.isArray(value)) return value[0];
    return value;
  }
}
