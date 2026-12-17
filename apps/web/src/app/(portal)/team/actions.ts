"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export interface ManualMarkResult {
  ok: boolean;
  message?: string;
}

function errorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === "object" && "message" in data) {
    const message = (data as { message: unknown }).message;
    if (typeof message === "string") return message;
    if (Array.isArray(message)) return message.join(", ");
  }
  return fallback;
}

/**
 * HR marks attendance for someone else.
 *
 * The server action is a convenience wrapper: the API still enforces the
 * ATTENDANCE_EDIT permission and the mandatory reason, and appends the event
 * to the same hash chain with source=hr_manual.
 */
export async function markAttendance(
  _previous: ManualMarkResult,
  formData: FormData,
): Promise<ManualMarkResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const employeeId = String(formData.get("employeeId") ?? "").trim();
  const type = String(formData.get("type") ?? "").trim();
  const occurredAtIso = String(formData.get("occurredAtIso") ?? "").trim();
  const occurredAt = String(formData.get("occurredAt") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();

  if (!employeeId) return { ok: false, message: "Choose the employee this correction is for." };
  if (type !== "IN" && type !== "OUT") {
    return { ok: false, message: "Pick IN or OUT." };
  }
  if (!occurredAtIso && !occurredAt) {
    return { ok: false, message: "Pick the date and time of the punch." };
  }
  if (reason.length < 5) {
    return { ok: false, message: "Explain why this correction is needed (at least 5 characters)." };
  }

  const resolvedIso = occurredAtIso || new Date(occurredAt).toISOString();

  const response = await apiFetch(
    "/attendance/manual",
    {
      method: "POST",
      body: JSON.stringify({
        employeeId,
        type,
        occurredAt: resolvedIso,
        reason,
      }),
    },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "The API rejected this correction.") };
  }

  revalidatePath("/team");
  return { ok: true };
}
