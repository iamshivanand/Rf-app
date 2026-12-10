ALTER TABLE "users" ADD COLUMN "invite_code_hash" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "invite_expires_at" timestamp with time zone;