import { Inject, Injectable } from "@nestjs/common";
import type { LocationProof } from "@rfapp/shared";
import { sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";

const EARTH_RADIUS_METERS = 6_371_000;

/** Great-circle distance between two coordinates, in metres. */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface PresenceResult {
  inGeofence: boolean;
  siteId: string | null;
  /** True when the tenant has Wi-Fi BSSIDs configured for the matched site. */
  bssidRequired: boolean;
  bssidMatched: boolean;
  /** True when the match came from a polygon (ST_Contains) not the radius. */
  polygonMatch: boolean;
  /** Final decision used by geofence_required actions. */
  accepted: boolean;
}

interface SpatialRow {
  id: string;
  radius_meters: number;
  bssids: string[];
  has_polygon: boolean;
}

const asRows = (result: unknown): SpatialRow[] => {
  if (Array.isArray(result)) return result as SpatialRow[];
  return ((result as { rows?: SpatialRow[] }).rows ?? []) as SpatialRow[];
};

@Injectable()
export class GeofenceService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * Resolve the caller's location against a geofence.
   *
   * Matching runs in PostGIS: a site with a polygon uses `ST_Contains`, every
   * other site uses `ST_DWithin` on its geography point with the site radius.
   * One indexed spatial query replaces per-site haversine maths. When
   * `employeeSiteId` is supplied (the punch path) only that one office is
   * considered: a punch must happen at the office the employee is actually
   * assigned to, not at any other tenant site they happen to walk past.
   *
   * If PostGIS is somehow unavailable the caller gets an explicit error —
   * silently falling back to JS maths would hide a broken deployment.
   */
  async evaluate(
    tenantId: string,
    location: LocationProof,
    employeeSiteId?: string | null,
  ): Promise<PresenceResult> {
    const pointSql = sql`ST_SetSRID(ST_MakePoint(${location.lng}::double precision, ${location.lat}::double precision), 4326)::geography`;
    const scopeSql = employeeSiteId ? sql` and s.id = ${employeeSiteId}::uuid` : sql``;

    const result = await this.db.execute(sql`
      SELECT s.id,
             s.radius_meters,
             s.bssids,
             (s.geog_polygon IS NOT NULL) AS has_polygon
      FROM sites s
      WHERE s.tenant_id = ${tenantId}::uuid
        AND s.active = true
        AND (
          (s.geog_polygon IS NOT NULL AND ST_Contains(s.geog_polygon::geometry, ${pointSql}::geometry))
          OR
          (s.geog_polygon IS NULL AND ST_DWithin(s.geog_point, ${pointSql}, s.radius_meters))
        )${scopeSql}
      ORDER BY s.radius_meters ASC
      LIMIT 1
    `);

    const match = asRows(result)[0];

    if (!match) {
      return {
        inGeofence: false,
        siteId: null,
        bssidRequired: false,
        bssidMatched: false,
        polygonMatch: false,
        accepted: false,
      };
    }

    const bssidRequired = match.bssids.length > 0;
    const bssidMatched =
      bssidRequired && Boolean(location.bssid) && match.bssids.includes(location.bssid ?? "");

    // Physical presence requires the geofence, and — when the tenant has
    // configured office Wi-Fi — either a matching BSSID or a beacon.
    const accepted = !bssidRequired || bssidMatched || Boolean(location.beaconId);

    return {
      inGeofence: true,
      siteId: match.id,
      bssidRequired,
      bssidMatched,
      polygonMatch: match.has_polygon,
      accepted,
    };
  }
}
