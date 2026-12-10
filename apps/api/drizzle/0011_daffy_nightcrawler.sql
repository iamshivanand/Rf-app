CREATE TABLE "leave_accrual_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"period" text NOT NULL,
	"employees_touched" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_accrual_runs_kind_valid" CHECK ("leave_accrual_runs"."kind" in ('monthly', 'carry_forward'))
);
--> statement-breakpoint
CREATE TABLE "leave_encashments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"leave_type_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"days" numeric(5, 1) NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid
);
--> statement-breakpoint
CREATE TABLE "shift_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"work_date" date NOT NULL,
	"shift_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid
);
--> statement-breakpoint
CREATE TABLE "shift_swaps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"requester_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"requester_date" date NOT NULL,
	"target_date" date,
	"reason" text NOT NULL,
	"target_decision" text DEFAULT 'pending' NOT NULL,
	"target_decided_at" timestamp with time zone,
	"status" text DEFAULT 'pending' NOT NULL,
	"channel" text DEFAULT 'step_up' NOT NULL,
	"client_request_id" uuid NOT NULL,
	"payload_hash" text,
	"action_token_jti" uuid,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"decision_note" text,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_swaps_status_valid" CHECK ("shift_swaps"."status" in ('pending', 'approved', 'rejected', 'cancelled')),
	CONSTRAINT "shift_swaps_target_valid" CHECK ("shift_swaps"."target_decision" in ('pending', 'accepted', 'declined')),
	CONSTRAINT "shift_swaps_channel_evidence" CHECK (("shift_swaps"."channel" = 'step_up' and "shift_swaps"."payload_hash" is not null and "shift_swaps"."action_token_jti" is not null) or ("shift_swaps"."channel" = 'portal' and "shift_swaps"."payload_hash" is null and "shift_swaps"."action_token_jti" is null))
);
--> statement-breakpoint
ALTER TABLE "attendance_events" ADD COLUMN "selfie_key" text;--> statement-breakpoint
ALTER TABLE "attendance_settings" ADD COLUMN "overtime_mode" text DEFAULT 'daily' NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_settings" ADD COLUMN "overtime_weekly_cap_minutes" integer DEFAULT 2880 NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "ip" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "attestation_level" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "attestation_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leave_balances" ADD COLUMN "carried_in_days" numeric(5, 1) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "accrual_frequency" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "accrual_days" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "carry_forward_cap" numeric(5, 1) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "encashable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_entries" ADD COLUMN "lop_days" numeric(6, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_entries" ADD COLUMN "overtime_minutes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "polygon" jsonb;--> statement-breakpoint
ALTER TABLE "leave_accrual_runs" ADD CONSTRAINT "leave_accrual_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_leave_type_id_leave_types_id_fk" FOREIGN KEY ("leave_type_id") REFERENCES "public"."leave_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_overrides" ADD CONSTRAINT "shift_overrides_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_overrides" ADD CONSTRAINT "shift_overrides_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_overrides" ADD CONSTRAINT "shift_overrides_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_overrides" ADD CONSTRAINT "shift_overrides_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_swaps" ADD CONSTRAINT "shift_swaps_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_swaps" ADD CONSTRAINT "shift_swaps_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_swaps" ADD CONSTRAINT "shift_swaps_target_id_employees_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_swaps" ADD CONSTRAINT "shift_swaps_decided_by_employees_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "leave_accrual_runs_uq" ON "leave_accrual_runs" USING btree ("tenant_id","kind","period");--> statement-breakpoint
CREATE INDEX "leave_encashments_emp_idx" ON "leave_encashments" USING btree ("tenant_id","employee_id","year");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_overrides_uq" ON "shift_overrides" USING btree ("tenant_id","employee_id","work_date");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_swaps_idem_uq" ON "shift_swaps" USING btree ("tenant_id","client_request_id");--> statement-breakpoint
CREATE INDEX "shift_swaps_target_idx" ON "shift_swaps" USING btree ("tenant_id","target_id","status");--> statement-breakpoint
CREATE INDEX "shift_swaps_status_idx" ON "shift_swaps" USING btree ("tenant_id","status");--> statement-breakpoint
ALTER TABLE "attendance_settings" ADD CONSTRAINT "attendance_settings_ot_mode_valid" CHECK ("attendance_settings"."overtime_mode" in ('daily', 'weekly'));--> statement-breakpoint
ALTER TABLE "attendance_settings" ADD CONSTRAINT "attendance_settings_ot_cap_valid" CHECK ("attendance_settings"."overtime_weekly_cap_minutes" between 60 and 10080);--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "postgis";--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "geog_point" geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint("lng"::double precision, "lat"::double precision), 4326)::geography) STORED;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "geog_polygon" geography(Polygon, 4326);--> statement-breakpoint
UPDATE "sites" AS s
SET "geog_polygon" = ring.geog
FROM (
  SELECT s2.id,
         ST_SetSRID(ST_MakePolygon(ST_AddPoint(
           ST_MakeLine(ST_SetSRID(ST_MakePoint((pts.v ->> 'lng')::double precision, (pts.v ->> 'lat')::double precision), 4326) ORDER BY pts.o),
           (SELECT ST_SetSRID(ST_MakePoint((j.v ->> 'lng')::double precision, (j.v ->> 'lat')::double precision), 4326)
            FROM jsonb_array_elements(s2.polygon) WITH ORDINALITY AS j(v, o)
            WHERE j.o = 1)
         )), 4326)::geography AS geog
  FROM "sites" s2
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s2.polygon, '[]'::jsonb)) WITH ORDINALITY AS pts(v, o)
  GROUP BY s2.id, s2.polygon
  HAVING count(*) >= 3
) AS ring
WHERE s.id = ring.id;--> statement-breakpoint
CREATE INDEX "sites_geog_point_idx" ON "sites" USING gist ("geog_point");--> statement-breakpoint
CREATE INDEX "sites_geog_polygon_idx" ON "sites" USING gist ("geog_polygon");