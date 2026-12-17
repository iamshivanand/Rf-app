import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import { type ManualAttendanceEmployee, ManualAttendanceForm } from "./manual-attendance";

interface TeamAttendanceItem {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  eventType: string;
  occurredAt: string;
  recordedAt: string;
  inGeofence: boolean | null;
  offlineVerified: boolean;
  hash: string;
  source: string;
  manualReason: string | null;
  recordedByName: string | null;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatStamp(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

const TYPE_STYLES: Record<string, string> = {
  IN: "bg-emerald-500/15 text-emerald-300",
  OUT: "bg-sky-500/15 text-sky-300",
  BREAK_START: "bg-amber-500/15 text-amber-300",
  BREAK_END: "bg-amber-500/15 text-amber-300",
};

/** Roles that may correct attendance from the portal. */
const HR_EDITOR_ROLES = ["hr_admin", "super_admin"];

export default async function TeamPage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await apiFetch("/auth/me", undefined, token);
  if (meResponse.status === 401) redirect("/login");
  const me = (await meResponse.json()) as { roles: string[] };
  const canEdit = me.roles.some((role) => HR_EDITOR_ROLES.includes(role));

  // Default to the last 7 UTC days; the API caps the range at 92 days.
  const to = isoDay(new Date());
  const from = isoDay(new Date(Date.now() - 6 * 86_400_000));

  const [response, employeesResponse] = await Promise.all([
    apiFetch(`/attendance/team?from=${from}&to=${to}&limit=500`, undefined, token),
    canEdit ? apiFetch("/employees", undefined, token) : null,
  ]);

  if (response.status === 401) redirect("/login");

  if (response.status === 403) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Team attendance</h1>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6">
          <h2 className="text-sm font-semibold text-amber-200">Not available for your role</h2>
          <p className="mt-1 text-sm text-amber-200/80">
            Reading team attendance needs a manager, HR or auditor role. If you are site-scoped
            (hr_exec), your account must also have a site assigned.
          </p>
        </div>
      </div>
    );
  }

  if (!response.ok) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Team attendance</h1>
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
          <h2 className="text-sm font-semibold text-rose-200">Could not load attendance</h2>
          <p className="mt-1 text-sm text-rose-200/80">The API returned {response.status}.</p>
        </div>
      </div>
    );
  }

  const events = (await response.json()) as TeamAttendanceItem[];
  const employeeRows = (employeesResponse?.ok ? await employeesResponse.json() : []) as Array<
    ManualAttendanceEmployee & { status: string }
  >;
  // Only active employees can be corrected; invited accounts have no punches yet.
  const employees: ManualAttendanceEmployee[] = employeeRows
    .filter((employee) => employee.status === "active")
    .map(({ id, fullName, employeeCode }) => ({ id, fullName, employeeCode }));

  const people = new Set(events.map((event) => event.employeeId)).size;
  const deviceEvents = events.filter((event) => event.source === "device");
  const inside = deviceEvents.filter((event) => event.inGeofence).length;
  const manualCount = events.filter((event) => event.source === "hr_manual").length;
  const compliance =
    deviceEvents.length === 0 ? 0 : Math.round((inside / deviceEvents.length) * 100);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Team attendance</h1>
        <p className="mt-1 text-sm text-slate-400">
          {from} → {to} (UTC) · scope is derived from your role: direct reports for managers, your
          site for hr_exec, the whole organisation for HR admin, regional director, auditor and
          super admin.
        </p>
      </div>

      {canEdit ? <ManualAttendanceForm employees={employees} /> : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <p className="text-xs uppercase tracking-wide text-slate-500">People</p>
          <p className="mt-2 text-2xl font-semibold">{people}</p>
          <p className="mt-1 text-xs text-slate-500">with events in this range</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <p className="text-xs uppercase tracking-wide text-slate-500">Events</p>
          <p className="mt-2 text-2xl font-semibold">{events.length}</p>
          <p className="mt-1 text-xs text-slate-500">
            {manualCount} manual correction{manualCount === 1 ? "" : "s"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <p className="text-xs uppercase tracking-wide text-slate-500">In geofence</p>
          <p className="mt-2 text-2xl font-semibold">{compliance}%</p>
          <p className="mt-1 text-xs text-slate-500">
            {inside} of {deviceEvents.length} device events
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Employee</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Occurred</th>
              <th className="px-4 py-3 font-medium">Geofence</th>
              <th className="px-4 py-3 font-medium">Hash</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 bg-slate-900/40">
            {events.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                  No attendance events in this range.
                </td>
              </tr>
            ) : (
              events.map((event) => (
                <tr key={event.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium">{event.employeeName}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{event.employeeCode}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-1 text-xs font-semibold ${
                        TYPE_STYLES[event.eventType] ?? "bg-slate-700 text-slate-300"
                      }`}
                    >
                      {event.eventType}
                    </span>
                    {event.source === "hr_manual" ? (
                      <p className="mt-1 max-w-xs text-xs text-amber-300/90">
                        Manual · {event.recordedByName ?? "HR"}: {event.manualReason}
                      </p>
                    ) : event.source === "auto_punch_out" ? (
                      <p className="mt-1 max-w-xs text-xs text-sky-300/90">
                        Auto punch-out at the office closing time
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-slate-300">{formatStamp(event.occurredAt)}</td>
                  <td className="px-4 py-3">
                    {event.source !== "device" ? (
                      <span className="text-slate-500">—</span>
                    ) : event.inGeofence ? (
                      <span className="text-emerald-400">inside</span>
                    ) : (
                      <span className="text-rose-400">outside</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <code className="text-xs text-slate-500">{event.hash.slice(0, 16)}…</code>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-slate-500">
        Times are UTC. Corrections are appended as new events; nothing in this table is edited in
        place. Payroll will read this same chain once period locking lands.
      </p>
    </div>
  );
}
