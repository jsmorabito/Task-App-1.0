CREATE TYPE "public"."recurrence_unit" AS ENUM('day', 'week', 'month', 'year');--> statement-breakpoint
CREATE TABLE "recurring_issue_labels" (
	"recurring_issue_id" uuid NOT NULL,
	"label_id" uuid NOT NULL,
	CONSTRAINT "recurring_issue_labels_recurring_issue_id_label_id_pk" PRIMARY KEY("recurring_issue_id","label_id")
);
--> statement-breakpoint
CREATE TABLE "recurring_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"priority" integer DEFAULT 0 NOT NULL,
	"project_id" uuid,
	"milestone_id" uuid,
	"interval_count" integer DEFAULT 1 NOT NULL,
	"interval_unit" "recurrence_unit" NOT NULL,
	"next_run_at" date NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "recurring_issue_labels" ADD CONSTRAINT "recurring_issue_labels_recurring_issue_id_recurring_issues_id_fk" FOREIGN KEY ("recurring_issue_id") REFERENCES "public"."recurring_issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_issue_labels" ADD CONSTRAINT "recurring_issue_labels_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."labels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_issues" ADD CONSTRAINT "recurring_issues_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_issues" ADD CONSTRAINT "recurring_issues_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_issues" ADD CONSTRAINT "recurring_issues_milestone_id_project_milestones_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."project_milestones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recurring_issues_next_run_idx" ON "recurring_issues" USING btree ("next_run_at");--> statement-breakpoint
CREATE INDEX "recurring_issues_project_idx" ON "recurring_issues" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "recurring_issues_milestone_idx" ON "recurring_issues" USING btree ("milestone_id");