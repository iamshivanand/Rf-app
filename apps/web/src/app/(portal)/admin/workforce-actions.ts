"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export interface WorkforceResult {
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

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Create a shift from one or two wall-clock blocks. An end earlier than its
 * start crosses midnight (the engine's overnight representation), so the UI
 * never needs a separate "overnight" checkbox.
 */
export async function createShift(
  _previous: WorkforceResult,
  formData: FormData,
): Promise<WorkforceResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const name = String(formData.get("name") ?? "").trim();
  const start1 = String(formData.get("start1") ?? "").trim();
  const end1 = String(formData.get("end1") ?? "").trim();
  const start2 = String(formData.get("start2") ?? "").trim();
  const end2 = String(formData.get("end2") ?? "").trim();
  const grace = Number(String(formData.get("graceMinutes") ?? "10").trim() || 10);
  const halfDay = Number(String(formData.get("halfDayMinutes") ?? "240").trim() || 240);
  const fullDay = Number(String(formData.get("fullDayMinutes") ?? "480").trim() || 480);
  const overtimeAfter = Number(String(formData.get("overtimeAfterMinutes") ?? "480").trim() || 480);

  if (!name) return { ok: false, message: "Give the shift a name." };
  if (!CLOCK.test(start1) || !CLOCK.test(end1)) {
    return { ok: false, message: "Times must be HH:MM (24-hour)." };
  }

  const segments: Array<{ start: string; end: string }> = [{ start: start1, end: end1 }];
  if (start2 || end2) {
    if (!CLOCK.test(start2) || !CLOCK.test(end2)) {
      return { ok: false, message: "The second block must be two HH:MM times." };
    }
    segments.push({ start: start2, end: end2 });
  }

  const response = await apiFetch(
    "/shifts",
    {
      method: "POST",
      body: JSON.stringify({
        name,
        segments,
        graceMinutes: grace,
        halfDayMinutes: halfDay,
        fullDayMinutes: fullDay,
        overtimeAfterMinutes: overtimeAfter,
      }),
    },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "The shift was not created.") };
  }

  revalidatePath("/admin");
  return { ok: true };
}

export async function createHoliday(
  _previous: WorkforceResult,
  formData: FormData,
): Promise<WorkforceResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const date = String(formData.get("date") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, message: "Pick a date." };
  }
  if (!name) return { ok: false, message: "Name the holiday." };

  const response = await apiFetch(
    "/holidays",
    { method: "POST", body: JSON.stringify({ date, name }) },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "The holiday was not saved.") };
  }

  revalidatePath("/admin");
  return { ok: true };
}

export async function deleteHoliday(holidayId: string): Promise<WorkforceResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    `/holidays/${encodeURIComponent(holidayId)}`,
    { method: "DELETE" },
    token,
  );

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    return { ok: false, message: errorMessage(data, "The holiday was not removed.") };
  }

  revalidatePath("/admin");
  return { ok: true };
}

export async function assignShift(
  _previous: WorkforceResult,
  formData: FormData,
): Promise<WorkforceResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const employeeId = String(formData.get("employeeId") ?? "").trim();
  const shiftId = String(formData.get("shiftId") ?? "").trim();
  const effectiveFrom = String(formData.get("effectiveFrom") ?? "").trim();
  const effectiveToRaw = String(formData.get("effectiveTo") ?? "").trim();

  if (!employeeId || !shiftId) return { ok: false, message: "Pick an employee and a shift." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
    return { ok: false, message: "The start date must be YYYY-MM-DD." };
  }
  if (effectiveToRaw && effectiveToRaw < effectiveFrom) {
    return { ok: false, message: "The end date cannot be before the start date." };
  }

  const response = await apiFetch(
    "/shift-assignments",
    {
      method: "POST",
      body: JSON.stringify({
        employeeId,
        shiftId,
        effectiveFrom,
        effectiveTo: effectiveToRaw || null,
      }),
    },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "The assignment was not saved.") };
  }

  revalidatePath("/admin");
  return { ok: true };
}
