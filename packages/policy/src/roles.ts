import { Permission } from "./permissions.js";

export const Role = {
  EMPLOYEE: "employee",
  MANAGER: "manager",
  HR_EXEC: "hr_exec",
  HR_ADMIN: "hr_admin",
  REGIONAL_DIRECTOR: "regional_director",
  PAYROLL: "payroll",
  AUDITOR: "auditor",
  SUPER_ADMIN: "super_admin",
} as const;

export type Role = (typeof Role)[keyof typeof Role];

const EMPLOYEE_PERMS: readonly Permission[] = [
  Permission.APP_BROWSE,
  Permission.PROFILE_READ_SELF,
  Permission.PROFILE_WRITE_SELF,
  Permission.ATTENDANCE_PUNCH,
  Permission.ATTENDANCE_READ_SELF,
  Permission.REGULARISATION_SUBMIT,
  Permission.SHIFT_SWAP_SUBMIT,
  Permission.LEAVE_APPLY,
  Permission.LEAVE_APPLY_PORTAL,
  Permission.LEAVE_ENCASH,
  Permission.LEAVE_CANCEL,
  Permission.LEAVE_CANCEL_PORTAL,
  Permission.LEAVE_READ_SELF,
  Permission.PAYSLIP_READ_SELF,
];

const MANAGER_PERMS: readonly Permission[] = [
  ...EMPLOYEE_PERMS,
  Permission.ATTENDANCE_READ_TEAM,
  Permission.LEAVE_READ_TEAM,
  Permission.LEAVE_APPROVE,
  Permission.REGULARISATION_APPROVE,
  Permission.SHIFT_SWAP_APPROVE,
  Permission.REPORT_READ,
];

const HR_EXEC_PERMS: readonly Permission[] = [
  ...MANAGER_PERMS,
  Permission.ATTENDANCE_READ_SITE,
  Permission.ATTENDANCE_READ_COMMAND,
  Permission.EMPLOYEE_READ,
];

const HR_ADMIN_PERMS: readonly Permission[] = [
  ...HR_EXEC_PERMS,
  Permission.ATTENDANCE_READ_ORG,
  Permission.ATTENDANCE_EDIT,
  Permission.EMPLOYEE_WRITE,
  Permission.SITE_WRITE,
  Permission.ATTENDANCE_SETTINGS_WRITE,
  Permission.POLICY_READ,
  Permission.POLICY_WRITE,
  Permission.ROSTER_WRITE,
  Permission.DEVICE_MANAGE,
];

/**
 * Regional Director (spec B5): read-only oversight across the organisation —
 * dashboards, rosters, leave queues and reports — with no write authority.
 */
const REGIONAL_DIRECTOR_PERMS: readonly Permission[] = [
  Permission.APP_BROWSE,
  Permission.PROFILE_READ_SELF,
  Permission.ATTENDANCE_READ_TEAM,
  Permission.ATTENDANCE_READ_ORG,
  Permission.ATTENDANCE_READ_COMMAND,
  Permission.ATTENDANCE_READ_SITE,
  Permission.LEAVE_READ_TEAM,
  Permission.EMPLOYEE_READ,
  Permission.POLICY_READ,
  Permission.REPORT_READ,
];

const PAYROLL_PERMS: readonly Permission[] = [
  Permission.APP_BROWSE,
  Permission.PROFILE_READ_SELF,
  Permission.ATTENDANCE_READ_ORG,
  Permission.ATTENDANCE_READ_COMMAND,
  Permission.EMPLOYEE_READ,
  Permission.PAYSLIP_READ_SELF,
  Permission.PAYROLL_READ,
  Permission.PAYROLL_RUN,
  Permission.PAYROLL_EXPORT,
  Permission.REPORT_READ,
];

const AUDITOR_PERMS: readonly Permission[] = [
  Permission.APP_BROWSE,
  Permission.ATTENDANCE_READ_TEAM,
  Permission.ATTENDANCE_READ_ORG,
  Permission.ATTENDANCE_READ_COMMAND,
  Permission.LEAVE_READ_TEAM,
  Permission.EMPLOYEE_READ,
  Permission.POLICY_READ,
  Permission.AUDIT_READ,
  Permission.REPORT_READ,
];

const SUPER_ADMIN_PERMS: readonly Permission[] = Object.values(Permission);

/**
 * Additive role → permission matrix. A user's effective permissions are the
 * union across every role they hold.
 */
export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  [Role.EMPLOYEE]: EMPLOYEE_PERMS,
  [Role.MANAGER]: MANAGER_PERMS,
  [Role.HR_EXEC]: HR_EXEC_PERMS,
  [Role.HR_ADMIN]: HR_ADMIN_PERMS,
  [Role.REGIONAL_DIRECTOR]: REGIONAL_DIRECTOR_PERMS,
  [Role.PAYROLL]: PAYROLL_PERMS,
  [Role.AUDITOR]: AUDITOR_PERMS,
  [Role.SUPER_ADMIN]: SUPER_ADMIN_PERMS,
};

const ROLE_VALUES: ReadonlySet<string> = new Set(Object.values(Role));

export function isRole(value: string): value is Role {
  return ROLE_VALUES.has(value);
}
