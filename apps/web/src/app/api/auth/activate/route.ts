import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/api";
import { ACCESS_COOKIE, ACCESS_MAX_AGE, REFRESH_COOKIE, REFRESH_MAX_AGE } from "@/lib/session";

interface ActivateBody {
  email?: string;
  inviteCode?: string;
  password?: string;
  tenantSlug?: string;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as ActivateBody;

  if (!body.email || !body.inviteCode || !body.password) {
    return NextResponse.json(
      { message: "Email, invite code and password are required" },
      { status: 400 },
    );
  }

  const upstream = await apiFetch("/auth/activate", {
    method: "POST",
    body: JSON.stringify({
      email: body.email,
      inviteCode: body.inviteCode,
      password: body.password,
      tenantSlug: body.tenantSlug || undefined,
    }),
  });

  if (!upstream.ok) {
    const data = await upstream.json().catch(() => ({}));
    return NextResponse.json(data, { status: upstream.status });
  }

  const session = (await upstream.json()) as {
    accessToken: string;
    refreshToken: string;
  };

  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const isHttps = forwardedProto === "https" || new URL(request.url).protocol === "https:";

  const response = NextResponse.json({ ok: true });
  response.cookies.set(ACCESS_COOKIE, session.accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: ACCESS_MAX_AGE,
  });
  response.cookies.set(REFRESH_COOKIE, session.refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: REFRESH_MAX_AGE,
  });

  return response;
}
