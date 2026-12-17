import { Inject, Injectable } from "@nestjs/common";
import { haversineMeters, type LocationProof } from "@rfapp/shared";
import { sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";

export { haversineMeters };

export interface PresenceResult {
  inGeofence: boolean;
  siteId: string | null;
  siteName?: string | null;
  distanceMeters?: number | null;
  radiusMeters?: number | null;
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
  name?: string | null;
  radius_meters: number;
  bssids: string[];
  has_polygon: boolean;
}

interface DistanceDiagnosticRow {
  name: string;
  radius_meters: number;
  distance_meters: number | null;
}

const asRows = <T = SpatialRow>(result: unknown): T[] => {
  if (Array.isArray(result)) return result as T[];
  return ((result as { rows?: T[] }).rows ?? []) as T[];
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
             s.name,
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
      let siteName: string | null = null;
      let distanceMeters: number | null = null;
      let radiusMeters: number | null = null;

      if (employeeSiteId) {
        const diagResult = await this.db.execute(sql`
          SELECT s.name,
                 s.radius_meters,
                 ROUND(ST_Distance(s.geog_point, ${pointSql}))::int AS distance_meters
          FROM sites s
          WHERE s.tenant_id = ${tenantId}::uuid
            AND s.id = ${employeeSiteId}::uuid
            AND s.active = true
          LIMIT 1
        `);
        const diag = asRows<DistanceDiagnosticRow>(diagResult)[0];
        if (diag) {
          siteName = diag.name;
          radiusMeters = diag.radius_meters;
          distanceMeters = diag.distance_meters;
        }
      }

      return {
        inGeofence: false,
        siteId: null,
        siteName,
        distanceMeters,
        radiusMeters,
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
    // configured office Wi-Fi — a matching BSSID.
    const accepted = !bssidRequired || bssidMatched;

    return {
      inGeofence: true,
      siteId: match.id,
      siteName: match.name ?? null,
      distanceMeters: 0,
      radiusMeters: match.radius_meters,
      bssidRequired,
      bssidMatched,
      polygonMatch: match.has_polygon,
      accepted,
    };
  }
}
