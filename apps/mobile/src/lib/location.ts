import type { LocationProof } from "@rfapp/shared";
import * as Location from "expo-location";

export class LocationUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocationUnavailableError";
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

  const position = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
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
