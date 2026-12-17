import Link from "next/link";
import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import { AutoRefresh } from "./auto-refresh";

interface Counts {
  total: number;
  present: number;
  late: number;
  halfDay: number;
  onLeave: number;
  absent: number;
  holiday: number;
  weekOff: number;
  inProgress: number;
  unscheduled: number;
}

interface Row {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  siteName: string | null;
  shiftName: string | null;
  status: string;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  late: boolean;
  lateMinutes: number;
  earlyExit: boolean;
  earlyExitMinutes: number;
  overtimeMinutes: number;
  missingOut: boolean;
  leaveDays: number;
  holidayName: string | null;
}

interface SiteGroup {
  siteId: string | null;
  siteName: string;
  counts: Counts;
}

interface CommandCenter {
  date: string;
  timeZone: string;
  generatedAt: string;
  counts: Counts;
  sites: SiteGroup[];
  rows: Row[];
}

const VIEW_ROLES = [
  "hr_exec",
  "hr_admin",
  "regional_director",
  "payroll",
  "auditor",
  "super_admin",
];

const STATUS_STYLES: Record<string, string> = {
  present: "bg-emerald-500/15 text-emerald-300",
  half_day: "bg-amber-500/15 text-amber-300",
  absent: "bg-rose-500/15 text-rose-300",
  on_leave: "bg-sky-500/15 text-sky-300",
  holiday: "bg-violet-500/15 text-violet-300",
  week_off: "bg-slate-700 text-slate-300",
  in_progress: "bg-cyan-500/15 text-cyan-300",
  unscheduled: "bg-slate-800 text-slate-400",
};

function statusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

function shiftDate(date: string, days: number): string {
  const [year = "1970", month = "1", day = "1"] = date.split("-");
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + days))
    .toISOString()
    .slice(0, 10);
}

function formatClock(value: string | null, timeZone: string): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatMinutes(minutes: number): string {
  if (minutes <= 0) return "—";
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "emerald" | "amber" | "sky" | "rose" | "slate" | "cyan";
}) {
  const tones = {
    emerald: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
    amber: "border-amber-500/25 bg-amber-500/10 text-amber-300",
    sky: "border-sky-500/25 bg-sky-500/10 text-sky-300",
    rose: "border-rose-500/25 bg-rose-500/10 text-rose-300",
    slate: "border-slate-700 bg-slate-900/60 text-slate-300",
    cyan: "border-cyan-500/25 bg-cyan-500/10 text-cyan-300",
  } as const;

  return (
    <div className={`rounded-xl border p-4 ${tones[tone]}`}>
      <p className="text-xs font-medium uppercase tracking-wide opacity-80">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </div>
  );
}

export default async function CommandCenterPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await apiFetch("/auth/me", undefined, token);
  if (meResponse.status === 401) redirect("/login");
  const me = (await meResponse.json()) as { roles: string[] };

  if (!me.roles.some((role) => VIEW_ROLES.includes(role))) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-amber-500/30 bg-amber-500/10 p-6">
        <h1 className="text-lg font-semibold text-amber-200">Not available for your role</h1>
        <p className="mt-1 text-sm text-amber-200/80">
          The command center is for HR, payroll, auditors and super admins.
        </p>
      </div>
    );
  }

  const { date } = await searchParams;
  const query = date ? `?date=${encodeURIComponent(date)}` : "";
  const response = await apiFetch(`/attendance/command-center${query}`, undefined, token);

  if (!response.ok) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
        <h1 className="text-lg font-semibold text-rose-200">Command center unavailable</h1>
        <p className="mt-1 text-sm text-rose-200/80">
          The API could not compute the daily roll-up. Check the API logs and try again.
        </p>
      </div>
    );
  }

  const view = (await response.json()) as CommandCenter;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Command center</h1>
          <p className="mt-1 text-sm text-slate-400">
            Daily attendance for {view.date} in {view.timeZone}. Computed from the same rules as
            payroll.
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <AutoRefresh defaultEnabled={!date} />
          <Link
            href={`/command-center?date=${shiftDate(view.date, -1)}`}
            className="rounded-md border border-slate-700 px-3 py-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
          >
            ← Previous
          </Link>
          <Link
            href="/command-center"
            className="rounded-md border border-slate-700 px-3 py-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
          >
            Today
          </Link>
          <Link
            href={`/command-center?date=${shiftDate(view.date, 1)}`}
            className="rounded-md border border-slate-700 px-3 py-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
          >
            Next →
          </Link>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Present" value={view.counts.present} tone="emerald" />
        <Stat label="Late" value={view.counts.late} tone="amber" />
        <Stat label="On leave" value={view.counts.onLeave} tone="sky" />
        <Stat label="Absent" value={view.counts.absent} tone="rose" />
        <Stat label="Half day" value={view.counts.halfDay} tone="slate" />
        <Stat label="In progress" value={view.counts.inProgress} tone="cyan" />
      </div>

      {view.sites.length > 1 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {view.sites.map((site) => (
            <div
              key={site.siteId ?? "unassigned"}
              className="rounded-xl border border-slate-800 bg-slate-900/40 p-4"
            >
              <p className="text-sm font-medium text-slate-200">{site.siteName}</p>
              <p className="mt-1 text-xs text-slate-500">
                {site.counts.total} people · {site.counts.present} present · {site.counts.absent}{" "}
                absent · {site.counts.onLeave} on leave
              </p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Employee</th>
              <th className="px-4 py-3 font-medium">Site</th>
              <th className="px-4 py-3 font-medium">Shift</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">In</th>
              <th className="px-4 py-3 font-medium">Out</th>
              <th className="px-4 py-3 font-medium">Worked</th>
              <th className="px-4 py-3 font-medium">Flags</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {view.rows.map((row) => (
              <tr key={row.employeeId} className="hover:bg-slate-900/40">
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-200">{row.employeeName}</p>
                  <p className="text-xs text-slate-500">{row.employeeCode}</p>
                </td>
                <td className="px-4 py-3 text-slate-400">{row.siteName ?? "—"}</td>
                <td className="px-4 py-3 text-slate-400">{row.shiftName ?? "—"}</td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-md px-2 py-1 text-xs font-semibold ${
                      STATUS_STYLES[row.status] ?? "bg-slate-700 text-slate-300"
                    }`}
                  >
                    {statusLabel(row.status)}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-300">
                  {formatClock(row.firstIn, view.timeZone)}
                </td>
                <td className="px-4 py-3 text-slate-300">
                  {formatClock(row.lastOut, view.timeZone)}
                </td>
                <td className="px-4 py-3 text-slate-300">{formatMinutes(row.workedMinutes)}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1 text-[11px]">
                    {row.late ? (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                        late {row.lateMinutes}m
                      </span>
                    ) : null}
                    {row.earlyExit ? (
                      <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-orange-300">
                        early {row.earlyExitMinutes}m
                      </span>
                    ) : null}
                    {row.overtimeMinutes > 0 ? (
                      <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-300">
                        OT {row.overtimeMinutes}m
                      </span>
                    ) : null}
                    {row.missingOut ? (
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                        no out
                      </span>
                    ) : null}
                    {row.leaveDays > 0 ? (
                      <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                        leave {row.leaveDays}d
                      </span>
                    ) : null}
                    {row.holidayName ? (
                      <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-300">
                        {row.holidayName}
                      </span>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {view.rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                  No active employees in scope.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-slate-600">
        Generated{" "}
        {new Intl.DateTimeFormat("en-IN", {
          timeZone: view.timeZone,
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(view.generatedAt))}{" "}
        ({view.timeZone}). Holiday and week-off people appear in the roll-up but are not counted as
        absent.
      </p>
    </div>
  );
}
