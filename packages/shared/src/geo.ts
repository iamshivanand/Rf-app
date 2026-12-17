const EARTH_RADIUS_METERS = 6_371_000;

/** Great-circle distance between two WGS-84 coordinates, in metres. */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface AssignedSiteSummary {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

export type StepUpErrorCode =
  | "OUTSIDE_GEOFENCE"
  | "LOCATION_ACCURACY_TOO_LOW"
  | "MOCK_LOCATION"
  | "FACE_MISMATCH"
  | "LIVENESS_FAILED"
  | "NO_FACE_ENROLLED"
  | "NO_ASSIGNED_SITE"
  | "BSSID_MISMATCH";
