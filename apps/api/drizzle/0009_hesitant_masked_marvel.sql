CREATE TABLE "attendance_regularisations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"work_date" date NOT NULL,
	"in_time" text,
	"out_time" text,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"channel" text DEFAULT 'step_up' NOT NULL,
	"client_request_id" uuid NOT NULL,
	"payload_hash" text,
	"action_token_jti" uuid,
	"location" jsonb,
	"face_score" numeric(5, 4),
	"liveness_score" numeric(5, 4),
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"decision_note" text,
	"applied_event_ids" jsonb,
	CONSTRAINT "attendance_regularisations_status_valid" CHECK ("attendance_regularisations"."status" in ('pending', 'approved', 'rejected', 'cancelled')),
	CONSTRAINT "attendance_regularisations_channel_valid" CHECK ("attendance_regularisations"."channel" in ('step_up', 'portal')),
	CONSTRAINT "attendance_regularisations_times_valid" CHECK (("attendance_regularisations"."in_time" is null or "attendance_regularisations"."in_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') and ("attendance_regularisations"."out_time" is null or "attendance_regularisations"."out_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') and ("attendance_regularisations"."in_time" is not null or "attendance_regularisations"."out_time" is not null)),
	CONSTRAINT "attendance_regularisations_channel_evidence" CHECK (("attendance_regularisations"."channel" = 'step_up' and "attendance_regularisations"."payload_hash" is not null and "attendance_regularisations"."action_token_jti" is not null) or ("attendance_regularisations"."channel" = 'portal' and "attendance_regularisations"."payload_hash" is null and "attendance_regularisations"."action_token_jti" is null))
);
--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "approval_stage" text DEFAULT 'hr' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "manager_decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "manager_decided_by" uuid;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "manager_note" text;--> statement-breakpoint
ALTER TABLE "attendance_regularisations" ADD CONSTRAINT "attendance_regularisations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_regularisations" ADD CONSTRAINT "attendance_regularisations_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_regularisations" ADD CONSTRAINT "attendance_regularisations_decided_by_employees_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_regularisations_idem_uq" ON "attendance_regularisations" USING btree ("tenant_id","client_request_id");--> statement-breakpoint
CREATE INDEX "attendance_regularisations_emp_idx" ON "attendance_regularisations" USING btree ("tenant_id","employee_id","work_date");--> statement-breakpoint
CREATE INDEX "attendance_regularisations_status_idx" ON "attendance_regularisations" USING btree ("tenant_id","status");--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_manager_decided_by_employees_id_fk" FOREIGN KEY ("manager_decided_by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_stage_valid" CHECK ("leave_requests"."approval_stage" in ('manager', 'hr', 'done'));