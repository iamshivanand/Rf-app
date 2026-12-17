import { redirect } from "next/navigation";
import { apiFetch, fetchMe } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import { ShiftSwapClient, type SwapViewItem } from "./swap-client";

const SUBMIT_ROLES = ["employee", "manager", "hr_exec", "hr_admin", "super_admin"];

export default async function ShiftSwapsPage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await fetchMe(token);
  if (meResponse.status === 401) redirect("/login");
  if (!meResponse.ok) throw new Error("Could not load profile");
  const me = (await meResponse.json()) as {
    roles: string[];
    employee: { id: string } | null;
  };

  const canSubmit = me.employee !== null && me.roles.some((role) => SUBMIT_ROLES.includes(role));

  const [mineRes, pendingRes, empRes] = await Promise.all([
    canSubmit ? apiFetch("/attendance/shift-swaps/me?limit=50", undefined, token) : null,
    apiFetch("/attendance/shift-swaps/pending", undefined, token),
    canSubmit ? apiFetch("/attendance/shift-swaps/colleagues", undefined, token) : null,
  ]);

  const mine = (mineRes?.ok ? await mineRes.json() : []) as SwapViewItem[];
  const pending = (pendingRes.ok ? await pendingRes.json() : []) as SwapViewItem[];
  const colleagues = (empRes?.ok ? await empRes.json() : []) as Array<{
    id: string;
    fullName: string;
    employeeCode: string;
  }>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Shift swaps</h1>
        <p className="mt-1 text-sm text-slate-400">
          Offer a shift to a colleague. Swaps require colleague consent first, then manager or HR
          approval.
        </p>
      </div>

      <ShiftSwapClient
        canSubmit={canSubmit}
        employees={colleagues}
        initialDate={new Date().toISOString().slice(0, 10)}
        mine={mine}
        pending={pending}
      />
    </div>
  );
}
