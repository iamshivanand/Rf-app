import { z } from "zod";
import { IsoDateTime, Uuid } from "./auth.js";

/**
 * Office locations and attendance automation.
 *
 * A punch is only accepted inside the employee's assigned office. The radius is
 * deliberately small (10–30 m): the geofence is a proof of physical presence,
 * not a city-level hint. The upper bound leaves room for ordinary GPS error at
 * the edge of a small office, while still keeping the fence building-scale.
 * Both bounds are enforced here and by a database check constraint, so a later
 * client or script cannot widen it silently.
 */

export const SITE_RADIUS_MIN_METERS = 10;
export const SITE_RADIUS_MAX_METERS = 30;

export const SiteRadiusMeters = z
  .number()
  .int()
  .min(SITE_RADIUS_MIN_METERS)
  .max(SITE_RADIUS_MAX_METERS);

const Latitude = z.number().min(-90).max(90);
const Longitude = z.number().min(-180).max(180);

/**
 * Polygon geofence vertices (3-24 points, WGS84). When a site has a polygon,
 * membership is `ST_Contains` on that polygon instead of the radius check —
 * used for field-force areas and irregular building footprints.
 */
export const SitePolygon = z
  .array(z.object({ lat: Latitude, lng: Longitude }))
  .min(3)
  .max(24);

export type SitePolygon = z.infer<typeof SitePolygon>;

export const CreateSiteRequest = z.object({
  name: z.string().trim().min(1).max(120),
  lat: Latitude,
  lng: Longitude,
  radiusMeters: SiteRadiusMeters.default(20),
  /** Optional polygon boundary; replaces the radius check when present. */
  polygon: SitePolygon.nullish(),
});

export type CreateSiteRequest = z.infer<typeof CreateSiteRequest>;

export const UpdateSiteRequest = z
  .object({
    name: z.string().trim().min(1).max(120),
    lat: Latitude,
    lng: Longitude,
    radiusMeters: SiteRadiusMeters,
    active: z.boolean(),
    polygon: SitePolygon.nullish(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "at least one field is required");

export type UpdateSiteRequest = z.infer<typeof UpdateSiteRequest>;

export const SiteView = z.object({
  id: Uuid,
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  radiusMeters: z.number().int(),
  active: z.boolean(),
  /** Active employees currently assigned to this office. */
  employeeCount: z.number().int(),
  polygon: z.array(z.object({ lat: z.number(), lng: z.number() })).nullish(),
  /** True when this site uses the polygon (not the radius) as its fence. */
  hasPolygon: z.boolean(),
});

export type SiteView = z.infer<typeof SiteView>;

/** 24-hour HH:MM in the tenant's configured time zone. */
export const AutoPunchOutTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:MM in 24-hour time");

export const UpdateAttendanceSettingsRequest = z.object({
  enabled: z.boolean(),
  time: AutoPunchOutTime,
  /** IANA zone such as Asia/Kolkata. Validated against Intl on the server. */
  timeZone: z.string().trim().min(1).max(64),
  /** Overtime formula: per-shift daily threshold or weekly cap. */
  overtimeMode: z.enum(["daily", "weekly"]).default("daily"),
  /** Weekly cap in minutes (60..10080) used when overtimeMode = weekly. */
  overtimeWeeklyCapMinutes: z.number().int().min(60).max(10_080).default(2880),
});

export type UpdateAttendanceSettingsRequest = z.infer<typeof UpdateAttendanceSettingsRequest>;

export const AttendanceSettingsView = z.object({
  enabled: z.boolean(),
  time: z.string(),
  timeZone: z.string(),
  overtimeMode: z.enum(["daily", "weekly"]).default("daily"),
  overtimeWeeklyCapMinutes: z.number().int().default(2880),
  updatedAt: IsoDateTime.nullable(),
  updatedByName: z.string().nullable(),
});

export type AttendanceSettingsView = z.infer<typeof AttendanceSettingsView>;

export const AutoPunchOutRunResponse = z.object({
  /** Days on which at least one session was closed. */
  days: z.number().int(),
  /** OUT events appended by this run. */
  employees: z.number().int(),
});

export type AutoPunchOutRunResponse = z.infer<typeof AutoPunchOutRunResponse>;
