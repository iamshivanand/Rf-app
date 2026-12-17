"use server";

import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export interface VerifyChainResult {
  ok: boolean;
  valid?: boolean;
  checked?: number;
  brokenAtId?: string | null;
  headHash?: string | null;
  message?: string;
}

export async function verifyAuditChain(): Promise<VerifyChainResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch("/audit/verify", undefined, token);
  const data = (await response.json().catch(() => ({}))) as {
    valid?: boolean;
    checked?: number;
    brokenAtId?: string | null;
    headHash?: string | null;
    message?: string;
  };

  if (!response.ok) {
    return { ok: false, message: data.message ?? `Verification failed (${response.status}).` };
  }

  return {
    ok: true,
    valid: data.valid,
    checked: data.checked,
    brokenAtId: data.brokenAtId ?? null,
    headHash: data.headHash ?? null,
  };
}
