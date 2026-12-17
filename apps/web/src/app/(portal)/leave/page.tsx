import { redirect } from "next/navigation";
import { apiFetch, fetchMe } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import { AccrualEncashmentSection, type EncashmentRow } from "./accrual-encashment";
import { ApplyLeaveForm, type PortalLeaveType } from "./apply-form";
import { CancelLeaveButton } from "./cancel-button";
import { PendingLeaveQueue } from "./pending-queue";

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

const TEAM_READER_ROLES = [
  "manager",
  "hr_exec",
  "hr_admin",
  "regional_director",
  "auditor",
  "super_admin",
];
/** Roles with the LEAVE_APPROVE permission; auditors & directors read only. */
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
  return `${request.fromDate} → ${request.toDate}`;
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

  const meResponse = await fetchMe(token);
  if (meResponse.status === 401) redirect("/login");
  if (!meResponse.ok) throw new Error("Could not load profile");

  const me = (await meResponse.json()) as MeResponse;
  const canReadTeam = me.roles.some((role) => TEAM_READER_ROLES.includes(role));
  const canDecide = me.roles.some((role) => APPROVER_ROLES.includes(role));
  const canApply = me.employee !== null && me.roles.some((role) => APPLICANT_ROLES.includes(role));

  if (!canApply && !canReadTeam) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Leave</h1>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6">
          <h2 className="text-sm font-semibold text-amber-200">Not available for your role</h2>
          <p className="mt-1 text-sm text-amber-200/80">
            Leave balances and team approvals require an employee, manager, HR, or oversight role.
          </p>
        </div>
      </div>
    );
  }

  const [balancesResponse, mineResponse, typesResponse, pendingResponse, encashmentsResponse] =
    await Promise.all([
      canApply ? apiFetch("/leave/balances", undefined, token) : Promise.resolve(null),
      canApply ? apiFetch("/leave/me?limit=100", undefined, token) : Promise.resolve(null),
      canApply ? apiFetch("/leave/types", undefined, token) : Promise.resolve(null),
      canReadTeam ? apiFetch("/leave/pending", undefined, token) : Promise.resolve(null),
      canApply ? apiFetch("/leave/encashments", undefined, token) : Promise.resolve(null),
    ]);

  const balances = (balancesResponse?.ok ? await balancesResponse.json() : []) as LeaveBalance[];
  const mine = (mineResponse?.ok ? await mineResponse.json() : []) as LeaveRequest[];
  const types = (typesResponse?.ok ? await typesResponse.json() : []) as PortalLeaveType[];
  const pending = (pendingResponse?.ok ? await pendingResponse.json() : []) as LeaveRequest[];
  const encashments = (
    encashmentsResponse?.ok ? await encashmentsResponse.json() : []
  ) as EncashmentRow[];
  const encashableTypes = types
    .filter((t: PortalLeaveType & { encashable?: boolean }) => t.encashable)
    .map((t) => ({ code: t.code, name: t.name }));

  const todayIso = new Date().toISOString().slice(0, 10);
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

      {canApply ? (
        <>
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

          <ApplyLeaveForm types={types} balances={balances} initialDate={todayIso} />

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
                          <p className="mt-1 max-w-xs text-xs text-slate-500">
                            {request.decisionNote}
                          </p>
                        ) : null}
                        {request.canCancel ? <CancelLeaveButton requestId={request.id} /> : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </>
      ) : null}

      {canReadTeam ? <PendingLeaveQueue pending={pending} canDecide={canDecide} /> : null}

      <AccrualEncashmentSection
        canApply={canApply}
        isSuperAdmin={me.roles.includes("super_admin")}
        encashableTypes={encashableTypes}
        encashments={encashments}
      />

      <p className="text-xs text-slate-500">
        Portal applications are AAL1: your signed-in account, a written reason and an audit entry,
        with a manager/HR decision still required. The mobile app keeps the AAL2 path (fingerprint,
        selfie and location, recorded as evidence only).
      </p>
    </div>
  );
}
