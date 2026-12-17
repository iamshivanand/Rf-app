import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

interface PayrollExportBody {
  filename: string;
  contentType: string;
  csv: string;
}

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
    `/payroll/periods/${encodeURIComponent(periodId)}/bank-export`,
    undefined,
    token,
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({ message: "bank export failed" }));
    return NextResponse.json(data, { status: response.status });
  }

  const body = (await response.json()) as PayrollExportBody;
  const safeFilename = body.filename.replace(/[^0-9A-Za-z._-]/g, "_") || "payroll-neft.csv";
  return new Response(body.csv, {
    status: 200,
    headers: {
      "content-type": body.contentType,
      "content-disposition": `attachment; filename="${safeFilename}"`,
      "cache-control": "no-store",
    },
  });
}
