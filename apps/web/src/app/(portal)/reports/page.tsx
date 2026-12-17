import Link from "next/link";
import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

interface RegisterRow {
  date: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  siteId: string | null;
  siteName: string | null;
  shiftName: string | null;
  status: string;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  late: boolean;
  lateMinutes: number;
  earlyExit: boolean;
  overtimeMinutes: number;
  leaveDays: number;
  holidayName: string | null;
}

interface RegisterView {
  from: string;
  to: string;
  timeZone: string;
  rows: RegisterRow[];
}

const REPORT_ROLES = [
  "manager",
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

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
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

function shiftDate(date: string, days: number): string {
  const [year = "1970", month = "1", day = "1"] = date.split("-");
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + days))
    .toISOString()
    .slice(0, 10);
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await apiFetch("/auth/me", undefined, token);
  if (meResponse.status === 401) redirect("/login");
  const me = (await meResponse.json()) as { roles: string[] };

  if (!me.roles.some((role) => REPORT_ROLES.includes(role))) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-amber-500/30 bg-amber-500/10 p-6">
        <h1 className="text-lg font-semibold text-amber-200">Not available for your role</h1>
        <p className="mt-1 text-sm text-amber-200/80">
          The statutory register is for managers, HR, payroll and auditors.
        </p>
      </div>
    );
  }

  const params = await searchParams;
  const to = params.to ?? isoDay(new Date());
  const from = params.from ?? isoDay(new Date(Date.now() - 29 * 86_400_000));
  const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

  const response = await apiFetch(`/attendance/register?${query}`, undefined, token);
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { message?: string };
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
        <h1 className="text-lg font-semibold text-rose-200">Register unavailable</h1>
        <p className="mt-1 text-sm text-rose-200/80">
          {data.message ?? `The API returned ${response.status}.`}
        </p>
      </div>
    );
  }

  const view = (await response.json()) as RegisterView;
  const present = view.rows.filter((row) => row.status === "present").length;
  const absent = view.rows.filter((row) => row.status === "absent").length;
  const onLeave = view.rows.filter((row) => row.status === "on_leave").length;
  const late = view.rows.filter((row) => row.late).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Statutory register</h1>
          <p className="mt-1 text-sm text-slate-400">
            Generic attendance register from {view.from} to {view.to} ({view.timeZone}). One row per
            employee per day, computed by the same engine as the command center and payroll.
          </p>
        </div>
        <a
          href={`/api/reports/register?${query}`}
          className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
        >
          Download CSV
        </a>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          href={`/reports?from=${shiftDate(from, -30)}&to=${shiftDate(to, -30)}`}
          className="rounded-md border border-slate-700 px-3 py-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
        >
          ← Previous 30 days
        </Link>
        <Link
          href="/reports"
          className="rounded-md border border-slate-700 px-3 py-1.5 text-slate-300 hover:border-slate-500 hover:text-white"
        >
          Last 30 days
        </Link>
        <span className="text-xs text-slate-500">
          {view.rows.length} rows · {present} present · {absent} absent · {onLeave} on leave ·{" "}
          {late} late
        </span>
      </div>

      <div className="max-h-[32rem] overflow-auto rounded-xl border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Employee</th>
              <th className="px-4 py-3 font-medium">Site</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">In</th>
              <th className="px-4 py-3 font-medium">Out</th>
              <th className="px-4 py-3 font-medium">Worked</th>
              <th className="px-4 py-3 font-medium">Flags</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {view.rows.map((row) => (
              <tr key={`${row.employeeId}-${row.date}`} className="hover:bg-slate-900/40">
                <td className="px-4 py-3 text-slate-300">{row.date}</td>
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-200">{row.employeeName}</p>
                  <p className="text-xs text-slate-500">{row.employeeCode}</p>
                </td>
                <td className="px-4 py-3 text-slate-400">{row.siteName ?? "—"}</td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-md px-2 py-1 text-xs font-semibold ${
                      STATUS_STYLES[row.status] ?? "bg-slate-700 text-slate-300"
                    }`}
                  >
                    {row.status.replaceAll("_", " ")}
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
                        early
                      </span>
                    ) : null}
                    {row.overtimeMinutes > 0 ? (
                      <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-300">
                        OT {row.overtimeMinutes}m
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
                  No rows in this range.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
