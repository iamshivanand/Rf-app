import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import { ApplyLeaveForm, type PortalLeaveType } from "./apply-form";
import { DecisionForm } from "./decision-form";

interface MeResponse {
  roles: string[];
  employee: { employeeCode: string; fullName: string } | null;
}

interface LeaveBalance {
  leaveTypeId: string;
  code: string;
  name: string;
  year: number;
  entitledDays: number;
  usedDays: number;
  pendingDays: number;
  availableDays: number;
}

interface LeaveRequest {
  id: string;
  typeName: string;
  employeeCode?: string;
  employeeName?: string;
  fromDate: string;
  toDate: string;
  halfDay: boolean;
  days: number;
  reason: string;
  status: string;
  channel: string;
  approvalStage: "manager" | "hr" | "done";
  appliedAt: string;
  managerNote: string | null;
  decisionNote: string | null;
  canCancel: boolean;
  canDecide: boolean;
}

const TEAM_READER_ROLES = ["manager", "hr_exec", "hr_admin", "super_admin", "auditor"];
/** Roles with the LEAVE_APPROVE permission; auditors can read but not decide. */
const APPROVER_ROLES = ["manager", "hr_exec", "hr_admin", "super_admin"];
/** Roles with LEAVE_APPLY_PORTAL, the AAL1 browser path. */
const APPLICANT_ROLES = ["employee", "manager", "hr_exec", "hr_admin", "super_admin"];

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-300",
  approved: "bg-emerald-500/15 text-emerald-300",
  rejected: "bg-rose-500/15 text-rose-300",
  cancelled: "bg-slate-700 text-slate-300",
};

const STAGE_LABELS: Record<string, string> = {
  manager: "Waiting for manager",
  hr: "Waiting for HR",
  done: "",
};

function formatRange(request: LeaveRequest): string {
  if (request.fromDate === request.toDate) {
    return `${request.fromDate}${request.halfDay ? " · half day" : ""}`;
  }
  return `${request.fromDate} â†’ ${request.toDate}`;
}

function formatStamp(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={`rounded-md px-2 py-1 text-xs font-semibold ${
        STATUS_STYLES[status] ?? "bg-slate-700 text-slate-300"
      }`}
    >
      {status}
    </span>
  );
}

export default async function LeavePage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const [meResponse, balancesResponse, mineResponse, typesResponse] = await Promise.all([
    apiFetch("/auth/me", undefined, token),
    apiFetch("/leave/balances", undefined, token),
    apiFetch("/leave/me?limit=100", undefined, token),
    apiFetch("/leave/types", undefined, token),
  ]);

  if (meResponse.status === 401) redirect("/login");

  const me = (await meResponse.json()) as MeResponse;
  const canReadTeam = me.roles.some((role) => TEAM_READER_ROLES.includes(role));
  const canDecide = me.roles.some((role) => APPROVER_ROLES.includes(role));
  const canApply = me.employee !== null && me.roles.some((role) => APPLICANT_ROLES.includes(role));

  const balances = (balancesResponse.ok ? await balancesResponse.json() : []) as LeaveBalance[];
  const mine = (mineResponse.ok ? await mineResponse.json() : []) as LeaveRequest[];
  const types = (typesResponse.ok ? await typesResponse.json() : []) as PortalLeaveType[];

  const pendingResponse = canReadTeam ? await apiFetch("/leave/pending", undefined, token) : null;
  const pending = (pendingResponse?.ok ? await pendingResponse.json() : []) as LeaveRequest[];

  const year = balances[0]?.year ?? new Date().getUTCFullYear();

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Leave</h1>
        <p className="mt-1 text-sm text-slate-400">
          Apply for leave below and track it here.{" "}
          {canDecide
            ? "Requests awaiting your decision can be approved or rejected with a note."
            : "Portal requests are recorded at AAL1 with your account; the mobile app adds the fingerprint, selfie and location check."}
        </p>
      </div>

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">Balances</h2>
          <span className="text-xs text-slate-500">{year}</span>
        </div>
        {balances.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-slate-900/50 px-5 py-8 text-center text-sm text-slate-500">
            No leave types are configured for your organisation.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {balances.map((balance) => {
              const hasQuota = balance.entitledDays > 0;
              return (
                <div
                  key={balance.leaveTypeId}
                  className="rounded-xl border border-slate-800 bg-slate-900/50 p-4"
                >
                  <p className="text-sm font-medium text-slate-200">{balance.name}</p>
                  <p className="mt-2 text-2xl font-semibold">
                    {hasQuota ? balance.availableDays : "â€”"}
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

      {canApply ? <ApplyLeaveForm types={types} balances={balances} /> : null}

      <section className="overflow-hidden rounded-xl border border-slate-800">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-3">
          <h2 className="text-sm font-semibold">My requests</h2>
          <span className="text-xs text-slate-500">{mine.length}</span>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900/70 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-5 py-3 font-medium">Type</th>
              <th className="px-5 py-3 font-medium">Dates</th>
              <th className="px-5 py-3 font-medium">Days</th>
              <th className="px-5 py-3 font-medium">Applied</th>
              <th className="px-5 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 bg-slate-900/40">
            {mine.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-slate-500">
                  No leave requests yet. Apply above or in the mobile app.
                </td>
              </tr>
            ) : (
              mine.map((request) => (
                <tr key={request.id}>
                  <td className="px-5 py-3">
                    <p className="font-medium">{request.typeName}</p>
                    <p className="mt-0.5 max-w-xs truncate text-xs text-slate-500">
                      {request.reason}
                    </p>
                  </td>
                  <td className="px-5 py-3 text-slate-300">{formatRange(request)}</td>
                  <td className="px-5 py-3 text-slate-300">{request.days}</td>
                  <td className="px-5 py-3 text-slate-400">{formatStamp(request.appliedAt)}</td>
                  <td className="px-5 py-3">
                    <StatusPill status={request.status} />
                    <p className="mt-1 text-[11px] text-slate-500">
                      {request.channel === "portal" ? "Applied in portal" : "Applied in app"}
                    </p>
                    {request.status === "pending" && STAGE_LABELS[request.approvalStage] ? (
                      <p className="mt-1 text-[11px] text-amber-300/90">
                        {STAGE_LABELS[request.approvalStage]}
                      </p>
                    ) : null}
                    {request.managerNote ? (
                      <p className="mt-1 max-w-xs text-xs text-slate-500">
                        Manager: {request.managerNote}
                      </p>
                    ) : null}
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

      {canReadTeam ? (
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
                      {request.typeName} · {formatRange(request)} · {request.days} day(s) ·{" "}
                      {request.reason}
                    </p>
                    {request.managerNote ? (
                      <p className="mt-0.5 text-xs text-slate-500">
                        Manager note: {request.managerNote}
                      </p>
                    ) : null}
                  </div>
                  {request.canDecide ? (
                    <DecisionForm requestId={request.id} />
                  ) : (
                    <span className="rounded-md bg-slate-800 px-2 py-1 text-xs font-medium text-slate-400">
                      {request.approvalStage === "manager"
                        ? "With the reporting manager"
                        : "With HR"}
                    </span>
                  )}
                </li>
              ))
            )}
          </ul>
          <p className="border-t border-slate-800 px-5 py-3 text-xs text-slate-500">
            {canDecide
              ? "Requests move through two tiers: the reporting manager first, then HR. Portal decisions are recorded with your note and account in the audit log; the mobile app keeps the biometric (AAL2) path."
              : "Auditors can view pending requests; deciding needs the manager or HR role."}
          </p>
        </section>
      ) : null}

      <p className="text-xs text-slate-500">
        Portal applications are AAL1: your signed-in account, a written reason and an audit entry,
        with a manager/HR decision still required. The mobile app keeps the AAL2 path (fingerprint,
        selfie and location, recorded as evidence only).
      </p>
    </div>
  );
}
