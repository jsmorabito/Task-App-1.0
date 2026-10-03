CREATE TABLE "favorites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"issue_id" uuid,
	"project_id" uuid,
	"initiative_id" uuid,
	"team_id" uuid,
	"sort_order" real DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorites_issue_id_unique" UNIQUE("issue_id"),
	CONSTRAINT "favorites_project_id_unique" UNIQUE("project_id"),
	CONSTRAINT "favorites_initiative_id_unique" UNIQUE("initiative_id"),
	CONSTRAINT "favorites_team_id_unique" UNIQUE("team_id"),
	CONSTRAINT "favorites_one_target" CHECK (num_nonnulls("favorites"."issue_id", "favorites"."project_id", "favorites"."initiative_id", "favorites"."team_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_initiative_id_initiatives_id_fk" FOREIGN KEY ("initiative_id") REFERENCES "public"."initiatives"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;