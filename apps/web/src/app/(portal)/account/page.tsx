import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import { AccountClient } from "./account-client";

interface MeResponse {
  user: { email: string };
  roles: string[];
  employee: { employeeCode: string; fullName: string } | null;
}

export default async function AccountPage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await apiFetch("/auth/me", undefined, token);
  if (meResponse.status === 401) redirect("/login");
  if (!meResponse.ok) throw new Error("Could not load profile");
  const me = (await meResponse.json()) as MeResponse;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Account &amp; security</h1>
        <p className="mt-1 text-sm text-slate-400">
          {me.employee?.fullName ?? me.user.email} ({me.user.email}) ·{" "}
          {me.employee?.employeeCode ?? me.roles.join(", ")}
        </p>
      </div>
      <AccountClient />
    </div>
  );
}
