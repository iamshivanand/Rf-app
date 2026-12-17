import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";
import {
  PayrollClient,
  type PayrollPeriodSummary,
  type PayrollPreviewData,
  type SalaryStructureRow,
} from "./payroll-client";

interface MeResponse {
  roles: string[];
}

const PAYROLL_ROLES = ["payroll", "super_admin"];

export default async function PayrollPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meResponse = await apiFetch("/auth/me", undefined, token);
  if (meResponse.status === 401) redirect("/login");

  const me = (await meResponse.json()) as MeResponse;
  if (!me.roles.some((role) => PAYROLL_ROLES.includes(role))) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Payroll</h1>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6">
          <h2 className="text-sm font-semibold text-amber-200">Not available for your role</h2>
          <p className="mt-1 text-sm text-amber-200/80">
            The monthly sheet needs the payroll or super admin role. HR admin can correct attendance
            and decide leave, but cannot read or lock payroll.
          </p>
        </div>
      </div>
    );
  }

  const [periodsResponse, structuresResponse] = await Promise.all([
    apiFetch("/payroll/periods", undefined, token),
    apiFetch("/payroll/structures", undefined, token),
  ]);
  if (periodsResponse.status === 401) redirect("/login");
  if (!periodsResponse.ok) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Payroll</h1>
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
          <h2 className="text-sm font-semibold text-rose-200">Could not load payroll periods</h2>
          <p className="mt-1 text-sm text-rose-200/80">
            The API returned {periodsResponse.status}.
          </p>
        </div>
      </div>
    );
  }

  const periods = (await periodsResponse.json()) as PayrollPeriodSummary[];
  const structures = (
    structuresResponse.ok ? await structuresResponse.json() : []
  ) as SalaryStructureRow[];
  const params = await searchParams;
  const selectedId = params.period ?? periods[0]?.id ?? null;

  let preview: PayrollPreviewData | null = null;
  let previewError: string | null = null;
  if (selectedId) {
    const previewResponse = await apiFetch(
      `/payroll/periods/${encodeURIComponent(selectedId)}/preview`,
      undefined,
      token,
    );
    if (previewResponse.status === 401) redirect("/login");
    if (previewResponse.ok) {
      preview = (await previewResponse.json()) as PayrollPreviewData;
    } else {
      previewError = `Could not load payroll preview (HTTP ${previewResponse.status}).`;
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Payroll</h1>
        <p className="mt-1 text-sm text-slate-400">
          Attendance feeds the monthly sheet. Days present come from the hash-chained punch log
          (device punches and HR corrections); leave comes from approved requests. Locking a month
          stores an immutable snapshot that later corrections cannot change.
        </p>
      </div>

      {previewError ? (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {previewError}
        </div>
      ) : null}

      <PayrollClient
        periods={periods}
        preview={preview}
        structures={structures}
        canUnlock={me.roles.includes("super_admin")}
      />
    </div>
  );
}
