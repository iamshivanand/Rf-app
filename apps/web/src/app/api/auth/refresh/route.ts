import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { API_BASE } from "@/lib/api";
import { ACCESS_COOKIE, ACCESS_MAX_AGE, REFRESH_COOKIE, REFRESH_MAX_AGE } from "@/lib/session";

/**
 * Silent session refresh for the portal.
 *
 * The refresh token lives in an httpOnly cookie, so the browser cannot call
 * the API directly. This proxy forwards it, then re-issues both cookies from
 * the rotated pair the API returns (the API revokes the old refresh token on
 * every rotation).
 */
export async function POST() {
  const store = await cookies();
  const refreshToken = store.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) {
    return NextResponse.json({ message: "no refresh token" }, { status: 401 });
  }

  const response = await fetch(`${API_BASE}/api/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken }),
    cache: "no-store",
  });

  if (!response.ok) {
    return NextResponse.json({ message: "refresh rejected" }, { status: 401 });
  }

  const pair = (await response.json()) as { accessToken: string; refreshToken: string };
  store.set(ACCESS_COOKIE, pair.accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: ACCESS_MAX_AGE,
    path: "/",
  });
  store.set(REFRESH_COOKIE, pair.refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: REFRESH_MAX_AGE,
    path: "/",
  });

  return NextResponse.json({ ok: true });
}
