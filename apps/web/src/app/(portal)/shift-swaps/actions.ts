"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export interface SwapActionResult {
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

export async function submitSwapPortal(input: {
  targetEmployeeId: string;
  requesterDate: string;
  targetDate: string | null;
  reason: string;
  clientRequestId: string;
}): Promise<SwapActionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    "/attendance/shift-swaps/portal",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, message: errorMessage(data, "Could not submit swap.") };
  revalidatePath("/shift-swaps");
  return { ok: true };
}

export async function decideSwapTargetPortal(
  requestId: string,
  decision: "accept" | "decline",
  note: string,
): Promise<SwapActionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    "/attendance/shift-swaps/target-decision/portal",
    { method: "POST", body: JSON.stringify({ requestId, decision, note }) },
    token,
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, message: errorMessage(data, "Could not record decision.") };
  revalidatePath("/shift-swaps");
  return { ok: true };
}

export async function decideSwapHrPortal(
  requestId: string,
  decision: "approve" | "reject",
  note: string,
): Promise<SwapActionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    "/attendance/shift-swaps/decision/portal",
    { method: "POST", body: JSON.stringify({ requestId, decision, note }) },
    token,
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, message: errorMessage(data, "Could not record decision.") };
  revalidatePath("/shift-swaps");
  return { ok: true };
}
