import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/session";

/**
 * Streams the statutory attendance register as CSV. The API computes the
 * register from the same daily-status engine as the command center and
 * enforces role scope; this proxy only attaches the session token.
 */
export async function GET(request: Request) {
  const token = await getAccessToken();
  if (!token) {
    return NextResponse.json({ message: "not authenticated" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const from = params.get("from");
  const to = params.get("to");
  if (!from || !to) {
    return NextResponse.json({ message: "missing from/to" }, { status: 400 });
  }
  const siteId = params.get("siteId");
  const query = new URLSearchParams({ from, to });
  if (siteId) query.set("siteId", siteId);

  const response = await apiFetch(`/attendance/register/csv?${query}`, undefined, token);
  if (!response.ok) {
    const data = await response.json().catch(() => ({ message: "export failed" }));
    return NextResponse.json(data, { status: response.status });
  }

  const safeFrom = from.replace(/[^0-9A-Za-z_-]/g, "");
  const safeTo = to.replace(/[^0-9A-Za-z_-]/g, "");
  const csv = await response.text();
  return new Response(csv, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="attendance-register-${safeFrom}-to-${safeTo}.csv"`,
      "cache-control": "no-store",
    },
  });
}
