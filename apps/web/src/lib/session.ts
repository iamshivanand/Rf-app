import { cookies } from "next/headers";

export const ACCESS_COOKIE = "rf_access";
export const REFRESH_COOKIE = "rf_refresh";

export const ACCESS_MAX_AGE = 60 * 15;
export const REFRESH_MAX_AGE = 60 * 60 * 24 * 30;

export async function getAccessToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACCESS_COOKIE)?.value ?? null;
}
