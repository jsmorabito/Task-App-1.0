CREATE TABLE "memberships" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "user_role" NOT NULL,
	"deactivated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
-- Hand-edited: everything there is belongs to the first workspace. Its id is fixed (FIRST_WORKSPACE in
-- services/scope.ts).
INSERT INTO "workspaces" ("id", "slug", "name") VALUES ('00000000-0000-4000-8000-000000000001', 'main', 'Tasks');--> statement-breakpoint
ALTER TABLE "assignees" DROP CONSTRAINT "assignees_user_id_unique";--> statement-breakpoint
ALTER TABLE "external_links" DROP CONSTRAINT "external_links_source_external_id_unique";--> statement-breakpoint
ALTER TABLE "teams" DROP CONSTRAINT "teams_key_unique";--> statement-breakpoint
ALTER TABLE "issues" DROP CONSTRAINT "issues_team_id_teams_id_fk";--> statement-breakpoint
DROP INDEX "users_one_owner_idx";--> statement-breakpoint
DROP INDEX "assignees_name_idx";--> statement-breakpoint
DROP INDEX "initiative_labels_name_idx";--> statement-breakpoint
DROP INDEX "teams_one_intake_idx";--> statement-breakpoint
ALTER TABLE "connector_state" DROP CONSTRAINT "connector_state_pkey";--> statement-breakpoint
-- The default stays for one release: the previous version, which serves until this one is up and is what a
-- rollback starts, doesn't name a workspace. In this version the type of an insert requires one.
ALTER TABLE "agent_chats" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "assignees" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "checklist_items" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "connector_state" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "external_links" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "favorite_folders" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "favorites" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "initiative_labels" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "initiatives" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_codes" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "workspace_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "account_links" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "is_server_owner" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Role and access move to the membership; suspended everywhere is the new `users.suspended_at`.
INSERT INTO "memberships" ("workspace_id", "user_id", "role", "deactivated_at", "created_at")
SELECT '00000000-0000-4000-8000-000000000001', "id", "role", "deactivated_at", "created_at" FROM "users";--> statement-breakpoint
UPDATE "users" SET "is_server_owner" = true WHERE "role" = 'owner';--> statement-breakpoint
UPDATE "account_links" SET "workspace_id" = '00000000-0000-4000-8000-000000000001' WHERE "kind" = 'invite';--> statement-breakpoint
-- Kept for the previous version, for one release: `users.role` and `users.deactivated_at`, equal to the
-- first workspace's membership whichever version writes. This version never sets a role on `users`, so a
-- role there means the previous one added the account. Remove all of it, and the defaults above, before a
-- second workspace can exist (openspec/changes/multiple-workspaces, task 3.0).
ALTER TABLE "users" ALTER COLUMN "role" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "account_links" ALTER COLUMN "workspace_id" SET DEFAULT '00000000-0000-4000-8000-000000000001';--> statement-breakpoint
CREATE UNIQUE INDEX "legacy_connector_state_idx" ON "connector_state" USING btree ("connector_id");--> statement-breakpoint
CREATE FUNCTION "legacy_membership_to_user"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
	UPDATE public."users" SET "role" = NEW."role", "deactivated_at" = NEW."deactivated_at" WHERE "id" = NEW."user_id";
	RETURN NULL;
END $$;--> statement-breakpoint
CREATE FUNCTION "legacy_user_to_membership"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
	INSERT INTO public."memberships" ("workspace_id", "user_id", "role", "deactivated_at")
	VALUES ('00000000-0000-4000-8000-000000000001', NEW."id", NEW."role", NEW."deactivated_at")
	ON CONFLICT ("workspace_id", "user_id") DO UPDATE
	SET "role" = EXCLUDED."role", "deactivated_at" = EXCLUDED."deactivated_at";
	RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER "legacy_membership_to_user" AFTER INSERT OR UPDATE ON "memberships" FOR EACH ROW
WHEN (pg_trigger_depth() = 0 AND NEW."workspace_id" = '00000000-0000-4000-8000-000000000001')
EXECUTE FUNCTION "legacy_membership_to_user"();--> statement-breakpoint
CREATE TRIGGER "legacy_user_to_membership" AFTER INSERT OR UPDATE OF "role", "deactivated_at" ON "users" FOR EACH ROW
WHEN (pg_trigger_depth() = 0 AND NEW."role" IS NOT NULL)
EXECUTE FUNCTION "legacy_user_to_membership"();--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_id_workspace_id_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
ALTER TABLE "connector_state" ADD CONSTRAINT "connector_state_workspace_id_connector_id_pk" PRIMARY KEY("workspace_id","connector_id");--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memberships_user_idx" ON "memberships" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_one_owner_idx" ON "memberships" USING btree ("workspace_id") WHERE "memberships"."role" = 'owner';--> statement-breakpoint
ALTER TABLE "account_links" ADD CONSTRAINT "account_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_chats" ADD CONSTRAINT "agent_chats_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignees" ADD CONSTRAINT "assignees_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_state" ADD CONSTRAINT "connector_state_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_links" ADD CONSTRAINT "external_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_folders" ADD CONSTRAINT "favorite_folders_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "initiative_labels" ADD CONSTRAINT "initiative_labels_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "initiatives" ADD CONSTRAINT "initiatives_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_team_workspace_fk" FOREIGN KEY ("team_id","workspace_id") REFERENCES "public"."teams"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_codes" ADD CONSTRAINT "oauth_codes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ADD CONSTRAINT "oauth_tokens_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issues_workspace_idx" ON "issues" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_one_server_owner_idx" ON "users" USING btree ("is_server_owner") WHERE "users"."is_server_owner";--> statement-breakpoint
CREATE UNIQUE INDEX "assignees_name_idx" ON "assignees" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "initiative_labels_name_idx" ON "initiative_labels" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "teams_one_intake_idx" ON "teams" USING btree ("workspace_id") WHERE "teams"."kind" = 'intake';--> statement-breakpoint
ALTER TABLE "assignees" ADD CONSTRAINT "assignees_workspace_id_user_id_unique" UNIQUE("workspace_id","user_id");--> statement-breakpoint
ALTER TABLE "external_links" ADD CONSTRAINT "external_links_workspace_id_source_external_id_unique" UNIQUE("workspace_id","source","external_id");--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_workspace_id_key_unique" UNIQUE("workspace_id","key");
