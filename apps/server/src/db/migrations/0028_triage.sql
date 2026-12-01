CREATE TYPE "public"."team_kind" AS ENUM('team', 'intake');--> statement-breakpoint
ALTER TYPE "public"."state_type" ADD VALUE 'triage' BEFORE 'backlog';--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "triage_snoozed_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "triage_snoozed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "kind" "team_kind" DEFAULT 'team' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "teams_one_intake_idx" ON "teams" USING btree ("kind") WHERE "teams"."kind" = 'intake';