/**
 * Granular permissions. Scope is encoded in the name (self / team / site / org)
 * so that a single permission string is enough to decide both the action and
 * the data boundary.
 */
export const Permission = {
  APP_BROWSE: "app.browse",

  PROFILE_READ_SELF: "profile.read.self",
  PROFILE_WRITE_SELF: "profile.write.self",

  ATTENDANCE_PUNCH: "attendance.punch",
  ATTENDANCE_READ_SELF: "attendance.read.self",
  ATTENDANCE_READ_TEAM: "attendance.read.team",
  ATTENDANCE_READ_SITE: "attendance.read.site",
  ATTENDANCE_READ_ORG: "attendance.read.org",
  /** Org/site command center (daily status roll-up). */
  ATTENDANCE_READ_COMMAND: "attendance.read.command",
  ATTENDANCE_EDIT: "attendance.edit",

  REGULARISATION_SUBMIT: "regularisation.submit",
  REGULARISATION_APPROVE: "regularisation.approve",

  SHIFT_SWAP_SUBMIT: "shiftswap.submit",
  SHIFT_SWAP_APPROVE: "shiftswap.approve",

  LEAVE_APPLY: "leave.apply",
  /** Apply from the portal (AAL1): no biometric evidence, audited, still needs approval. */
  LEAVE_APPLY_PORTAL: "leave.apply.portal",
  /** Convert available leave days into a payout (AAL1 self-service, audited). */
  LEAVE_ENCASH: "leave.encash",
  LEAVE_CANCEL: "leave.cancel",
  /** Cancel a pending leave request from the HR portal (AAL1, audited). */
  LEAVE_CANCEL_PORTAL: "leave.cancel.portal",
  LEAVE_READ_SELF: "leave.read.self",
  LEAVE_READ_TEAM: "leave.read.team",
  LEAVE_APPROVE: "leave.approve",

  PAYSLIP_READ_SELF: "payslip.read.self",
  PAYROLL_READ: "payroll.read",
  PAYROLL_RUN: "payroll.run",
  PAYROLL_EXPORT: "payroll.export",

  EMPLOYEE_READ: "employee.read",
  EMPLOYEE_WRITE: "employee.write",
  /** Create/edit office locations and their geofence radius. */
  SITE_WRITE: "site.write",
  /** Configure attendance automation (auto punch-out). */
  ATTENDANCE_SETTINGS_WRITE: "attendance.settings.write",

  POLICY_READ: "policy.read",
  POLICY_WRITE: "policy.write",
  /** Manage shifts, rosters and the holiday calendar (AAL1 portal work). */
  ROSTER_WRITE: "roster.write",

  DEVICE_MANAGE: "device.manage",
  AUDIT_READ: "audit.read",
  REPORT_READ: "report.read",
} as const;

export type Permission = (typeof Permission)[keyof typeof Permission];

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(Permission);
