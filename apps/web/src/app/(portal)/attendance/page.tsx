import { redirect } from "next/navigation";
import { apiFetch, fetchMe } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

interface AttendanceEvent {
  id: string;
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

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(value));
}

export default async function AttendancePage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await fetchMe(token);
  if (meResponse.status === 401) redirect("/login");
  if (!meResponse.ok) throw new Error("Could not load profile");
  const me = (await meResponse.json()) as { roles: string[]; employee: unknown };
  const canReadSelf =
    me.employee !== null &&
    me.roles.some((r) => ["employee", "manager", "hr_exec", "hr_admin", "super_admin"].includes(r));

  if (!canReadSelf) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-400">
        Personal attendance history is only available for employee accounts. Use Team attendance or
        Attendance register for oversight.
      </div>
    );
  }

  const response = await apiFetch("/attendance/me?limit=100", undefined, token);
  if (response.status === 401) redirect("/login");

  const events = (response.ok ? await response.json() : []) as AttendanceEvent[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My attendance</h1>
        <p className="mt-1 text-sm text-slate-400">
          Immutable, hash-chained events. Corrections are appended, never edited.
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Occurred</th>
              <th className="px-4 py-3 font-medium">Recorded</th>
              <th className="px-4 py-3 font-medium">Geofence</th>
              <th className="px-4 py-3 font-medium">Hash</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 bg-slate-900/40">
            {events.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                  No events yet.
                </td>
              </tr>
            ) : (
              events.map((event) => (
                <tr key={event.id}>
                  <td className="px-4 py-3">
                    <span className="font-medium">{event.eventType}</span>
                    {event.source === "hr_manual" ? (
                      <p className="mt-1 max-w-xs text-xs text-amber-300/90">
                        Manual correction by {event.recordedByName ?? "HR"}: {event.manualReason}
                      </p>
                    ) : event.source === "auto_punch_out" ? (
                      <p className="mt-1 max-w-xs text-xs text-sky-300/90">
                        Auto punch-out at the office closing time
                      </p>
                    ) : event.source === "regularisation" ? (
                      <p className="mt-1 max-w-xs text-xs text-indigo-300/90">
                        {event.manualReason ?? "Approved attendance regularisation"}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-slate-300">{formatTime(event.occurredAt)}</td>
                  <td className="px-4 py-3 text-slate-400">{formatTime(event.recordedAt)}</td>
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
    </div>
  );
}
