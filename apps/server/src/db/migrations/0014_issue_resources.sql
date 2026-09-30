CREATE TABLE "issue_resources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"issue_id" uuid NOT NULL,
	"url" text NOT NULL,
	"title" text,
	"description" text,
	"icon_url" text,
	"source" text DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issue_resources_issue_id_url_unique" UNIQUE("issue_id","url")
);
--> statement-breakpoint
ALTER TABLE "issue_resources" ADD CONSTRAINT "issue_resources_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;