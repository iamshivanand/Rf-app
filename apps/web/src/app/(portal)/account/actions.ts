"use server";

import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export interface ChangePasswordResult {
  ok: boolean;
  message?: string;
}

export async function changePasswordPortal(
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: "Your session expired. Sign in again." };

  const response = await apiFetch(
    "/auth/password/change",
    {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    },
    token,
  );
  const data = (await response.json().catch(() => ({}))) as { message?: string };
  if (!response.ok) {
    return { ok: false, message: data.message ?? "Could not update password." };
  }
  return { ok: true, message: "Password updated." };
}
