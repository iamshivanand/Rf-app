import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Permission } from "@rfapp/policy";
import type { ProtectedAction } from "@rfapp/shared";
import type { AuthContext } from "./auth-context.js";

export const IS_PUBLIC = "rfapp:isPublic";
export const REQUIRE_PERMISSION = "rfapp:permission";
export const REQUIRE_ACTION = "rfapp:action";

/** Route is reachable without a session (login, health, docs). */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC, true);

/** Minimum permission required. AAL is derived from the permission matrix. */
export const RequirePermission = (permission: Permission): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRE_PERMISSION, permission);

/**
 * Require a verified, payload-bound action token (AAL2) for this route.
 * The guard recomputes the body hash and compares it to the token.
 */
export const RequireAction = (action: ProtectedAction): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRE_ACTION, action);

export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext => {
    const request = context.switchToHttp().getRequest<{ auth?: AuthContext }>();
    if (!request.auth) {
      throw new Error("CurrentAuth used on a route without an auth context");
    }
    return request.auth;
  },
);
