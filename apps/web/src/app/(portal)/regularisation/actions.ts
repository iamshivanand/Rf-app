"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export interface DecisionResult {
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
 * Approve or reject a missed-punch correction from the portal.
 *
 * AAL1 like every portal decision: a written note is mandatory and the actor
 * lands in the audit log. On approval the API appends IN/OUT events to the
 * hash chain with source=regularisation.
 */
export async function decideRegularisation(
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
    "/attendance/regularisations/decision/portal",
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

  revalidatePath("/regularisation");
  return { ok: true };
}
