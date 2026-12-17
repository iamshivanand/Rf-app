import { type NextRequest, NextResponse } from "next/server";
import { API_BASE } from "@/lib/api";
import { ACCESS_COOKIE, ACCESS_MAX_AGE, REFRESH_COOKIE, REFRESH_MAX_AGE } from "@/lib/session";

type TokenPair = { accessToken: string; refreshToken: string };
const inflightRefresh = new Map<string, Promise<TokenPair | null>>();

function isHttpsRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return forwarded === "https" || new URL(request.url).protocol === "https:";
}

async function refreshOnce(refreshToken: string): Promise<TokenPair | null> {
  const existing = inflightRefresh.get(refreshToken);
  if (existing) return existing;

  const task = (async (): Promise<TokenPair | null> => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return null;
      return (await response.json()) as TokenPair;
    } catch {
      return null;
    } finally {
      inflightRefresh.delete(refreshToken);
    }
  })();

  inflightRefresh.set(refreshToken, task);
  return task;
}

/**
 * Silent session refresh.
 *
 * When `rf_access` has expired but `rf_refresh` is present, rotates the
 * session once (deduplicated for concurrent prefetches) and forwards the new
 * access cookie on BOTH the request headers (for downstream RSCs/actions) and
 * the response Set-Cookie headers.
 */
export async function middleware(request: NextRequest) {
  const hasAccess = Boolean(request.cookies.get(ACCESS_COOKIE)?.value);
  if (hasAccess) return NextResponse.next();

  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) return NextResponse.next();

  const pair = await refreshOnce(refreshToken);
  if (!pair) {
    const cleared = NextResponse.next();
    cleared.cookies.delete(ACCESS_COOKIE);
    cleared.cookies.delete(REFRESH_COOKIE);
    return cleared;
  }

  request.cookies.set(ACCESS_COOKIE, pair.accessToken);
  request.cookies.set(REFRESH_COOKIE, pair.refreshToken);
  const refreshed = NextResponse.next({ request });
  const secure = isHttpsRequest(request);
  refreshed.cookies.set(ACCESS_COOKIE, pair.accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    maxAge: ACCESS_MAX_AGE,
    path: "/",
  });
  refreshed.cookies.set(REFRESH_COOKIE, pair.refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    maxAge: REFRESH_MAX_AGE,
    path: "/",
  });
  return refreshed;
}

export const config = {
  matcher: [
    "/",
    "/dashboard/:path*",
    "/attendance/:path*",
    "/command-center/:path*",
    "/regularisation/:path*",
    "/shift-swaps/:path*",
    "/leave/:path*",
    "/reports/:path*",
    "/payroll/:path*",
    "/admin/:path*",
    "/audit/:path*",
    "/team/:path*",
    "/api/payroll/export",
    "/api/reports/register",
  ],
};
