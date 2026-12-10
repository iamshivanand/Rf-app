import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Nav } from "@/components/nav";
import { apiFetch } from "@/lib/api";
import type { MeResponse } from "@/lib/nav";
import { getAccessToken } from "@/lib/session";

export default async function PortalLayout({ children }: { children: ReactNode }) {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const response = await apiFetch("/auth/me", undefined, token);
  if (response.status === 401) redirect("/login");

  if (!response.ok) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-16">
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
          <h2 className="text-lg font-semibold text-rose-200">API unavailable</h2>
          <p className="mt-1 text-sm text-rose-200/80">
            The portal could not reach the API. Is it running on port 4100?
          </p>
        </div>
      </div>
    );
  }

  const me = (await response.json()) as MeResponse;

  return (
    <div className="min-h-screen">
      <Nav me={me} />
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
