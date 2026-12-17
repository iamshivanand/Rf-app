import type { LocationProof } from "@rfapp/shared";
import * as Location from "expo-location";

export class LocationUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocationUnavailableError";
  }
}

export type PremisesProbeResult =
  | { status: "ok"; lat: number; lng: number; accuracyMeters: number }
  | { status: "services_off" }
  | { status: "permission_needed" }
  | { status: "timeout" };

/**
 * Lightweight pre-punch GPS check for the Punch screen premises card.
 *
 * Uses Balanced accuracy with a short timeout and does not trigger an OS
 * permission dialog on mount unless `requestPermission` is explicitly true.
 */
export async function probeLocationForBanner(options?: {
  requestPermission?: boolean;
}): Promise<PremisesProbeResult> {
  const services = await Location.hasServicesEnabledAsync();
  if (!services) return { status: "services_off" };

  const currentPerm = await Location.getForegroundPermissionsAsync();
  if (currentPerm.status !== "granted") {
    if (!options?.requestPermission) return { status: "permission_needed" };
    const requested = await Location.requestForegroundPermissionsAsync();
    if (requested.status !== "granted") return { status: "permission_needed" };
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const position = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("timeout")), 6_000);
      }),
    ]);
    return {
      status: "ok",
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracyMeters: Math.max(position.coords.accuracy ?? 0, 0),
    };
  } catch {
    const last = await Location.getLastKnownPositionAsync({ maxAge: 30_000 }).catch(() => null);
    if (last) {
      return {
        status: "ok",
        lat: last.coords.latitude,
        lng: last.coords.longitude,
        accuracyMeters: Math.max(last.coords.accuracy ?? 0, 0),
      };
    }
    return { status: "timeout" };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

/**
 * Capture a location proof for a step-up.
 *
 * The server independently re-checks the geofence, so everything here is
 * evidence, not authority. `isMocked` is the OS flag; a true value is an
 * automatic reject server-side.
 */
export async function captureLocation(): Promise<LocationProof> {
  const services = await Location.hasServicesEnabledAsync();
  if (!services) {
    throw new LocationUnavailableError("Turn on location services to continue.");
  }

  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== "granted") {
    throw new LocationUnavailableError(
      "Location permission is required to punch in or apply for leave.",
    );
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const position = await Promise.race([
    Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    }),
    new Promise<never>((_, reject) => {
      timeoutId = setTimeout(
        () =>
          reject(
            new LocationUnavailableError(
              "Location fix timed out. Move to an open area or check GPS and try again.",
            ),
          ),
        15_000,
      );
    }),
  ]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
  });

  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    accuracyMeters: Math.max(position.coords.accuracy ?? 0, 0),
    bssid: null,
    beaconId: null,
    isMocked: position.mocked ?? false,
    capturedAt: new Date().toISOString(),
  };
}
