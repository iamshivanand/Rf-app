"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export interface InviteResult {
  ok: boolean;
  message?: string;
  inviteCode?: string;
  inviteExpiresAt?: string;
  employeeName?: string;
}

/** Access levels offered to HR; each maps to the role bundle behind it. */
const ACCESS_ROLES: Record<string, string[]> = {
  employee: ["employee"],
  manager: ["employee", "manager"],
  hr_exec: ["employee", "hr_exec"],
  hr_admin: ["employee", "hr_admin"],
  regional_director: ["regional_director"],
  payroll: ["payroll"],
  auditor: ["auditor"],
  super_admin: ["employee", "manager", "super_admin"],
};

function errorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === "object" && "message" in data) {
    const message = (data as { message: unknown }).message;
    if (typeof message === "string") return message;
    if (Array.isArray(message)) return message.join(", ");
  }
  return fallback;
}

export async function createEmployee(
  _previous: InviteResult,
  formData: FormData,
): Promise<InviteResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const employeeCode = String(formData.get("employeeCode") ?? "").trim();
  const siteId = String(formData.get("siteId") ?? "").trim() || null;
  const managerId = String(formData.get("managerId") ?? "").trim() || null;
  const access = String(formData.get("access") ?? "employee");

  if (!fullName || !email || !employeeCode) {
    return { ok: false, message: "Name, work email and employee code are required." };
  }

  const response = await apiFetch(
    "/employees",
    {
      method: "POST",
      body: JSON.stringify({
        fullName,
        email,
        employeeCode,
        siteId,
        managerId,
        roles: ACCESS_ROLES[access] ?? ACCESS_ROLES.employee,
      }),
    },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not create the employee.") };
  }

  revalidatePath("/admin");
  return {
    ok: true,
    inviteCode: data.inviteCode,
    inviteExpiresAt: data.inviteExpiresAt,
    employeeName: fullName,
  };
}

export async function reissueInvite(employeeId: string): Promise<InviteResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    `/employees/${encodeURIComponent(employeeId)}/invite`,
    { method: "POST" },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not issue a new code.") };
  }

  revalidatePath("/admin");
  return {
    ok: true,
    inviteCode: data.inviteCode,
    inviteExpiresAt: data.inviteExpiresAt,
    employeeName: data.employee?.fullName,
  };
}

/**
 * Correct an employee record after onboarding: name, site and access level.
 * The employee code is immutable; the API audits every change.
 */
export async function updateEmployee(
  employeeId: string,
  input: { fullName: string; siteId: string | null; managerId?: string | null; access?: string },
): Promise<InviteResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const fullName = input.fullName.trim();
  if (!fullName) return { ok: false, message: "Full name cannot be empty." };

  const body: Record<string, unknown> = { fullName, siteId: input.siteId };
  if (input.managerId !== undefined) {
    body.managerId = input.managerId;
  }
  if (input.access) {
    body.roles = ACCESS_ROLES[input.access] ?? ACCESS_ROLES.employee;
  }

  const response = await apiFetch(
    `/employees/${encodeURIComponent(employeeId)}`,
    { method: "PATCH", body: JSON.stringify(body) },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not save the changes.") };
  }

  revalidatePath("/admin");
  return { ok: true, employeeName: data.fullName ?? "Employee" };
}

export async function resetEmployeeFace(employeeId: string): Promise<InviteResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    `/employees/${encodeURIComponent(employeeId)}/reset-face`,
    { method: "POST" },
    token,
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not reset face template.") };
  }
  revalidatePath("/admin");
  return { ok: true, employeeName: data.fullName ?? "Employee" };
}

export async function revokeEmployeeDevices(employeeId: string): Promise<InviteResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    `/employees/${encodeURIComponent(employeeId)}/revoke-devices`,
    { method: "POST" },
    token,
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not revoke devices.") };
  }
  revalidatePath("/admin");
  return { ok: true, employeeName: data.fullName ?? "Employee" };
}

/**
 * Soft-remove an employee: their account can no longer sign in, devices and
 * face template are deactivated, and the attendance/leave history is kept.
 * The API refuses removing your own account or the last active super admin.
 */
export async function removeEmployee(employeeId: string): Promise<InviteResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    `/employees/${encodeURIComponent(employeeId)}`,
    { method: "DELETE" },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not remove the employee.") };
  }

  revalidatePath("/admin");
  return { ok: true, employeeName: data.fullName ?? "Employee" };
}

export interface ActionResult {
  ok: boolean;
  message?: string;
}

export interface SiteInput {
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  active: boolean;
}

/** Create an office location and its 10–20 m punch geofence. */
export async function createSite(input: SiteInput): Promise<ActionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    "/sites",
    {
      method: "POST",
      body: JSON.stringify({
        name: input.name.trim(),
        lat: input.lat,
        lng: input.lng,
        radiusMeters: input.radiusMeters,
      }),
    },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not create the office location.") };
  }

  revalidatePath("/admin");
  return { ok: true };
}

/** Move or edit an office. Assigned employees can only punch inside the new fence. */
export async function updateSite(siteId: string, input: SiteInput): Promise<ActionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    `/sites/${encodeURIComponent(siteId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        name: input.name.trim(),
        lat: input.lat,
        lng: input.lng,
        radiusMeters: input.radiusMeters,
        active: input.active,
      }),
    },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not save the office location.") };
  }

  revalidatePath("/admin");
  return { ok: true };
}

export interface AttendanceSettingsInput {
  enabled: boolean;
  time: string;
  timeZone: string;
  overtimeMode?: "daily" | "weekly";
  overtimeWeeklyCapMinutes?: number;
}

/** Save the tenant's auto punch-out time. */
export async function updateAttendanceSettings(
  input: AttendanceSettingsInput,
): Promise<ActionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    "/attendance/settings",
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not save attendance automation.") };
  }

  revalidatePath("/admin");
  return { ok: true };
}

/** Super-admin only: run the auto punch-out job now. */
export async function runAutoPunchOut(): Promise<ActionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch("/attendance/auto-punch-out/run", { method: "POST" }, token);

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not run auto punch-out.") };
  }

  revalidatePath("/admin");
  return {
    ok: true,
    message: `Closed ${data.employees ?? 0} session(s) across ${data.days ?? 0} day(s).`,
  };
}
