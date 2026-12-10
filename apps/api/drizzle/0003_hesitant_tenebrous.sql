ALTER TABLE "attendance_events" ALTER COLUMN "device_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_events" ALTER COLUMN "action_token_jti" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD COLUMN "source" text DEFAULT 'device' NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD COLUMN "manual_reason" text;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD COLUMN "recorded_by" uuid;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;