export interface MeResponse {
  user: { id: string; email: string; tenantId: string };
  roles: string[];
  employee: { id: string; employeeCode: string; fullName: string; siteId: string | null } | null;
}

export interface NavItem {
  href: string;
  label: string;
  roles?: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/**
 * Portal navigation.
 *
 * Links are grouped by what the user is trying to do rather than by internal
 * feature name, so the header stays to four controls. Groups with a single
 * visible link render as a plain link; the rest open a small menu.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Overview",
    items: [{ href: "/dashboard", label: "Dashboard" }],
  },
  {
    label: "My work",
    items: [
      {
        href: "/attendance",
        label: "My attendance",
        roles: ["employee", "manager", "hr_exec", "hr_admin", "super_admin"],
      },
      {
        href: "/leave",
        label: "Leave",
        roles: [
          "employee",
          "manager",
          "hr_exec",
          "hr_admin",
          "regional_director",
          "auditor",
          "super_admin",
        ],
      },
      {
        href: "/regularisation",
        label: "Attendance fixes",
        roles: ["employee", "manager", "hr_exec", "hr_admin", "super_admin"],
      },
      {
        href: "/payslips",
        label: "Payslips",
        roles: ["employee", "manager", "hr_exec", "hr_admin", "super_admin"],
      },
      {
        href: "/shift-swaps",
        label: "Shift swaps",
        roles: [
          "employee",
          "manager",
          "hr_exec",
          "hr_admin",
          "regional_director",
          "auditor",
          "super_admin",
        ],
      },
    ],
  },
  {
    label: "Team",
    items: [
      {
        href: "/team",
        label: "Team attendance",
        roles: ["manager", "hr_exec", "hr_admin", "regional_director", "auditor", "super_admin"],
      },
      {
        href: "/reports",
        label: "Attendance register",
        roles: [
          "manager",
          "hr_exec",
          "hr_admin",
          "regional_director",
          "payroll",
          "auditor",
          "super_admin",
        ],
      },
    ],
  },
  {
    label: "Organisation",
    items: [
      {
        href: "/command-center",
        label: "Daily overview",
        roles: ["hr_exec", "hr_admin", "regional_director", "payroll", "auditor", "super_admin"],
      },
      {
        href: "/payroll",
        label: "Payroll",
        roles: ["payroll", "super_admin"],
      },
      {
        href: "/admin",
        label: "Onboarding & rules",
        roles: ["hr_admin", "super_admin"],
      },
      {
        href: "/audit",
        label: "Activity log",
        roles: ["auditor", "super_admin"],
      },
    ],
  },
];

/** Groups with their role-hidden links removed, and empty groups dropped. */
export function visibleNav(roles: string[]): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => !item.roles || item.roles.some((role) => roles.includes(role)),
    ),
  })).filter((group) => group.items.length > 0);
}
