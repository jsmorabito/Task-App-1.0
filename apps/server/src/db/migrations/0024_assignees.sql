CREATE TYPE "public"."assignee_kind" AS ENUM('owner', 'agent');--> statement-breakpoint
CREATE TABLE "assignees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "assignee_kind" NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "assignees_name_idx" ON "assignees" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "assignees_one_owner_idx" ON "assignees" USING btree ("kind") WHERE "assignees"."kind" = 'owner';--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_assignee_id_assignees_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."assignees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issues_assignee_idx" ON "issues" USING btree ("assignee_id");--> statement-breakpoint
INSERT INTO "assignees" ("kind", "name") VALUES ('owner', 'Me');
