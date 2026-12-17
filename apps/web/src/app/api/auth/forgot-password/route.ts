import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/api";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    email?: string;
    tenantSlug?: string;
  };
  if (!body.email) {
    return NextResponse.json({ message: "Email is required" }, { status: 400 });
  }
  const upstream = await apiFetch("/auth/password/forgot", {
    method: "POST",
    body: JSON.stringify({
      email: body.email,
      tenantSlug: body.tenantSlug || undefined,
    }),
  });
  const data = await upstream.json().catch(() => ({}));
  return NextResponse.json(data, { status: upstream.status });
}
