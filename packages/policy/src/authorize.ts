import { AssuranceLevel } from "@rfapp/shared";
import { Permission } from "./permissions.js";
import { ROLE_PERMISSIONS, type Role } from "./roles.js";

/**
 * Minimum assurance level per permission.
 *
 * AAL2 is reserved for the actions that carry the employee's own biometric
 * assertion: punching, applying for/cancelling leave, and the mobile step-up
 * approval path. HR administration — onboarding, removal, manual attendance
 * corrections, leave decisions and the monthly payroll lock — is AAL1: it
 * happens in the portal, is permission-checked, requires a written reason
 * where it changes evidence or money, and is audited. A browser cannot mint a
 * biometric proof, and these actions grant no biometric authority.
 */
const AAL2_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  Permission.ATTENDANCE_PUNCH,
  // Submitting a missed-punch correction is mobile-only (AAL2). Approving one
  // follows the leave model: the app path is AAL2, the portal path is AAL1
  // with a mandatory written note, and both are audited.
  Permission.REGULARISATION_SUBMIT,
  Permission.LEAVE_APPLY,
  Permission.LEAVE_CANCEL,
  Permission.POLICY_WRITE,
  Permission.DEVICE_MANAGE,
]);

export function requiredAalFor(permission: Permission): AssuranceLevel {
  return AAL2_PERMISSIONS.has(permission) ? AssuranceLevel.AAL2 : AssuranceLevel.AAL1;
}

export function effectivePermissions(roles: readonly Role[]): Set<Permission> {
  const result = new Set<Permission>();
  for (const role of roles) {
    const granted = ROLE_PERMISSIONS[role];
    if (!granted) continue;
    for (const permission of granted) {
      result.add(permission);
    }
  }
  return result;
}

export interface AuthorizeInput {
  roles: readonly Role[];
  permission: Permission;
  /** Assurance level actually proven for this request. */
  aal: AssuranceLevel;
}

export interface AuthorizeDecision {
  allowed: boolean;
  reason: "ok" | "missing_role" | "insufficient_assurance";
  requiredAal: AssuranceLevel;
}

/**
 * The single authorisation check used by the API guard. Never trust a client
 * that says "I am AAL2" — the guard receives the AAL the server itself
 * established from a verified action token or session.
 */
export function authorize(input: AuthorizeInput): AuthorizeDecision {
  const requiredAal = requiredAalFor(input.permission);
  const granted = effectivePermissions(input.roles);

  if (!granted.has(input.permission)) {
    return { allowed: false, reason: "missing_role", requiredAal };
  }
  if (input.aal < requiredAal) {
    return { allowed: false, reason: "insufficient_assurance", requiredAal };
  }
  return { allowed: true, reason: "ok", requiredAal };
}
