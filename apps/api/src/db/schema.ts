import type { PublicJwk } from "@rfapp/crypto";
import type { LocationProof, ShiftSegment } from "@rfapp/shared";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    status: text("status").notNull().default("active"),
    /**
     * Onboarding: HR creates the user as "invited" with no usable password.
     * Only the SHA-256 of the invite code is stored, and it is single-use.
     */
    inviteCodeHash: text("invite_code_hash"),
    inviteExpiresAt: timestamp("invite_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("users_tenant_email_uq").on(table.tenantId, table.email)],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.role] })],
);

export const sites = pgTable(
  "sites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    lat: numeric("lat", { precision: 9, scale: 6 }).notNull(),
    lng: numeric("lng", { precision: 9, scale: 6 }).notNull(),
    /**
     * Punch geofence. The product requires a tight 10-30 m radius; the check
     * constraint keeps it true even if a future client sends something else.
     */
    radiusMeters: integer("radius_meters").notNull().default(20),
    bssids: text("bssids").array().notNull().default(sql`'{}'::text[]`),
    /**
     * Optional polygon geofence (field-force areas, large plants). Array of
     * {lat,lng} vertices; when present it replaces the radius check for this
     * site. Mirrored into a PostGIS geography(Polygon) column by the API on
     * every write so the geofence query stays spatial.
     */
    polygon: jsonb("polygon").$type<Array<{ lat: number; lng: number }>>(),
    active: boolean("active").notNull().default(true),
  },
  (table) => [check("sites_radius_range", sql`${table.radiusMeters} between 10 and 30`)],
);

/**
 * Tenant-wide attendance automation. One row per tenant; absent means the
 * defaults (disabled, 18:30 UTC).
 */
export const attendanceSettings = pgTable(
  "attendance_settings",
  {
    tenantId: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    autoPunchOutEnabled: boolean("auto_punch_out_enabled").notNull().default(false),
    /** HH:MM in `timeZone`. */
    autoPunchOutTime: text("auto_punch_out_time").notNull().default("18:30"),
    /** IANA zone, e.g. Asia/Kolkata. */
    timeZone: text("time_zone").notNull().default("UTC"),
    /** 0 = Sunday … 6 = Saturday. Defaults to Sat + Sun. */
    weeklyOffDays: smallint("weekly_off_days").array().notNull().default(sql`'{0,6}'::smallint[]`),
    /**
     * Overtime formula: 'daily' credits minutes beyond each shift's daily
     * threshold; 'weekly' credits minutes beyond the weekly cap instead.
     */
    overtimeMode: text("overtime_mode").notNull().default("daily"),
    /** Weekly OT cap in minutes when overtime_mode = 'weekly' (default 48h). */
    overtimeWeeklyCapMinutes: integer("overtime_weekly_cap_minutes").notNull().default(2880),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id),
  },
  (table) => [
    check(
      "attendance_settings_time_format",
      sql`${table.autoPunchOutTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
    check("attendance_settings_ot_mode_valid", sql`${table.overtimeMode} in ('daily', 'weekly')`),
    check(
      "attendance_settings_ot_cap_valid",
      sql`${table.overtimeWeeklyCapMinutes} between 60 and 10080`,
    ),
  ],
);

export const shifts = pgTable(
  "shifts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** One to three working blocks; `end < start` means it crosses midnight. */
    segments: jsonb("segments").$type<ShiftSegment[]>().notNull(),
    graceMinutes: integer("grace_minutes").notNull().default(10),
    earlyExitGraceMinutes: integer("early_exit_grace_minutes").notNull().default(10),
    halfDayMinutes: integer("half_day_minutes").notNull().default(240),
    fullDayMinutes: integer("full_day_minutes").notNull().default(480),
    overtimeAfterMinutes: integer("overtime_after_minutes").notNull().default(480),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("shifts_tenant_name_uq").on(table.tenantId, table.name)],
);

export const holidays = pgTable(
  "holidays",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    name: text("name").notNull(),
  },
  (table) => [uniqueIndex("holidays_tenant_date_uq").on(table.tenantId, table.date)],
);

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    employeeCode: text("employee_code").notNull(),
    fullName: text("full_name").notNull(),
    managerId: uuid("manager_id"),
    siteId: uuid("site_id").references(() => sites.id),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("employees_tenant_code_uq").on(table.tenantId, table.employeeCode),
    uniqueIndex("employees_user_uq").on(table.userId),
  ],
);

export const shiftAssignments = pgTable(
  "shift_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "cascade" }),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("shift_assignments_emp_idx").on(table.tenantId, table.employeeId, table.effectiveFrom),
  ],
);

export const devices = pgTable(
  "devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull().default("android"),
    publicKeyJwk: jsonb("public_key_jwk").$type<PublicJwk>().notNull(),
    keyAttestationChain: jsonb("key_attestation_chain").$type<string[] | null>(),
    hardwareBacked: boolean("hardware_backed").notNull().default(false),
    /**
     * Server-side Key Attestation verification result: 'strongbox', 'tee',
     * 'software', 'none' (no chain), or 'invalid' (chain failed checks).
     */
    attestationLevel: text("attestation_level").notNull().default("none"),
    attestationVerifiedAt: timestamp("attestation_verified_at", { withTimezone: true }),
    playIntegrityVerdict: jsonb("play_integrity_verdict").$type<Record<string, unknown> | null>(),
    status: text("status").notNull().default("active"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("devices_user_idx").on(table.userId)],
);

export const biometricEnrollments = pgTable(
  "biometric_enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("face"),
    embedding: jsonb("embedding").$type<number[]>().notNull(),
    modelVersion: text("model_version").notNull(),
    quality: numeric("quality", { precision: 4, scale: 3 }),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("biometric_user_idx").on(table.userId, table.kind)],
);

export const actionTokens = pgTable("action_tokens", {
  jti: uuid("jti").primaryKey(),
  tenantId: uuid("tenant_id").notNull(),
  userId: uuid("user_id").notNull(),
  deviceId: uuid("device_id").notNull(),
  action: text("action").notNull(),
  payloadHash: text("payload_hash").notNull(),
  aal: smallint("aal").notNull().default(2),
  issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

export const attendanceEvents = pgTable(
  "attendance_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    employeeId: uuid("employee_id").notNull(),
    /** Null for HR manual corrections, which have no device proof. */
    deviceId: uuid("device_id"),
    eventType: text("event_type").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    aal: smallint("aal").notNull(),
    faceScore: numeric("face_score", { precision: 5, scale: 4 }),
    livenessScore: numeric("liveness_score", { precision: 5, scale: 4 }),
    location: jsonb("location").$type<LocationProof>(),
    inGeofence: boolean("in_geofence"),
    offlineVerified: boolean("offline_verified").notNull().default(false),
    /** Object-storage key of the liveness selfie (S3/R2). Null until stored. */
    selfieKey: text("selfie_key"),
    clientEventId: uuid("client_event_id").notNull(),
    payloadHash: text("payload_hash").notNull(),
    /** Null for HR manual corrections, which have no step-up proof. */
    actionTokenJti: uuid("action_token_jti"),
    prevHash: text("prev_hash"),
    hash: text("hash").notNull(),
    /** "device" (AAL2 punch) or "hr_manual" (portal correction). */
    source: text("source").notNull().default("device"),
    /** Why HR corrected the event. Mandatory for source = hr_manual. */
    manualReason: text("manual_reason"),
    /** HR user who recorded a manual correction. */
    recordedBy: uuid("recorded_by").references(() => users.id),
  },
  (table) => [
    uniqueIndex("attendance_events_idem_uq").on(table.tenantId, table.clientEventId),
    index("attendance_events_emp_idx").on(table.tenantId, table.employeeId, table.occurredAt),
  ],
);

export const refreshSessions = pgTable(
  "refresh_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The `jti` claim inside the signed refresh token. */
    jti: uuid("jti").notNull(),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Set when the token is rotated away or revoked; a revoked token is dead. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** The successor token, for reuse detection and session tracing. */
    replacedByJti: uuid("replaced_by_jti"),
  },
  (table) => [
    uniqueIndex("refresh_sessions_jti_uq").on(table.jti),
    index("refresh_sessions_user_idx").on(table.userId, table.expiresAt),
  ],
);

export const attendanceRegularisations = pgTable(
  "attendance_regularisations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    /** Local calendar date the correction applies to. */
    workDate: date("work_date").notNull(),
    /** Wall-clock HH:MM in the tenant time zone. At least one is present. */
    inTime: text("in_time"),
    outTime: text("out_time"),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    channel: text("channel").notNull().default("step_up"),
    clientRequestId: uuid("client_request_id").notNull(),
    payloadHash: text("payload_hash"),
    actionTokenJti: uuid("action_token_jti"),
    location: jsonb("location").$type<LocationProof>(),
    faceScore: numeric("face_score", { precision: 5, scale: 4 }),
    livenessScore: numeric("liveness_score", { precision: 5, scale: 4 }),
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: uuid("decided_by").references(() => employees.id),
    decisionNote: text("decision_note"),
    /** Attendance events appended when the correction was approved. */
    appliedEventIds: jsonb("applied_event_ids").$type<string[]>(),
  },
  (table) => [
    uniqueIndex("attendance_regularisations_idem_uq").on(table.tenantId, table.clientRequestId),
    index("attendance_regularisations_emp_idx").on(
      table.tenantId,
      table.employeeId,
      table.workDate,
    ),
    index("attendance_regularisations_status_idx").on(table.tenantId, table.status),
    check(
      "attendance_regularisations_status_valid",
      sql`${table.status} in ('pending', 'approved', 'rejected', 'cancelled')`,
    ),
    check(
      "attendance_regularisations_channel_valid",
      sql`${table.channel} in ('step_up', 'portal')`,
    ),
    check(
      "attendance_regularisations_times_valid",
      sql`(${table.inTime} is null or ${table.inTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') and (${table.outTime} is null or ${table.outTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') and (${table.inTime} is not null or ${table.outTime} is not null)`,
    ),
    check(
      "attendance_regularisations_channel_evidence",
      sql`(${table.channel} = 'step_up' and ${table.payloadHash} is not null and ${table.actionTokenJti} is not null) or (${table.channel} = 'portal' and ${table.payloadHash} is null and ${table.actionTokenJti} is null)`,
    ),
  ],
);

/**
 * One row per executed accrual/carry-forward run, so the scheduler can never
 * double-credit a period.
 */
export const leaveAccrualRuns = pgTable(
  "leave_accrual_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** 'monthly' credits a month; 'carry_forward' rolls a year over. */
    kind: text("kind").notNull(),
    /** 'YYYY-MM' for monthly runs, 'YYYY' for carry-forward runs. */
    period: text("period").notNull(),
    employeesTouched: integer("employees_touched").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("leave_accrual_runs_uq").on(table.tenantId, table.kind, table.period),
    check("leave_accrual_runs_kind_valid", sql`${table.kind} in ('monthly', 'carry_forward')`),
  ],
);

/** Days exchanged for payout. Reduces the available balance permanently. */
export const leaveEncashments = pgTable(
  "leave_encashments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    leaveTypeId: uuid("leave_type_id")
      .notNull()
      .references(() => leaveTypes.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    days: numeric("days", { precision: 5, scale: 1 }).notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by").references(() => users.id),
  },
  (table) => [index("leave_encashments_emp_idx").on(table.tenantId, table.employeeId, table.year)],
);

/**
 * Per-day shift override, written when an approved shift swap or a manual
 * rota change needs one specific date to differ from the standing
 * date-ranged assignment.
 */
export const shiftOverrides = pgTable(
  "shift_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    /** Local calendar date this override applies to. */
    workDate: date("work_date").notNull(),
    /** The shift to work that day. Null = day off (weekly-off override). */
    shiftId: uuid("shift_id").references(() => shifts.id, { onDelete: "cascade" }),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by").references(() => users.id),
  },
  (table) => [
    uniqueIndex("shift_overrides_uq").on(table.tenantId, table.employeeId, table.workDate),
  ],
);

/**
 * Shift swap between two employees: the requester gives their shift on
 * `requesterDate` to the target, and (when `targetDate` is set) takes the
 * target's shift on that date. Needs the target's consent, then HR approval.
 */
export const shiftSwaps = pgTable(
  "shift_swaps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    targetId: uuid("target_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    requesterDate: date("requester_date").notNull(),
    targetDate: date("target_date"),
    reason: text("reason").notNull(),
    /** Target consent: 'pending' | 'accepted' | 'declined'. */
    targetDecision: text("target_decision").notNull().default("pending"),
    targetDecidedAt: timestamp("target_decided_at", { withTimezone: true }),
    status: text("status").notNull().default("pending"),
    channel: text("channel").notNull().default("step_up"),
    clientRequestId: uuid("client_request_id").notNull(),
    payloadHash: text("payload_hash"),
    actionTokenJti: uuid("action_token_jti"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: uuid("decided_by").references(() => employees.id),
    decisionNote: text("decision_note"),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("shift_swaps_idem_uq").on(table.tenantId, table.clientRequestId),
    index("shift_swaps_target_idx").on(table.tenantId, table.targetId, table.status),
    index("shift_swaps_status_idx").on(table.tenantId, table.status),
    check(
      "shift_swaps_status_valid",
      sql`${table.status} in ('pending', 'approved', 'rejected', 'cancelled')`,
    ),
    check(
      "shift_swaps_target_valid",
      sql`${table.targetDecision} in ('pending', 'accepted', 'declined')`,
    ),
    check(
      "shift_swaps_channel_evidence",
      sql`(${table.channel} = 'step_up' and ${table.payloadHash} is not null and ${table.actionTokenJti} is not null) or (${table.channel} = 'portal' and ${table.payloadHash} is null and ${table.actionTokenJti} is null)`,
    ),
  ],
);

export const leaveTypes = pgTable(
  "leave_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    /** Annual entitlement. Zero means "no quota" (e.g. unpaid leave). */
    annualQuotaDays: numeric("annual_quota_days", { precision: 5, scale: 1 })
      .notNull()
      .default("0"),
    requiresApproval: boolean("requires_approval").notNull().default(true),
    /**
     * Accrual policy: 'none' books the annual quota up front (current
     * behaviour), 'monthly' adds `accrualDays` each month, 'annual' adds the
     * quota on Jan 1. Default keeps existing tenants unchanged.
     */
    accrualFrequency: text("accrual_frequency").notNull().default("none"),
    accrualDays: numeric("accrual_days", { precision: 5, scale: 2 }).notNull().default("0"),
    /** Max days of available balance carried into the new year. */
    carryForwardCap: numeric("carry_forward_cap", { precision: 5, scale: 1 })
      .notNull()
      .default("0"),
    /** Days can be exchanged for payout by HR (see leave_encashments). */
    encashable: boolean("encashable").notNull().default(false),
    active: boolean("active").notNull().default(true),
  },
  (table) => [uniqueIndex("leave_types_tenant_code_uq").on(table.tenantId, table.code)],
);

export const leaveBalances = pgTable(
  "leave_balances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    leaveTypeId: uuid("leave_type_id")
      .notNull()
      .references(() => leaveTypes.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    entitledDays: numeric("entitled_days", { precision: 5, scale: 1 }).notNull().default("0"),
    usedDays: numeric("used_days", { precision: 5, scale: 1 }).notNull().default("0"),
    pendingDays: numeric("pending_days", { precision: 5, scale: 1 }).notNull().default("0"),
    /** Available balance carried in from the previous year. */
    carriedInDays: numeric("carried_in_days", { precision: 5, scale: 1 }).notNull().default("0"),
  },
  (table) => [
    uniqueIndex("leave_balances_uq").on(
      table.tenantId,
      table.employeeId,
      table.leaveTypeId,
      table.year,
    ),
  ],
);

export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    leaveTypeId: uuid("leave_type_id")
      .notNull()
      .references(() => leaveTypes.id),
    fromDate: date("from_date").notNull(),
    toDate: date("to_date").notNull(),
    halfDay: boolean("half_day").notNull().default(false),
    days: numeric("days", { precision: 5, scale: 1 }).notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: uuid("decided_by").references(() => employees.id),
    decisionNote: text("decision_note"),
    /** Manager -> HR chain: manager, hr, or done once a final decision lands. */
    approvalStage: text("approval_stage").notNull().default("hr"),
    managerDecidedAt: timestamp("manager_decided_at", { withTimezone: true }),
    managerDecidedBy: uuid("manager_decided_by").references(() => employees.id),
    managerNote: text("manager_note"),
    /** Idempotency key supplied by the device. */
    clientRequestId: uuid("client_request_id").notNull(),
    /** `step_up` for the AAL2 app path, `portal` for the AAL1 browser path. */
    channel: text("channel").notNull().default("step_up"),
    /** Hash of the exact request body the action token was bound to. Null for portal. */
    payloadHash: text("payload_hash"),
    actionTokenJti: uuid("action_token_jti"),
    /** AAL2 evidence: location is recorded, never used to block leave. */
    location: jsonb("location").$type<LocationProof>(),
    faceScore: numeric("face_score", { precision: 5, scale: 4 }),
    livenessScore: numeric("liveness_score", { precision: 5, scale: 4 }),
  },
  (table) => [
    uniqueIndex("leave_requests_idem_uq").on(table.tenantId, table.clientRequestId),
    index("leave_requests_employee_idx").on(table.tenantId, table.employeeId, table.fromDate),
    index("leave_requests_status_idx").on(table.tenantId, table.status),
    check("leave_requests_channel_valid", sql`${table.channel} in ('step_up', 'portal')`),
    check("leave_requests_stage_valid", sql`${table.approvalStage} in ('manager', 'hr', 'done')`),
    // A portal row must never look like biometric evidence, and a step-up row
    // must never be missing it. This makes the assurance level inspectable.
    check(
      "leave_requests_channel_evidence",
      sql`(${table.channel} = 'step_up' and ${table.payloadHash} is not null and ${table.actionTokenJti} is not null) or (${table.channel} = 'portal' and ${table.payloadHash} is null and ${table.actionTokenJti} is null)`,
    ),
  ],
);

export const payrollPeriods = pgTable(
  "payroll_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    status: text("status").notNull().default("open"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: uuid("locked_by"),
  },
  (table) => [
    uniqueIndex("payroll_periods_uq").on(table.tenantId, table.periodStart, table.periodEnd),
  ],
);

/**
 * Immutable per-employee snapshot written when a period is locked.
 *
 * Names and codes are copied at lock time: renaming an employee or changing
 * their site later must not rewrite a month that has already been paid. The
 * rows are replaced only by an audited super-admin re-open.
 */
export const payrollEntries = pgTable(
  "payroll_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => payrollPeriods.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    employeeCode: text("employee_code").notNull(),
    employeeName: text("employee_name").notNull(),
    daysPresent: numeric("days_present", { precision: 6, scale: 2 }).notNull().default("0"),
    daysLeave: numeric("days_leave", { precision: 6, scale: 2 }).notNull().default("0"),
    overlapDays: numeric("overlap_days", { precision: 6, scale: 2 }).notNull().default("0"),
    payableDays: numeric("payable_days", { precision: 6, scale: 2 }).notNull().default("0"),
    /** Working days not covered by punches or approved leave (unpaid). */
    lopDays: numeric("lop_days", { precision: 6, scale: 2 }).notNull().default("0"),
    /** Overtime minutes under the tenant's daily/weekly OT formula. */
    overtimeMinutes: integer("overtime_minutes").notNull().default(0),
    daysManual: numeric("days_manual", { precision: 6, scale: 2 }).notNull().default("0"),
    manualCorrections: integer("manual_corrections").notNull().default(0),
    eventCount: integer("event_count").notNull().default(0),
    firstIn: timestamp("first_in", { withTimezone: true }),
    lastOut: timestamp("last_out", { withTimezone: true }),
    grossEarnings: numeric("gross_earnings", { precision: 12, scale: 2 }).notNull().default("0"),
    basicEarned: numeric("basic_earned", { precision: 12, scale: 2 }).notNull().default("0"),
    hraEarned: numeric("hra_earned", { precision: 12, scale: 2 }).notNull().default("0"),
    allowancesEarned: numeric("allowances_earned", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    overtimePay: numeric("overtime_pay", { precision: 12, scale: 2 }).notNull().default("0"),
    lopDeduction: numeric("lop_deduction", { precision: 12, scale: 2 }).notNull().default("0"),
    pfEmployee: numeric("pf_employee", { precision: 12, scale: 2 }).notNull().default("0"),
    pfEmployer: numeric("pf_employer", { precision: 12, scale: 2 }).notNull().default("0"),
    esiEmployee: numeric("esi_employee", { precision: 12, scale: 2 }).notNull().default("0"),
    esiEmployer: numeric("esi_employer", { precision: 12, scale: 2 }).notNull().default("0"),
    professionalTax: numeric("professional_tax", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    tds: numeric("tds", { precision: 12, scale: 2 }).notNull().default("0"),
    totalDeductions: numeric("total_deductions", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    netPay: numeric("net_pay", { precision: 12, scale: 2 }).notNull().default("0"),
    bankAccountNumber: text("bank_account_number"),
    bankIfsc: text("bank_ifsc"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payroll_entries_period_employee_uq").on(table.periodId, table.employeeId),
    index("payroll_entries_period_idx").on(table.tenantId, table.periodId),
  ],
);

export const salaryStructures = pgTable(
  "salary_structures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    effectiveFrom: date("effective_from").notNull().default("2020-01-01"),
    basicMonthly: numeric("basic_monthly", { precision: 12, scale: 2 }).notNull().default("0"),
    hraMonthly: numeric("hra_monthly", { precision: 12, scale: 2 }).notNull().default("0"),
    specialAllowanceMonthly: numeric("special_allowance_monthly", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    otherAllowanceMonthly: numeric("other_allowance_monthly", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    pfApplicable: boolean("pf_applicable").notNull().default(true),
    pfWageCap: boolean("pf_wage_cap").notNull().default(true),
    esiApplicable: boolean("esi_applicable").notNull().default(true),
    ptApplicable: boolean("pt_applicable").notNull().default(true),
    tdsMonthlyOverride: numeric("tds_monthly_override", { precision: 12, scale: 2 }),
    overtimeHourlyRate: numeric("overtime_hourly_rate", { precision: 10, scale: 2 }),
    bankAccountNumber: text("bank_account_number"),
    bankIfsc: text("bank_ifsc"),
    bankName: text("bank_name"),
    pan: text("pan"),
    uan: text("uan"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id),
  },
  (table) => [uniqueIndex("salary_structures_tenant_emp_uq").on(table.tenantId, table.employeeId)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    actorId: uuid("actor_id"),
    /** Request source IP, captured by the request-context middleware. */
    ip: text("ip"),
    action: text("action").notNull(),
    resource: text("resource").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown> | null>(),
    prevHash: text("prev_hash"),
    hash: text("hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("audit_tenant_created_idx").on(table.tenantId, table.createdAt)],
);

export const schema = {
  tenants,
  users,
  userRoles,
  sites,
  attendanceSettings,
  employees,
  devices,
  biometricEnrollments,
  actionTokens,
  attendanceEvents,
  leaveTypes,
  leaveBalances,
  leaveRequests,
  payrollPeriods,
  payrollEntries,
  salaryStructures,
  auditLog,
};

export type Schema = typeof schema;
