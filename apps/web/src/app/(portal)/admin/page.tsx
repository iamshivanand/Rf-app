import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import { AdminClient, type AdminEmployee, type AdminSite } from "./admin-client";
import { AdminTabs } from "./admin-tabs";
import { type AttendanceSettingsView, OfficeSettings } from "./office-settings";
import type { AssignmentRow, HolidayRow, ShiftRow } from "./workforce-settings";
import { WorkforceSettings } from "./workforce-settings";

interface MeResponse {
  roles: string[];
  user: { id: string };
}

const ADMIN_ROLES = ["hr_admin", "super_admin"];

const STEPS = [
  {
    title: "HR creates the record",
    body: "Name, code, site and access level. No password is set.",
  },
  {
    title: "Employee activates",
    body: "In the app: invite code + a password only they know.",
  },
  {
    title: "Device key is registered",
    body: "Generated on their phone and bound to the account.",
  },
  {
    title: "Face is enrolled",
    body: "Captured on their phone; HR never sees or replaces it.",
  },
];

export default async function AdminPage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await apiFetch("/auth/me", undefined, token);
  if (meResponse.status === 401) redirect("/login");

  const me = (await meResponse.json()) as MeResponse;
  if (!me.roles.some((role) => ADMIN_ROLES.includes(role))) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
          <h1 className="text-lg font-semibold">Admin access required</h1>
          <p className="mt-1 text-sm text-slate-400">
            Only HR admins and super admins can create employees. Ask an administrator to grant you
            the hr_admin role.
          </p>
        </div>
      </div>
    );
  }

  const [
    employeesResponse,
    sitesResponse,
    settingsResponse,
    shiftsResponse,
    holidaysResponse,
    assignmentsResponse,
  ] = await Promise.all([
    apiFetch("/employees", undefined, token),
    apiFetch("/sites", undefined, token),
    apiFetch("/attendance/settings", undefined, token),
    apiFetch("/shifts", undefined, token),
    apiFetch("/holidays", undefined, token),
    apiFetch("/shift-assignments", undefined, token),
  ]);

  const employees = (employeesResponse.ok ? await employeesResponse.json() : []) as AdminEmployee[];
  const sites = (sitesResponse.ok ? await sitesResponse.json() : []) as AdminSite[];
  const shifts = (shiftsResponse.ok ? await shiftsResponse.json() : []) as ShiftRow[];
  const holidays = (holidaysResponse.ok ? await holidaysResponse.json() : []) as HolidayRow[];
  const assignments = (
    assignmentsResponse.ok ? await assignmentsResponse.json() : []
  ) as AssignmentRow[];
  const settings = (
    settingsResponse.ok
      ? await settingsResponse.json()
      : {
          enabled: false,
          time: "18:30",
          timeZone: "UTC",
          updatedAt: null,
          updatedByName: null,
        }
  ) as AttendanceSettingsView;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Onboarding</h1>
        <p className="mt-1 text-sm text-slate-400">
          Create the employee here, then hand them the one-time code. Everything that proves who
          they are is created on their own phone.
        </p>
      </div>

      <AdminTabs
        employeesCount={employees.length}
        sitesCount={sites.length}
        employeesPanel={
          <div className="space-y-8">
            <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((step, index) => (
                <li
                  key={step.title}
                  className="rounded-xl border border-slate-800 bg-slate-900/40 p-4"
                >
                  <span className="text-xs font-semibold text-emerald-400">Step {index + 1}</span>
                  <p className="mt-1 text-sm font-medium text-slate-200">{step.title}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{step.body}</p>
                </li>
              ))}
            </ol>

            {!employeesResponse.ok ? (
              <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-200">
                Could not load employees. The API may be unavailable.
              </p>
            ) : (
              <AdminClient employees={employees} sites={sites} currentUserId={me.user.id} />
            )}
          </div>
        }
        locationsPanel={
          <OfficeSettings
            sites={sites}
            settings={settings}
            canRun={me.roles.includes("super_admin")}
            section="locations"
          />
        }
        workforcePanel={
          <div className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold tracking-tight">Workforce rules</h2>
              <p className="text-sm text-slate-400">
                Shift patterns, the holiday calendar and roster assignments. These feed the daily
                status engine behind the command center, the statutory register and payroll.
              </p>
            </div>
            <WorkforceSettings
              shifts={shifts}
              holidays={holidays}
              assignments={assignments}
              people={employees
                .filter((e: { status?: string }) => e.status !== "suspended")
                .map(
                  ({
                    id,
                    fullName,
                    employeeCode,
                  }: {
                    id: string;
                    fullName: string;
                    employeeCode: string;
                  }) => ({
                    id,
                    fullName,
                    employeeCode,
                  }),
                )}
            />
          </div>
        }
        automationPanel={
          <OfficeSettings
            sites={sites}
            settings={settings}
            canRun={me.roles.includes("super_admin")}
            section="automation"
          />
        }
      />
    </div>
  );
}
