ALTER TABLE "sites" DROP CONSTRAINT "sites_radius_range";--> statement-breakpoint
ALTER TABLE "sites" ALTER COLUMN "radius_meters" SET DEFAULT 20;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_radius_range" CHECK ("sites"."radius_meters" between 10 and 30);