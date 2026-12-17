import Link from "next/link";
import { redirect } from "next/navigation";
import { apiFetch, fetchMe } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

interface AttendanceEvent {
  id: string;
  eventType: string;
  occurredAt: string;
  inGeofence: boolean | null;
  offlineVerified: boolean;
  hash: string;
  source: string;
  manualReason: string | null;
  recordedByName: string | null;
}

interface LeaveBalance {
  leaveTypeId: string;
  name: string;
  year: number;
  entitledDays: number;
  usedDays: number;
  pendingDays: number;
  availableDays: number;
}

function formatTime(value: string): string {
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

const SELF_SERVICE_ROLES = ["employee", "manager", "hr_exec", "hr_admin", "super_admin"];

export default async function DashboardPage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await fetchMe(token);
  if (meResponse.status === 401) redirect("/login");
  if (!meResponse.ok) throw new Error("Could not load profile");
  const me = await meResponse.json();

  const hasSelfService =
    me.employee !== null &&
    (me.roles as string[]).some((role) => SELF_SERVICE_ROLES.includes(role));

  const [attendanceResponse, balancesResponse] = hasSelfService
    ? await Promise.all([
        apiFetch("/attendance/me?limit=100", undefined, token),
        apiFetch("/leave/balances", undefined, token),
      ])
    : [null, null];

  const allEvents = (
    attendanceResponse?.ok ? await attendanceResponse.json() : []
  ) as AttendanceEvent[];
  const events = allEvents.slice(0, 6);
  const balances = (balancesResponse?.ok ? await balancesResponse.json() : []) as LeaveBalance[];

  const latest = events[0];
  const todayIso = new Date().toISOString().slice(0, 10);
  const latestIsToday = latest ? latest.occurredAt.slice(0, 10) === todayIso : false;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Welcome back, {me.employee?.fullName ?? me.user.email}
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          {me.employee?.employeeCode ?? "—"} · roles: {me.roles.join(", ")}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <p className="text-xs uppercase tracking-wide text-slate-500">
            {hasSelfService ? "Today" : "Role scope"}
          </p>
          <p className="mt-2 text-2xl font-semibold">
            {!hasSelfService
              ? "Oversight"
              : latestIsToday && latest
                ? latest.eventType
                : "Not punched"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {!hasSelfService
              ? "Use the navigation bar to open your organisation views."
              : latest
                ? `Last event: ${formatTime(latest.occurredAt)}`
                : "Punch from the mobile app"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <p className="text-xs uppercase tracking-wide text-slate-500">Portal assurance</p>
          <p className="mt-2 text-2xl font-semibold">AAL1</p>
          <p className="mt-1 text-xs text-slate-500">browser session (mobile actions use AAL2)</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <p className="text-xs uppercase tracking-wide text-slate-500">Events recorded</p>
          <p className="mt-2 text-2xl font-semibold">{hasSelfService ? allEvents.length : "—"}</p>
          <p className="mt-1 text-xs text-slate-500">hash-chained, tamper-evident</p>
        </div>
      </div>

      {hasSelfService ? (
        <>
          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-sm font-semibold">My leave balances</h2>
              <Link href="/leave" className="text-xs text-emerald-400 hover:text-emerald-300">
                Leave details →
              </Link>
            </div>
            {balances.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-900/50 px-5 py-6 text-center text-sm text-slate-500">
                No leave types configured yet.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {balances.map((balance) => {
                  const hasQuota = balance.entitledDays > 0;
                  return (
                    <div
                      key={balance.leaveTypeId}
                      className="rounded-xl border border-slate-800 bg-slate-900/50 p-4"
                    >
                      <p className="text-sm font-medium text-slate-200">{balance.name}</p>
                      <p className="mt-2 text-2xl font-semibold">
                        {hasQuota ? balance.availableDays : "—"}
                        {hasQuota ? (
                          <span className="ml-1 text-sm font-normal text-slate-500">
                            / {balance.entitledDays} days
                          </span>
                        ) : (
                          <span className="ml-2 text-sm font-normal text-slate-500">no cap</span>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        used {balance.usedDays} · pending {balance.pendingDays}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900/50">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
              <h2 className="text-sm font-semibold">Recent attendance</h2>
              <Link href="/attendance" className="text-xs text-emerald-400 hover:text-emerald-300">
                View all →
              </Link>
            </div>

            {events.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-500">
                No attendance events yet. Punch in from the mobile app.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800">
                {events.map((event) => (
                  <li key={event.id} className="flex items-center justify-between px-5 py-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`rounded-md px-2 py-1 text-xs font-semibold ${
                          TYPE_STYLES[event.eventType] ?? "bg-slate-700 text-slate-300"
                        }`}
                      >
                        {event.eventType}
                      </span>
                      <span className="text-sm text-slate-300">{formatTime(event.occurredAt)}</span>
                      {event.source === "hr_manual" ? (
                        <span
                          className="rounded bg-amber-500/10 px-2 py-0.5 text-xs text-amber-300"
                          title={`${event.recordedByName ?? "HR"}: ${event.manualReason ?? ""}`}
                        >
                          manual
                        </span>
                      ) : event.source === "auto_punch_out" ? (
                        <span className="rounded bg-sky-500/10 px-2 py-0.5 text-xs text-sky-300">
                          auto
                        </span>
                      ) : event.source === "regularisation" ? (
                        <span className="rounded bg-indigo-500/10 px-2 py-0.5 text-xs text-indigo-300">
                          regularisation
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      {event.inGeofence ? (
                        <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-emerald-400">
                          in geofence
                        </span>
                      ) : null}
                      <code className="hidden sm:inline">{event.hash.slice(0, 10)}</code>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}

      <p className="text-xs text-slate-500">
        Punching requires assurance level 2 and happens in the mobile app (fingerprint + selfie +
        location). Leave can be applied for here at AAL1, or in the app with the full proof.
      </p>
    </div>
  );
}
