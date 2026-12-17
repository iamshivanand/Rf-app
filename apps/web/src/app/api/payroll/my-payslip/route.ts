import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

export async function GET(request: Request) {
  const token = await getAccessToken();
  if (!token) {
    return NextResponse.json({ message: "not authenticated" }, { status: 401 });
  }

  const periodId = new URL(request.url).searchParams.get("period");
  if (!periodId) {
    return NextResponse.json({ message: "missing period" }, { status: 400 });
  }

  const response = await apiFetch(
    `/payroll/me/payslips/${encodeURIComponent(periodId)}/pdf`,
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
      "content-disposition": `attachment; filename="my-payslip-${safePeriod}.pdf"`,
      "cache-control": "no-store",
    },
  });
}
