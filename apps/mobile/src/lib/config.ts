import Constants from "expo-constants";

/**
 * Resolve the API base URL.
 *
 * Priority:
 *   1. EXPO_PUBLIC_API_URL (explicit, e.g. a staging server)
 *   2. the dev machine's LAN address that Expo already knows about, so a
 *      physical phone can reach the API without extra configuration
 *   3. 10.0.2.2, the Android emulator's alias for the host machine
 */
function resolveApiBase(): string {
  const explicit = process.env.EXPO_PUBLIC_API_URL;
  if (explicit) return explicit.replace(/\/$/, "");

  const hostUri = Constants.expoConfig?.hostUri;
  const host = hostUri?.split(":")[0];
  if (host) return `http://${host}:4100/api`;

  return "http://10.0.2.2:4100/api";
}

export const API_BASE = resolveApiBase();

/** Shown in the profile screen so misconfiguration is obvious. */
export const API_HOST = API_BASE.replace(/\/api$/, "");

/**
 * Demo mode seeds the face template that `db:seed` writes. It exists so the
 * full AAL2 flow can be exercised before the on-device face model is wired in.
 * Turn it off for any real deployment.
 */
export const DEMO_MODE = process.env.EXPO_PUBLIC_DEMO_MODE !== "false";

export const CHALLENGE_TIMEOUT_MS = 120_000;
