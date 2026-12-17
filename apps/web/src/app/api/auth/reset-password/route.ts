import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/api";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    email?: string;
    code?: string;
    newPassword?: string;
    tenantSlug?: string;
  };
  if (!body.email || !body.code || !body.newPassword) {
    return NextResponse.json(
      { message: "Email, reset code and new password are required" },
      { status: 400 },
    );
  }
  const upstream = await apiFetch("/auth/password/reset", {
    method: "POST",
    body: JSON.stringify({
      email: body.email,
      code: body.code,
      newPassword: body.newPassword,
      tenantSlug: body.tenantSlug || undefined,
    }),
  });
  const data = await upstream.json().catch(() => ({}));
  return NextResponse.json(data, { status: upstream.status });
}
