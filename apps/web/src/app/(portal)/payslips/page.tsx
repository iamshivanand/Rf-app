import { redirect } from "next/navigation";
import { apiFetch, fetchMe } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

interface MyPayslipSummary {
  periodId: string;
  month: string;
  periodStart: string;
  periodEnd: string;
  lockedAt: string | null;
  payableDays: number;
  lopDays: number;
  overtimeMinutes: number;
  grossEarnings: number;
  overtimePay: number;
  totalDeductions: number;
  netPay: number;
}

const SELF_ROLES = ["employee", "manager", "hr_exec", "hr_admin", "super_admin"];
const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});

export default async function PayslipsPage() {
  const token = await getAccessToken();
  if (!token) redirect("/login");

  const meRes = await fetchMe(token);
  if (meRes.status === 401) redirect("/login");
  const me = (await meRes.json()) as {
    roles: string[];
    employee: { id: string } | null;
  };

  if (!me.employee || !me.roles.some((r) => SELF_ROLES.includes(r))) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-amber-500/30 bg-amber-500/10 p-6">
        <h1 className="text-lg font-semibold text-amber-200">Not available for your role</h1>
        <p className="mt-1 text-sm text-amber-200/80">
          Payslips are available for active employees on finalised payroll months.
        </p>
      </div>
    );
  }

  const res = await apiFetch("/payroll/me/payslips", undefined, token);
  if (res.status === 401) redirect("/login");
  const slips = (res.ok ? await res.json() : []) as MyPayslipSummary[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My payslips</h1>
        <p className="mt-1 text-sm text-slate-400">
          Finalised monthly payslips generated from locked payroll snapshots.
        </p>
      </div>

      {slips.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-8 text-center text-sm text-slate-500">
          No locked payslips yet. Payslips appear here once payroll locks a month.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-900/70 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Month</th>
                <th className="px-4 py-3 text-right font-medium">Payable days</th>
                <th className="px-4 py-3 text-right font-medium">LOP days</th>
                <th className="px-4 py-3 text-right font-medium">Gross</th>
                <th className="px-4 py-3 text-right font-medium">OT pay</th>
                <th className="px-4 py-3 text-right font-medium">Deductions</th>
                <th className="px-4 py-3 text-right font-medium">Net pay</th>
                <th className="px-4 py-3 font-medium">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {slips.map((slip) => (
                <tr key={slip.periodId} className="bg-slate-900/30">
                  <td className="px-4 py-3 font-medium text-slate-200">
                    {slip.month}
                    <p className="text-[11px] text-slate-500">
                      {slip.periodStart} → {slip.periodEnd}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300">{slip.payableDays}</td>
                  <td className="px-4 py-3 text-right text-slate-400">{slip.lopDays}</td>
                  <td className="px-4 py-3 text-right text-slate-300">
                    {inr.format(slip.grossEarnings)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300">
                    {inr.format(slip.overtimePay)}
                  </td>
                  <td className="px-4 py-3 text-right text-rose-300">
                    {inr.format(slip.totalDeductions)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-emerald-300">
                    {inr.format(slip.netPay)}
                  </td>
                  <td className="px-4 py-3">
                    <a
                      href={`/api/payroll/my-payslip?period=${encodeURIComponent(slip.periodId)}`}
                      className="rounded-md border border-emerald-500/40 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10"
                    >
                      Download PDF
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
