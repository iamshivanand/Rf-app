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

  return fetch(`${API_BASE}/api${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
}
