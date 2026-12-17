"use client";

import { useRouter } from "next/navigation";
import { Fragment, useActionState, useEffect, useRef, useState, useTransition } from "react";
import {
  createEmployee,
  type InviteResult,
  reissueInvite,
  removeEmployee,
  resetEmployeeFace,
  revokeEmployeeDevices,
  updateEmployee,
} from "./actions";

export interface AdminEmployee {
  id: string;
  userId: string;
  fullName: string;
  employeeCode: string;
  email: string;
  status: string;
  siteId: string | null;
  siteName: string | null;
  managerId?: string | null;
  managerName?: string | null;
  roles: string[];
  faceEnrolled: boolean;
  deviceCount: number;
  createdAt: string;
}

export interface AdminSite {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  active: boolean;
  employeeCount: number;
}

const STATUS_STYLES: Record<string, string> = {
  active: "bg-emerald-500/15 text-emerald-300",
  invited: "bg-amber-500/15 text-amber-300",
  suspended: "bg-rose-500/15 text-rose-300",
};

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

function accessLabel(roles: string[]): string {
  if (roles.includes("super_admin")) return "Super admin";
  if (roles.includes("hr_admin")) return "HR admin";
  if (roles.includes("hr_exec")) return "HR exec";
  if (roles.includes("regional_director")) return "Regional director";
  if (roles.includes("payroll")) return "Payroll";
  if (roles.includes("auditor")) return "Auditor";
  if (roles.includes("manager")) return "Manager";
  return "Employee";
}

/**
 * Access levels the edit form can switch between. Privileged bundles
 * (super admin, payroll, auditor, hr_exec, regional_director) are managed
 * elsewhere, so the form shows them read-only rather than silently dropping a role.
 */
function editableAccess(roles: string[]): "employee" | "manager" | "hr_admin" | null {
  if (
    ["super_admin", "payroll", "auditor", "hr_exec", "regional_director"].some((role) =>
      roles.includes(role),
    )
  ) {
    return null;
  }
  if (roles.includes("hr_admin")) return "hr_admin";
  if (roles.includes("manager")) return "manager";
  return "employee";
}

function InviteBanner({ result }: { result: InviteResult }) {
  const [copied, setCopied] = useState(false);

  if (!result.ok || !result.inviteCode) return null;

  const expires = result.inviteExpiresAt
    ? new Date(result.inviteExpiresAt).toLocaleDateString()
    : "in seven days";

  return (
    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
      <p className="text-sm font-medium text-emerald-200">
        {result.employeeName ?? "Employee"} created. Hand over this one-time code:
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <code className="rounded-lg bg-slate-950/70 px-3 py-2 font-mono text-lg tracking-widest text-emerald-300">
          {result.inviteCode}
        </code>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(result.inviteCode ?? "").then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/10"
        >
          {copied ? "Copied" : "Copy code"}
        </button>
        <span className="text-xs text-emerald-200/70">Expires {expires}.</span>
      </div>
      <p className="mt-2 text-xs text-emerald-200/70">
        Only the code&apos;s hash is stored, so this is the only time it can be shown. The employee
        enters it in the app and picks their own password.
      </p>
    </div>
  );
}

const FIELD =
  "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500";

/**
 * Inline edit for one employee: name, site and (for non-privileged accounts)
 * access level. The employee code is immutable, and the API refuses changing
 * your own roles or demoting the last super admin.
 */
function EditEmployeeForm({
  employee,
  sites,
  managers,
  saving,
  error,
  onCancel,
  onSave,
}: {
  employee: AdminEmployee;
  sites: AdminSite[];
  managers: AdminEmployee[];
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (input: {
    fullName: string;
    siteId: string | null;
    managerId: string | null;
    access?: string;
  }) => void;
}) {
  const access = editableAccess(employee.roles);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        onSave({
          fullName: String(data.get("fullName") ?? ""),
          siteId: String(data.get("siteId") ?? "").trim() || null,
          managerId: String(data.get("managerId") ?? "").trim() || null,
          access: access ? String(data.get("access") ?? access) : undefined,
        });
      }}
      className="grid gap-3 sm:grid-cols-5"
    >
      <label className="text-xs text-slate-400">
        Full name
        <input
          name="fullName"
          required
          maxLength={120}
          defaultValue={employee.fullName}
          className={FIELD}
        />
      </label>
      <label className="text-xs text-slate-400">
        Site
        <select name="siteId" defaultValue={employee.siteId ?? ""} className={FIELD}>
          <option value="">No site</option>
          {sites.map((site) => (
            <option key={site.id} value={site.id}>
              {site.name} ({site.radiusMeters} m)
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs text-slate-400">
        Reporting manager
        <select name="managerId" defaultValue={employee.managerId ?? ""} className={FIELD}>
          <option value="">No manager</option>
          {managers
            .filter((m) => m.id !== employee.id && m.status === "active")
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName} ({m.employeeCode})
              </option>
            ))}
        </select>
      </label>
      {access ? (
        <label className="text-xs text-slate-400">
          Access level
          <select name="access" defaultValue={access} className={FIELD}>
            <option value="employee">Employee</option>
            <option value="manager">Manager</option>
            <option value="hr_admin">HR admin</option>
          </select>
        </label>
      ) : (
        <div className="text-xs text-slate-400">
          Access level
          <span className={`${FIELD} block text-slate-500`}>
            {accessLabel(employee.roles)} — managed separately
          </span>
        </div>
      )}
      <div className="flex items-end gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:border-slate-500"
        >
          Cancel
        </button>
      </div>
      <p className="text-xs text-slate-500 sm:col-span-4">
        {employee.employeeCode} · {employee.email} — the employee code and email are immutable.
      </p>
      {error ? <p className="text-sm text-rose-300 sm:col-span-4">{error}</p> : null}
    </form>
  );
}

export function AdminClient({
  employees,
  sites,
  currentUserId,
}: {
  employees: AdminEmployee[];
  sites: AdminSite[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<InviteResult, FormData>(createEmployee, {
    ok: false,
  });
  const [reissuing, startReissue] = useTransition();
  const [reissueResult, setReissueResult] = useState<InviteResult | null>(null);
  const [reissueError, setReissueError] = useState<string | null>(null);
  const [removing, startRemove] = useTransition();
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingEdit, startSaveEdit] = useTransition();
  const [editError, setEditError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const refreshedFor = useRef<InviteResult | null>(null);

  // revalidatePath already refreshes the table; this is a fallback so the new
  // row appears even if the action's revalidation is skipped. Guarded by ref
  // so it runs once per successful result instead of on every render.
  useEffect(() => {
    if (state.ok && refreshedFor.current !== state) {
      refreshedFor.current = state;
      router.refresh();
    }
  }, [state, router]);

  function onReissue(employeeId: string) {
    setReissueError(null);
    startReissue(async () => {
      const result = await reissueInvite(employeeId);
      if (result.ok) {
        setReissueResult(result);
        router.refresh();
      } else {
        setReissueError(result.message ?? "Could not issue a new code.");
      }
    });
  }

  function onRemove(employee: AdminEmployee) {
    setRemoveError(null);
    const confirmed = window.confirm(
      `Remove ${employee.fullName}? They will no longer be able to sign in, and their device and ` +
        "face template are deactivated. Their attendance and leave history are kept.",
    );
    if (!confirmed) return;
    startRemove(async () => {
      const result = await removeEmployee(employee.id);
      if (result.ok) {
        router.refresh();
      } else {
        setRemoveError(result.message ?? "Could not remove the employee.");
      }
    });
  }

  function onSaveEdit(
    employee: AdminEmployee,
    input: { fullName: string; siteId: string | null; managerId: string | null; access?: string },
  ) {
    setEditError(null);
    startSaveEdit(async () => {
      const result = await updateEmployee(employee.id, input);
      if (result.ok) {
        setEditingId(null);
        router.refresh();
      } else {
        setEditError(result.message ?? "Could not save the changes.");
      }
    });
  }

  async function onResetFace(employee: AdminEmployee) {
    if (
      !window.confirm(
        `Reset face template for ${employee.fullName}? They will need to enrol again on their phone.`,
      )
    ) {
      return;
    }
    setActionBusy(`face:${employee.id}`);
    setActionMessage(null);
    const result = await resetEmployeeFace(employee.id);
    setActionBusy(null);
    setActionMessage({
      ok: result.ok,
      text: result.ok
        ? `Face template reset for ${employee.fullName}.`
        : (result.message ?? "Could not reset face."),
    });
    if (result.ok) router.refresh();
  }

  async function onRevokeDevices(employee: AdminEmployee) {
    if (!window.confirm(`Revoke all registered devices for ${employee.fullName}?`)) {
      return;
    }
    setActionBusy(`dev:${employee.id}`);
    setActionMessage(null);
    const result = await revokeEmployeeDevices(employee.id);
    setActionBusy(null);
    setActionMessage({
      ok: result.ok,
      text: result.ok
        ? `Revoked active devices for ${employee.fullName}.`
        : (result.message ?? "Could not revoke devices."),
    });
    if (result.ok) router.refresh();
  }

  const needle = search.trim().toLowerCase();
  const filteredEmployees = needle
    ? employees.filter((e) =>
        [e.fullName, e.employeeCode, e.email, e.siteName ?? "", e.managerName ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(needle),
      )
    : employees;

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
        <h2 className="text-sm font-semibold">Add an employee</h2>
        <p className="mt-1 text-xs text-slate-400">
          Basic details only. The employee sets their own password, registers this phone&apos;s key
          and enrols their face in the app — HR never holds those.
        </p>

        <form action={formAction} className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-xs text-slate-400">
            Full name
            <input
              name="fullName"
              required
              maxLength={120}
              placeholder="Asha Rao"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>
          <label className="text-xs text-slate-400">
            Work email
            <input
              name="email"
              type="email"
              required
              placeholder="asha@company.com"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>
          <label className="text-xs text-slate-400">
            Employee code
            <input
              name="employeeCode"
              required
              maxLength={32}
              placeholder="EMP003"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>
          <label className="text-xs text-slate-400">
            Site (geofence)
            <select
              name="siteId"
              defaultValue=""
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            >
              <option value="">No site yet</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name} ({site.radiusMeters} m)
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-400">
            Reporting manager
            <select
              name="managerId"
              defaultValue=""
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            >
              <option value="">No manager</option>
              {employees
                .filter((e) => e.status === "active")
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName} ({e.employeeCode})
                  </option>
                ))}
            </select>
          </label>
          <label className="text-xs text-slate-400">
            Access level
            <select
              name="access"
              defaultValue="employee"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            >
              <option value="employee">Employee</option>
              <option value="manager">Manager</option>
              <option value="hr_admin">HR admin</option>
            </select>
          </label>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={pending}
              className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {pending ? "Creating…" : "Create and get invite code"}
            </button>
          </div>
        </form>

        {state.message && !state.ok ? (
          <p className="mt-3 text-sm text-rose-300">{state.message}</p>
        ) : null}
        <div className="mt-4">
          <InviteBanner result={state} />
        </div>
        {reissueResult ? <InviteBanner result={reissueResult} /> : null}
        {reissueError ? <p className="mt-3 text-sm text-rose-300">{reissueError}</p> : null}
        {removeError ? <p className="mt-3 text-sm text-rose-300">{removeError}</p> : null}
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="text-sm font-semibold">Employees</h2>
            <span className="text-xs text-slate-500">
              {filteredEmployees.length} of {employees.length}
            </span>
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, code, email, site…"
            className="w-full max-w-xs rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-emerald-500"
          />
        </div>
        {actionMessage ? (
          <p
            className={`mb-3 rounded-lg border px-3 py-2 text-xs ${
              actionMessage.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            {actionMessage.text}
          </p>
        ) : null}

        {filteredEmployees.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-slate-900/50 px-5 py-8 text-center text-sm text-slate-500">
            No matching employees.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-slate-900/70 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Employee</th>
                  <th className="px-4 py-3 font-medium">Site</th>
                  <th className="px-4 py-3 font-medium">Manager</th>
                  <th className="px-4 py-3 font-medium">Access</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Face</th>
                  <th className="px-4 py-3 font-medium">Devices</th>
                  <th className="px-4 py-3 font-medium">Invite</th>
                  <th className="px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredEmployees.map((employee) => (
                  <Fragment key={employee.id}>
                    <tr className="bg-slate-900/30">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-200">{employee.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {employee.employeeCode} · {employee.email}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-400">{employee.siteName ?? "—"}</td>
                      <td className="px-4 py-3 text-slate-400">{employee.managerName ?? "—"}</td>
                      <td className="px-4 py-3 text-slate-400">{accessLabel(employee.roles)}</td>
                      <td className="px-4 py-3">
                        <StatusPill status={employee.status} />
                      </td>
                      <td className="px-4 py-3">
                        {employee.faceEnrolled ? (
                          <div className="flex items-center gap-2">
                            <span className="text-emerald-400">Enrolled</span>
                            <button
                              type="button"
                              onClick={() => void onResetFace(employee)}
                              disabled={actionBusy === `face:${employee.id}`}
                              className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:border-amber-500/60 hover:text-amber-300 disabled:opacity-60"
                            >
                              Reset
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500">Not yet</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-400">
                        <div className="flex items-center gap-2">
                          <span>{employee.deviceCount}</span>
                          {employee.deviceCount > 0 ? (
                            <button
                              type="button"
                              onClick={() => void onRevokeDevices(employee)}
                              disabled={actionBusy === `dev:${employee.id}`}
                              className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-60"
                            >
                              Revoke
                            </button>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {employee.status === "invited" ? (
                          <button
                            type="button"
                            onClick={() => onReissue(employee.id)}
                            disabled={reissuing}
                            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-60"
                          >
                            {reissuing ? "Working…" : "New code"}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-600">Activated</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {employee.status === "suspended" ? (
                            <span className="text-xs text-slate-600">Removed</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditError(null);
                                setEditingId(editingId === employee.id ? null : employee.id);
                              }}
                              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300"
                            >
                              {editingId === employee.id ? "Close" : "Edit"}
                            </button>
                          )}
                          {employee.userId === currentUserId ? (
                            <span className="text-xs text-slate-600">You</span>
                          ) : employee.status === "suspended" ? null : (
                            <button
                              type="button"
                              onClick={() => onRemove(employee)}
                              disabled={removing}
                              className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/10 disabled:opacity-60"
                            >
                              {removing ? "Removing…" : "Remove"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {editingId === employee.id ? (
                      <tr className="bg-slate-950/50">
                        <td colSpan={9} className="px-4 py-4">
                          <EditEmployeeForm
                            employee={employee}
                            sites={sites}
                            managers={employees}
                            saving={savingEdit}
                            error={editError}
                            onCancel={() => setEditingId(null)}
                            onSave={(input) => onSaveEdit(employee, input)}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
