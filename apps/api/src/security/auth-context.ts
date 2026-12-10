import type { Role } from "@rfapp/policy";
import type { AssuranceLevel } from "@rfapp/shared";

export interface ActionProof {
  jti: string;
  action: string;
  payloadHash: string;
}

/**
 * The server-established authentication context for a request.
 *
 * `aal` is never taken from the client: it is 1 for a plain session and is
 * raised to 2 only after an action token has been verified for this exact
 * request body.
 */
export interface AuthContext {
  userId: string;
  tenantId: string;
  roles: Role[];
  aal: AssuranceLevel;
  deviceId?: string;
  action?: ActionProof;
}

export interface AuthedRequest {
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  auth?: AuthContext;
}
