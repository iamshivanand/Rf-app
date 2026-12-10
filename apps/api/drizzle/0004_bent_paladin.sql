CREATE TABLE "payroll_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"period_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"employee_code" text NOT NULL,
	"employee_name" text NOT NULL,
	"days_present" numeric(6, 2) DEFAULT '0' NOT NULL,
	"days_leave" numeric(6, 2) DEFAULT '0' NOT NULL,
	"overlap_days" numeric(6, 2) DEFAULT '0' NOT NULL,
	"payable_days" numeric(6, 2) DEFAULT '0' NOT NULL,
	"days_manual" numeric(6, 2) DEFAULT '0' NOT NULL,
	"manual_corrections" integer DEFAULT 0 NOT NULL,
	"event_count" integer DEFAULT 0 NOT NULL,
	"first_in" timestamp with time zone,
	"last_out" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_period_id_payroll_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."payroll_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_entries_period_employee_uq" ON "payroll_entries" USING btree ("period_id","employee_id");--> statement-breakpoint
CREATE INDEX "payroll_entries_period_idx" ON "payroll_entries" USING btree ("tenant_id","period_id");