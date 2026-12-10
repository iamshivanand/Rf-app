CREATE TABLE "attendance_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"auto_punch_out_enabled" boolean DEFAULT false NOT NULL,
	"auto_punch_out_time" text DEFAULT '18:30' NOT NULL,
	"time_zone" text DEFAULT 'UTC' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "attendance_settings_time_format" CHECK ("attendance_settings"."auto_punch_out_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
--> statement-breakpoint
ALTER TABLE "sites" ALTER COLUMN "radius_meters" SET DEFAULT 15;--> statement-breakpoint
-- Existing demo sites used a 500 m radius; clamp them into the new 10–20 m
-- product range before the check constraint below is added.
UPDATE "sites" SET "radius_meters" = 15 WHERE "radius_meters" < 10 OR "radius_meters" > 20;--> statement-breakpoint
ALTER TABLE "attendance_settings" ADD CONSTRAINT "attendance_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_settings" ADD CONSTRAINT "attendance_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_radius_range" CHECK ("sites"."radius_meters" between 10 and 20);