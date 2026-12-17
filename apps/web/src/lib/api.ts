import { cache } from "react";

export const API_BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4100";

export async function apiFetch(
  path: string,
  init?: RequestInit,
  token?: string,
): Promise<Response> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (token) headers.authorization = `Bearer ${token}`;

  try {
    return await fetch(`${API_BASE}/api${path}`, {
      ...init,
      headers,
      cache: "no-store",
      signal: init?.signal ?? AbortSignal.timeout(15_000),
    });
  } catch (error) {
    return new Response(
      JSON.stringify({
        message: error instanceof Error ? error.message : "Could not reach API",
      }),
      { status: 503, headers: { "content-type": "application/json" } },
    );
  }
}

export const fetchMe = cache(async (token: string) => {
  return apiFetch("/auth/me", undefined, token);
});
