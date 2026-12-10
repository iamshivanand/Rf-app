import { type NextRequest, NextResponse } from "next/server";
import { API_BASE } from "@/lib/api";
import { ACCESS_COOKIE, ACCESS_MAX_AGE, REFRESH_COOKIE, REFRESH_MAX_AGE } from "@/lib/session";

/**
 * Silent session refresh.
 *
 * The portal's access token lives 15 minutes in an httpOnly cookie. When it
 * has expired but the refresh cookie is still present, this middleware
 * rotates the session through the API (which revokes the old refresh token
 * and issues a new pair) and rewrites both cookies before the page renders.
 * A page load therefore only hits /login when the whole session is truly
 * over, matching the mobile app's transparent refresh.
 */
export async function middleware(request: NextRequest) {
  const hasAccess = Boolean(request.cookies.get(ACCESS_COOKIE)?.value);
  if (hasAccess) return NextResponse.next();

  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) return NextResponse.next();

  const response = await fetch(`${API_BASE}/api/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken }),
    cache: "no-store",
  }).catch(() => null);

  if (!response?.ok) {
    // Refresh rejected: clear both cookies so the next navigation is clean.
    const cleared = NextResponse.next();
    cleared.cookies.delete(ACCESS_COOKIE);
    cleared.cookies.delete(REFRESH_COOKIE);
    return cleared;
  }

  const pair = (await response.json()) as { accessToken: string; refreshToken: string };
  const refreshed = NextResponse.next();
  refreshed.cookies.set(ACCESS_COOKIE, pair.accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: ACCESS_MAX_AGE,
    path: "/",
  });
  refreshed.cookies.set(REFRESH_COOKIE, pair.refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: REFRESH_MAX_AGE,
    path: "/",
  });
  return refreshed;
}

export const config = {
  // Every authenticated portal page; API routes handle their own auth.
  matcher: [
    "/dashboard/:path*",
    "/attendance/:path*",
    "/command-center/:path*",
    "/regularisation/:path*",
    "/leave/:path*",
    "/reports/:path*",
    "/payroll/:path*",
    "/admin/:path*",
    "/audit/:path*",
    "/team/:path*",
  ],
};
