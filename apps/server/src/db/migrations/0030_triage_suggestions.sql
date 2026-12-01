CREATE TABLE "triage_suggestions" (
	"issue_id" uuid PRIMARY KEY NOT NULL,
	"input_hash" text NOT NULL,
	"status" text NOT NULL,
	"team_id" uuid,
	"team_reason" text,
	"labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"duplicates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"model" text,
	"dismissed_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "triage_suggestions" ADD CONSTRAINT "triage_suggestions_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "triage_suggestions" ADD CONSTRAINT "triage_suggestions_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Full-text search over issues, for triage suggestions' duplicate candidates (hand-written: an
-- expression index drizzle-kit doesn't model). `simple`: no stemming dictionary to pick.
CREATE INDEX IF NOT EXISTS "issues_fts_idx" ON "issues" USING gin (to_tsvector('simple', "title" || ' ' || coalesce("description", '')));
