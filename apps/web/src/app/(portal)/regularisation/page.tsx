import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import { RegularisationDecisionForm } from "./decision-form";

interface RegularisationRequest {
  id: string;
  employeeCode?: string;
  employeeName?: string;
  workDate: string;
  inTime: string | null;
  outTime: string | null;
  reason: string;
  status: string;
  channel: string;
  appliedAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  canCancel: boolean;
  canDecide: boolean;
}

/** Roles holding regularisation.submit (payroll and auditors do not). */
const VIEWER_ROLES = ["employee", "manager", "hr_exec", "hr_admin", "super_admin"];
/** Roles holding regularisation.approve. */
const APPROVER_ROLES = ["manager", "hr_exec", "hr_admin", "super_admin"];

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-300",
  approved: "bg-emerald-500/15 text-emerald-300",
  rejected: "bg-rose-500/15 text-rose-300",
  cancelled: "bg-slate-700 text-slate-300",
};

function formatStamp(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatWindow(request: RegularisationRequest): string {
  if (request.inTime && request.outTime) return `${request.inTime} – ${request.outTime}`;
  return request.inTime ? `IN from ${request.inTime}` : `OUT from ${request.outTime}`;
}

export default async function RegularisationPage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await apiFetch("/auth/me", undefined, token);
  if (meResponse.status === 401) redirect("/login");
  const me = (await meResponse.json()) as { roles: string[] };

  if (!me.roles.some((role) => VIEWER_ROLES.includes(role))) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-amber-500/30 bg-amber-500/10 p-6">
        <h1 className="text-lg font-semibold text-amber-200">Not available for your role</h1>
        <p className="mt-1 text-sm text-amber-200/80">
          Corrections are for employees, managers and HR.
        </p>
      </div>
    );
  }

  const canApprove = me.roles.some((role) => APPROVER_ROLES.includes(role));
  const [mineResponse, pendingResponse] = await Promise.all([
    apiFetch("/attendance/regularisations/me?limit=100", undefined, token),
    canApprove ? apiFetch("/attendance/regularisations/pending", undefined, token) : null,
  ]);

  const mine = (mineResponse.ok ? await mineResponse.json() : []) as RegularisationRequest[];
  const pending = (
    pendingResponse?.ok ? await pendingResponse.json() : []
  ) as RegularisationRequest[];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Attendance corrections</h1>
        <p className="mt-1 text-sm text-slate-400">
          Missed punches are fixed here, not by editing history. Employees submit from the mobile
          app with fingerprint, selfie and location (AAL2); a manager or HR approves, and approved
          corrections are appended to the attendance ledger like any other punch.
        </p>
      </div>

      {canApprove ? (
        <section className="overflow-hidden rounded-xl border border-slate-800">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-3">
            <h2 className="text-sm font-semibold">Awaiting decision</h2>
            <span className="text-xs text-slate-500">{pending.length}</span>
          </div>
          <ul className="divide-y divide-slate-800">
            {pending.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-slate-500">
                Nothing is waiting for a decision.
              </li>
            ) : (
              pending.map((request) => (
                <li
                  key={request.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-200">
                      {request.employeeName ?? "Employee"}
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        {request.employeeCode ?? ""}
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {request.workDate} · {formatWindow(request)} · {request.reason}
                    </p>
                  </div>
                  {request.canDecide ? (
                    <RegularisationDecisionForm requestId={request.id} />
                  ) : (
                    <span className="text-xs text-slate-500">Outside your team</span>
                  )}
                </li>
              ))
            )}
          </ul>
        </section>
      ) : null}

      <section className="overflow-hidden rounded-xl border border-slate-800">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-3">
          <h2 className="text-sm font-semibold">My requests</h2>
          <span className="text-xs text-slate-500">{mine.length}</span>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900/70 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-5 py-3 font-medium">Date</th>
              <th className="px-5 py-3 font-medium">Corrected times</th>
              <th className="px-5 py-3 font-medium">Reason</th>
              <th className="px-5 py-3 font-medium">Applied</th>
              <th className="px-5 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 bg-slate-900/40">
            {mine.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-slate-500">
                  No corrections requested. Use the mobile app to submit a missed punch.
                </td>
              </tr>
            ) : (
              mine.map((request) => (
                <tr key={request.id}>
                  <td className="px-5 py-3 text-slate-300">{request.workDate}</td>
                  <td className="px-5 py-3 text-slate-300">{formatWindow(request)}</td>
                  <td className="px-5 py-3 max-w-xs truncate text-slate-400">{request.reason}</td>
                  <td className="px-5 py-3 text-slate-400">{formatStamp(request.appliedAt)}</td>
                  <td className="px-5 py-3">
                    <span
                      className={`rounded-md px-2 py-1 text-xs font-semibold ${
                        STATUS_STYLES[request.status] ?? "bg-slate-700 text-slate-300"
                      }`}
                    >
                      {request.status}
                    </span>
                    {request.decisionNote ? (
                      <p className="mt-1 max-w-xs text-xs text-slate-500">{request.decisionNote}</p>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <p className="text-xs text-slate-500">
        Corrections never overwrite events. Approval appends new IN/OUT events with source=
        regularisation, the approver and the note in the audit log.
      </p>
    </div>
  );
}
