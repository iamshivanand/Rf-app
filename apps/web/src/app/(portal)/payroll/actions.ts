"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export interface PayrollActionResult {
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
 * Create an open payroll period for a calendar month. The API computes the
 * month boundaries in UTC; the portal only sends YYYY-MM.
 */
export async function createPayrollPeriod(
  _previous: PayrollActionResult,
  formData: FormData,
): Promise<PayrollActionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const month = String(formData.get("month") ?? "").trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return { ok: false, message: "Choose a calendar month." };
  }

  const response = await apiFetch(
    "/payroll/periods",
    { method: "POST", body: JSON.stringify({ month }) },
    token,
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "Could not create the period.") };
  }

  revalidatePath("/payroll");
  return { ok: true, message: `Opened ${month}. The preview is live until you lock it.` };
}

/**
 * One row action for lock / re-open / delete. `intent` is set by whichever
 * submit button was pressed, so a single form can offer the actions that are
 * valid for the period's current status.
 */
export async function managePayrollPeriod(
  _previous: PayrollActionResult,
  formData: FormData,
): Promise<PayrollActionResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const periodId = String(formData.get("periodId") ?? "").trim();
  const intent = String(formData.get("intent") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  if (!periodId) return { ok: false, message: "Missing payroll period." };

  let path: string;
  let method = "POST";
  let body: string | undefined;

  switch (intent) {
    case "lock":
      path = `/payroll/periods/${periodId}/lock`;
      body = JSON.stringify({ reason });
      break;
    case "unlock":
      path = `/payroll/periods/${periodId}/unlock`;
      body = JSON.stringify({ reason });
      break;
    case "delete":
      path = `/payroll/periods/${periodId}`;
      method = "DELETE";
      break;
    default:
      return { ok: false, message: "Unknown action." };
  }

  if ((intent === "lock" || intent === "unlock") && reason.length < 5) {
    return { ok: false, message: "Add a reason of at least 5 characters." };
  }

  const response = await apiFetch(path, { method, body }, token);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, message: errorMessage(data, "The action was refused.") };
  }

  revalidatePath("/payroll");
  return {
    ok: true,
    message:
      intent === "lock"
        ? "Period locked. The snapshot is now the payable record."
        : intent === "unlock"
          ? "Period re-opened. The snapshot was discarded; the audit log keeps both actions."
          : "Open period deleted.",
  };
}
