"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export interface DecisionResult {
  ok: boolean;
  message?: string;
}

export interface ApplyLeaveInput {
  type: string;
  fromDate: string;
  toDate: string;
  halfDay: boolean;
  reason: string;
  clientRequestId: string;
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
 * Approve or reject a leave request from the portal.
 *
 * The portal channel is AAL1: the API requires a written note and records the
 * decision in the audit log with channel=portal. The mobile app keeps the
 * biometric (AAL2) path.
 */
export async function decideLeave(
  requestId: string,
  decision: "approve" | "reject",
  note: string,
): Promise<DecisionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const trimmed = note.trim();
  if (trimmed.length < 5) {
    return {
      ok: false,
      message: "Write a short note explaining the decision (at least 5 characters).",
    };
  }

  const response = await apiFetch(
    "/leave/requests/decision/portal",
    {
      method: "POST",
      body: JSON.stringify({ requestId, decision, note: trimmed }),
    },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "The decision was not recorded.") };
  }

  revalidatePath("/leave");
  return { ok: true };
}

/**
 * Submit an employee's own leave request from the portal.
 *
 * This is the AAL1 browser path: no biometric proof is claimed. The API stores
 * channel=portal with null evidence columns, requires a short written reason,
 * audits the actor, and still routes the request to a manager/HR decision.
 */
export async function applyLeave(input: ApplyLeaveInput): Promise<DecisionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const reason = input.reason.trim();
  if (reason.length < 5) {
    return { ok: false, message: "Add a short reason (at least 5 characters)." };
  }
  if (input.toDate < input.fromDate) {
    return { ok: false, message: "The end date cannot be before the start date." };
  }
  if (input.halfDay && input.fromDate !== input.toDate) {
    return { ok: false, message: "A half day must start and end on the same date." };
  }

  const response = await apiFetch(
    "/leave/requests/portal",
    {
      method: "POST",
      body: JSON.stringify({
        type: input.type,
        fromDate: input.fromDate,
        toDate: input.toDate,
        halfDay: input.halfDay,
        reason,
        clientRequestId: input.clientRequestId,
      }),
    },
    token,
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "The leave request was not saved.") };
  }

  revalidatePath("/leave");
  return { ok: true };
}

export async function cancelLeavePortal(requestId: string): Promise<DecisionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    "/leave/requests/cancel/portal",
    {
      method: "POST",
      body: JSON.stringify({ requestId, reason: "Cancelled from portal" }),
    },
    token,
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not cancel the request.") };
  }
  revalidatePath("/leave");
  return { ok: true, message: "Leave request cancelled." };
}

export async function encashLeavePortal(input: {
  type: string;
  days: number;
  note?: string;
}): Promise<DecisionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    "/leave/encash",
    {
      method: "POST",
      body: JSON.stringify({
        type: input.type,
        days: input.days,
        note: input.note?.trim() || undefined,
      }),
    },
    token,
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not encash leave.") };
  }
  revalidatePath("/leave");
  return { ok: true, message: `Encashed ${input.days} day(s).` };
}

export async function runAccrualNow(): Promise<DecisionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch("/leave/accrual/run", { method: "POST" }, token);
  const data = (await response.json().catch(() => ({}))) as {
    employeesTouched?: number;
    monthlyPeriod?: string;
    message?: string;
  };
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not run leave accrual.") };
  }
  revalidatePath("/leave");
  return {
    ok: true,
    message: `Accrual run complete (${data.employeesTouched ?? 0} employee balance(s) updated).`,
  };
}
