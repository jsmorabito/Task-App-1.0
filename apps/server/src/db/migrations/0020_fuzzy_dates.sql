CREATE TYPE "public"."date_resolution" AS ENUM('day', 'month', 'quarter', 'half', 'year');--> statement-breakpoint
ALTER TABLE "initiatives" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "initiatives" ADD COLUMN "start_resolution" date_resolution DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "initiatives" ADD COLUMN "target_resolution" date_resolution DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "target_date" date;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "target_resolution" date_resolution DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "start_resolution" date_resolution DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "target_resolution" date_resolution DEFAULT 'day' NOT NULL;