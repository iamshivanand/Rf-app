import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import { type AuditEntryView, AuditTable } from "./audit-table";

interface MeResponse {
  roles: string[];
}

const AUDIT_ROLES = ["auditor", "super_admin"];

export default async function AuditPage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await apiFetch("/auth/me", undefined, token);
  if (meResponse.status === 401) redirect("/login");

  const me = (await meResponse.json()) as MeResponse;
  const allowed = me.roles.some((role) => AUDIT_ROLES.includes(role));

  if (!allowed) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6">
          <h2 className="text-sm font-semibold text-amber-200">Not available for your role</h2>
          <p className="mt-1 text-sm text-amber-200/80">
            Reading the audit log needs the auditor or super admin role. It is read-only and
            hash-chained, so nothing here can be edited or deleted.
          </p>
        </div>
      </div>
    );
  }

  const response = await apiFetch("/audit?limit=200", undefined, token);
  if (response.status === 401) redirect("/login");

  if (!response.ok) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
          <h2 className="text-sm font-semibold text-rose-200">Could not load the audit log</h2>
          <p className="mt-1 text-sm text-rose-200/80">The API returned {response.status}.</p>
        </div>
      </div>
    );
  }

  const entries = (await response.json()) as AuditEntryView[];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <p className="mt-1 text-sm text-slate-400">
          Every HR action is appended here. Each entry commits to the one before it for this tenant,
          so a silent edit or deletion is detectable. Newest first.
        </p>
      </div>

      <AuditTable entries={entries} />

      <p className="text-xs text-slate-500">
        The full hash chain is verified server-side when the log is exported. Attendance events
        carry their own per-employee chain and are visible on Team and My attendance.
      </p>
    </div>
  );
}
