CREATE TABLE "inbox_state" (
	"issue_id" uuid PRIMARY KEY NOT NULL,
	"read_at" timestamp with time zone,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "inbox_state" ADD CONSTRAINT "inbox_state_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;