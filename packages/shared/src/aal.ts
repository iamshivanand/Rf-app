/**
 * Assurance levels.
 *
 * AAL1 = fingerprint-gated device session (proves: bound device + live human).
 * AAL2 = fingerprint + selfie (liveness) + location proof (proves: who + where).
 *
 * AAL is decided on the SERVER. Clients only request a step-up; they never
 * assert their own level.
 */
export const AssuranceLevel = {
  AAL1: 1,
  AAL2: 2,
} as const;

export type AssuranceLevel = (typeof AssuranceLevel)[keyof typeof AssuranceLevel];

/**
 * How location is treated for a given action.
 *
 * - none               : location not collected
 * - record_only        : collected + signed for audit, never blocks
 * - geofence_required  : must resolve inside a registered site geofence
 */
export const LocationPolicy = {
  NONE: "none",
  RECORD_ONLY: "record_only",
  GEOFENCE_REQUIRED: "geofence_required",
} as const;

export type LocationPolicy = (typeof LocationPolicy)[keyof typeof LocationPolicy];

/**
 * Actions that can require a step-up. Keep this list closed: any action not
 * listed here is AAL1 by default.
 */
export const ProtectedAction = {
  APP_BROWSE: "app.browse",
  ATTENDANCE_PUNCH: "attendance.punch",
  LEAVE_APPLY: "leave.apply",
  LEAVE_CANCEL: "leave.cancel",
  LEAVE_APPROVE: "leave.approve",
  REGULARISATION_SUBMIT: "regularisation.submit",
  REGULARISATION_APPROVE: "regularisation.approve",
  SHIFT_SWAP_SUBMIT: "shift.swap",
  PAYSLIP_READ: "payslip.read",
  PAYROLL_RUN: "payroll.run",
  HR_ADMIN: "hr.admin",
  AUDIT_READ: "audit.read",
} as const;

export type ProtectedAction = (typeof ProtectedAction)[keyof typeof ProtectedAction];

export interface ActionRequirement {
  /** Minimum assurance level required. */
  readonly aal: AssuranceLevel;
  /** How location is treated. */
  readonly locationPolicy: LocationPolicy;
  /** Whether a fresh selfie is required as part of the step-up. */
  readonly selfie: boolean;
}

/**
 * The single source of truth for what each protected action demands.
 *
 * Note the deliberate asymmetry: punching must happen inside a geofence, but
 * leave is usually applied for from home, so location is recorded for audit
 * only and never blocks.
 */
export const ACTION_REQUIREMENTS: Readonly<Record<ProtectedAction, ActionRequirement>> = {
  [ProtectedAction.APP_BROWSE]: {
    aal: AssuranceLevel.AAL1,
    locationPolicy: LocationPolicy.NONE,
    selfie: false,
  },
  [ProtectedAction.ATTENDANCE_PUNCH]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.GEOFENCE_REQUIRED,
    selfie: true,
  },
  [ProtectedAction.LEAVE_APPLY]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.RECORD_ONLY,
    selfie: true,
  },
  [ProtectedAction.LEAVE_CANCEL]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.RECORD_ONLY,
    selfie: true,
  },
  [ProtectedAction.LEAVE_APPROVE]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.RECORD_ONLY,
    selfie: true,
  },
  [ProtectedAction.REGULARISATION_SUBMIT]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.RECORD_ONLY,
    selfie: true,
  },
  [ProtectedAction.REGULARISATION_APPROVE]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.RECORD_ONLY,
    selfie: true,
  },
  [ProtectedAction.SHIFT_SWAP_SUBMIT]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.NONE,
    selfie: false,
  },
  [ProtectedAction.PAYSLIP_READ]: {
    aal: AssuranceLevel.AAL1,
    locationPolicy: LocationPolicy.NONE,
    selfie: false,
  },
  [ProtectedAction.PAYROLL_RUN]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.NONE,
    selfie: false,
  },
  [ProtectedAction.HR_ADMIN]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.NONE,
    selfie: false,
  },
  [ProtectedAction.AUDIT_READ]: {
    aal: AssuranceLevel.AAL2,
    locationPolicy: LocationPolicy.NONE,
    selfie: false,
  },
};

export function isProtectedAction(value: string): value is ProtectedAction {
  return Object.hasOwn(ACTION_REQUIREMENTS, value);
}

export function requirementFor(action: ProtectedAction): ActionRequirement {
  return ACTION_REQUIREMENTS[action];
}
