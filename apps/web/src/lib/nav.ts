export interface MeResponse {
  user: { id: string; email: string; tenantId: string };
  roles: string[];
  employee: { id: string; employeeCode: string; fullName: string; siteId: string | null } | null;
}

export interface NavItem {
  href: string;
  label: string;
  roles?: string[];
  soon?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard" },
  {
    href: "/command-center",
    label: "Command center",
    roles: ["hr_exec", "hr_admin", "payroll", "auditor", "super_admin"],
  },
  { href: "/attendance", label: "My attendance" },
  {
    href: "/regularisation",
    label: "Corrections",
    roles: ["employee", "manager", "hr_exec", "hr_admin", "super_admin"],
  },
  {
    href: "/team",
    label: "Team",
    roles: ["manager", "hr_exec", "hr_admin", "auditor", "super_admin"],
  },
  { href: "/leave", label: "Leave" },
  {
    href: "/reports",
    label: "Register",
    roles: ["manager", "hr_exec", "hr_admin", "payroll", "auditor", "super_admin"],
  },
  {
    href: "/payroll",
    label: "Payroll",
    roles: ["payroll", "super_admin"],
  },
  {
    href: "/admin",
    label: "Admin",
    roles: ["hr_admin", "super_admin"],
  },
  {
    href: "/audit",
    label: "Audit log",
    roles: ["auditor", "super_admin"],
  },
];

export function visibleNav(roles: string[]): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.roles || item.roles.some((role) => roles.includes(role)));
}
