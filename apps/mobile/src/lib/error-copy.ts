import type { StepUpStage } from "./stepup";

export interface ClassifiedError {
  presentation: "critical" | "toast";
  tone: "danger" | "warn";
  badge: string;
  title: string;
  message: string;
  details?: Array<{ label: string; value: string }>;
  actionKind?: "recheck_gps" | "retry" | "enroll_face" | "repair_device";
}

interface ErrorShape {
  name?: string;
  message: string;
  status?: number;
  code?: string;
  meta?: Record<string, unknown>;
}

function extractShape(error: unknown): ErrorShape {
  if (error instanceof Error) {
    const record = error as Error & {
      status?: unknown;
      code?: unknown;
      meta?: unknown;
    };
    return {
      name: error.name,
      message: error.message,
      status: typeof record.status === "number" ? record.status : undefined,
      code: typeof record.code === "string" ? record.code : undefined,
      meta:
        record.meta && typeof record.meta === "object"
          ? (record.meta as Record<string, unknown>)
          : undefined,
    };
  }
  return { message: typeof error === "string" ? error : "Something went wrong." };
}

function numberMeta(meta: Record<string, unknown> | undefined, key: string): number | null {
  const value = meta?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringMeta(meta: Record<string, unknown> | undefined, key: string): string | null {
  const value = meta?.[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Turn raw API, GPS, face, biometric, and network errors into consistent
 * in-app notifications (loud modal alerts for critical blocks vs. slide-down
 * toasts for transient or validation issues).
 */
export function classifyAppError(
  error: unknown,
  context?: { stage?: StepUpStage; fallbackTitle?: string },
): ClassifiedError {
  const shape = extractShape(error);
  const raw = shape.message.trim();
  const code = shape.code;
  const meta = shape.meta;

  if (code === "OUTSIDE_GEOFENCE" || /outside the premises/i.test(raw)) {
    const siteName = stringMeta(meta, "siteName") ?? "your assigned office";
    const distance = numberMeta(meta, "distanceMeters");
    const radius = numberMeta(meta, "radiusMeters");
    const accuracy = numberMeta(meta, "accuracyMeters");
    const details: Array<{ label: string; value: string }> = [{ label: "Office", value: siteName }];
    if (distance !== null) details.push({ label: "Your distance", value: `~${distance} m away` });
    if (radius !== null) details.push({ label: "Allowed radius", value: `${radius} m` });
    if (accuracy !== null) details.push({ label: "GPS accuracy", value: `±${accuracy} m` });

    const summary =
      distance !== null && radius !== null
        ? `You are about ${distance} m away from ${siteName}. Move within ${radius} m of the office premises and try again.`
        : `Your current location is outside ${siteName}. Move inside the office premises and try again.`;

    return {
      presentation: "critical",
      tone: "danger",
      badge: "LOCATION BLOCKED",
      title: "Outside Office Premises",
      message: summary,
      details,
      actionKind: "recheck_gps",
    };
  }

  if (code === "LOCATION_ACCURACY_TOO_LOW" || /accuracy is too coarse/i.test(raw)) {
    const accuracy = numberMeta(meta, "accuracyMeters");
    const maxAccuracy = numberMeta(meta, "maxAccuracyMeters") ?? 50;
    const details: Array<{ label: string; value: string }> = [
      { label: "Required", value: `≤ ${maxAccuracy} m` },
    ];
    if (accuracy !== null) details.unshift({ label: "Current GPS", value: `±${accuracy} m` });

    return {
      presentation: "critical",
      tone: "warn",
      badge: "WEAK GPS",
      title: "GPS Signal Too Weak",
      message:
        "Your phone could not lock a precise GPS fix for geofence verification. Step near a window or open area and recheck GPS.",
      details,
      actionKind: "recheck_gps",
    };
  }

  if (code === "BSSID_MISMATCH" || /office wi-fi/i.test(raw)) {
    const siteName = stringMeta(meta, "siteName") ?? "your office";
    return {
      presentation: "critical",
      tone: "warn",
      badge: "OFFICE WI-FI",
      title: "Office Wi-Fi Required",
      message: `Connect to the authorised Wi-Fi network at ${siteName} before punching.`,
      actionKind: "recheck_gps",
    };
  }

  if (code === "MOCK_LOCATION" || /mock location/i.test(raw)) {
    return {
      presentation: "critical",
      tone: "danger",
      badge: "SECURITY",
      title: "Mock Location Blocked",
      message:
        "Mock or spoofed GPS apps are blocked by policy. Turn off mock locations in Developer Options and retry.",
    };
  }

  if (
    code === "FACE_MISMATCH" ||
    code === "LIVENESS_FAILED" ||
    /face does not match|liveness/i.test(raw)
  ) {
    return {
      presentation: "critical",
      tone: "danger",
      badge: "FACE CHECK",
      title: "Face Verification Failed",
      message:
        "We could not confirm a live match against your enrolled face. Look straight at the front camera in good light and try again.",
      actionKind: "retry",
    };
  }

  if (code === "NO_FACE_ENROLLED" || /no active face|face template/i.test(raw)) {
    return {
      presentation: "critical",
      tone: "warn",
      badge: "SETUP NEEDED",
      title: "Face Not Enrolled",
      message: "Enrol your face on this phone first before punching or submitting leave.",
      actionKind: "enroll_face",
    };
  }

  if (
    code === "NO_ASSIGNED_SITE" ||
    /no office is assigned|assigned office is not active/i.test(raw)
  ) {
    return {
      presentation: "critical",
      tone: "warn",
      badge: "HR SETUP",
      title: "No Active Office Assigned",
      message: raw.charAt(0).toUpperCase() + raw.slice(1),
    };
  }

  if (shape.name === "LocationUnavailableError") {
    return {
      presentation: "critical",
      tone: "warn",
      badge: "LOCATION OFF",
      title: "Location Required",
      message: raw,
      actionKind: "recheck_gps",
    };
  }

  if (/no biometrics|fingerprint|biometric/i.test(raw) && !/cancel/i.test(raw)) {
    return {
      presentation: "critical",
      tone: "warn",
      badge: "BIOMETRICS",
      title: "Biometric Check Needed",
      message: raw,
      actionKind: "retry",
    };
  }

  if (shape.status === 0 || /cannot reach the server|network|timed out/i.test(raw)) {
    return {
      presentation: "toast",
      tone: "danger",
      badge: "CONNECTION",
      title: "Could Not Reach Server",
      message:
        "Check that your phone is on the same Wi-Fi / internet connection and that the server is running.",
      actionKind: "retry",
    };
  }

  const stageHint = context?.stage ? ` (${context.stage})` : "";
  return {
    presentation: "toast",
    tone: "danger",
    badge: "ERROR",
    title: `${context?.fallbackTitle ?? "Action Failed"}${stageHint}`,
    message: raw || "Something went wrong. Please try again.",
  };
}
