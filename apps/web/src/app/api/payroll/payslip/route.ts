import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export async function GET(request: Request) {
  const token = await getAccessToken();
  if (!token) {
    return NextResponse.json({ message: "not authenticated" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const periodId = params.get("period");
  const employeeId = params.get("employee");
  if (!periodId || !employeeId) {
    return NextResponse.json({ message: "missing period or employee" }, { status: 400 });
  }

  const response = await apiFetch(
    `/payroll/periods/${encodeURIComponent(periodId)}/payslips/${encodeURIComponent(employeeId)}/pdf`,
    undefined,
    token,
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({ message: "payslip unavailable" }));
    return NextResponse.json(data, { status: response.status });
  }

  const pdf = await response.arrayBuffer();
  const safePeriod = periodId.replace(/[^0-9A-Za-z_-]/g, "");
  return new Response(pdf, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="payslip-${safePeriod}.pdf"`,
      "cache-control": "no-store",
    },
  });
}
