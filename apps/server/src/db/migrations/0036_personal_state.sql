CREATE TABLE "issue_subscriptions" (
	"issue_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"subscribed" boolean DEFAULT true NOT NULL,
	"since" timestamp with time zone,
	CONSTRAINT "issue_subscriptions_issue_id_user_id_pk" PRIMARY KEY("issue_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "favorites" DROP CONSTRAINT "favorites_issue_id_unique";--> statement-breakpoint
ALTER TABLE "favorites" DROP CONSTRAINT "favorites_project_id_unique";--> statement-breakpoint
ALTER TABLE "favorites" DROP CONSTRAINT "favorites_initiative_id_unique";--> statement-breakpoint
ALTER TABLE "favorites" DROP CONSTRAINT "favorites_team_id_unique";--> statement-breakpoint
ALTER TABLE "inbox_state" DROP CONSTRAINT "inbox_state_pkey";--> statement-breakpoint
ALTER TABLE "agent_chats" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "checklist_items" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "favorite_folders" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "favorites" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "inbox_state" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "issue_reminders" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "oauth_codes" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ADD COLUMN "user_id" uuid;--> statement-breakpoint
-- Hand-edited: what was shared until now becomes the workspace owner's; only the server owner could have
-- chats and connected apps.
UPDATE "checklist_items" SET "user_id" = "memberships"."user_id" FROM "memberships" WHERE "memberships"."workspace_id" = "checklist_items"."workspace_id" AND "memberships"."role" = 'owner';--> statement-breakpoint
UPDATE "favorite_folders" SET "user_id" = "memberships"."user_id" FROM "memberships" WHERE "memberships"."workspace_id" = "favorite_folders"."workspace_id" AND "memberships"."role" = 'owner';--> statement-breakpoint
UPDATE "favorites" SET "user_id" = "memberships"."user_id" FROM "memberships" WHERE "memberships"."workspace_id" = "favorites"."workspace_id" AND "memberships"."role" = 'owner';--> statement-breakpoint
UPDATE "inbox_state" SET "user_id" = "memberships"."user_id" FROM "issues", "memberships" WHERE "issues"."id" = "inbox_state"."issue_id" AND "memberships"."workspace_id" = "issues"."workspace_id" AND "memberships"."role" = 'owner';--> statement-breakpoint
UPDATE "issue_reminders" SET "user_id" = "memberships"."user_id" FROM "issues", "memberships" WHERE "issues"."id" = "issue_reminders"."issue_id" AND "memberships"."workspace_id" = "issues"."workspace_id" AND "memberships"."role" = 'owner';--> statement-breakpoint
UPDATE "agent_chats" SET "user_id" = (SELECT "id" FROM "users" WHERE "is_server_owner");--> statement-breakpoint
UPDATE "oauth_codes" SET "user_id" = (SELECT "id" FROM "users" WHERE "is_server_owner");--> statement-breakpoint
UPDATE "oauth_tokens" SET "user_id" = (SELECT "id" FROM "users" WHERE "is_server_owner");--> statement-breakpoint
-- The owner follows every issue there is, from its start, so their inbox stays as it was (see also the end).
INSERT INTO "issue_subscriptions" ("issue_id", "user_id") SELECT "issues"."id", "memberships"."user_id" FROM "issues" JOIN "memberships" ON "memberships"."workspace_id" = "issues"."workspace_id" AND "memberships"."role" = 'owner';--> statement-breakpoint
ALTER TABLE "agent_chats" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "checklist_items" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "favorite_folders" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "favorites" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "inbox_state" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "issue_reminders" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_codes" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "inbox_state" ADD CONSTRAINT "inbox_state_issue_id_user_id_pk" PRIMARY KEY("issue_id","user_id");--> statement-breakpoint
ALTER TABLE "issue_subscriptions" ADD CONSTRAINT "issue_subscriptions_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_subscriptions" ADD CONSTRAINT "issue_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_chats" ADD CONSTRAINT "agent_chats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_folders" ADD CONSTRAINT "favorite_folders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_state" ADD CONSTRAINT "inbox_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_reminders" ADD CONSTRAINT "issue_reminders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_codes" ADD CONSTRAINT "oauth_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ADD CONSTRAINT "oauth_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_issue_id_unique" UNIQUE("user_id","issue_id");--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_project_id_unique" UNIQUE("user_id","project_id");--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_initiative_id_unique" UNIQUE("user_id","initiative_id");--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_team_id_unique" UNIQUE("user_id","team_id");--> statement-breakpoint
-- What colleagues did by hand was never in the inbox before, so what they did up to now isn't news either.
-- Where that leaves nothing unread by the old rule, mark the issue read, and archived if it wasn't showing.
INSERT INTO "inbox_state" ("issue_id", "user_id", "read_at", "archived_at")
SELECT s."issue_id", s."user_id", now(), CASE WHEN old."shown" THEN m."archived_at" ELSE now() END
FROM "issue_subscriptions" s
LEFT JOIN "inbox_state" m ON m."issue_id" = s."issue_id" AND m."user_id" = s."user_id"
CROSS JOIN LATERAL (
	SELECT count(*) > 0 AS "shown", coalesce(bool_or(m."read_at" IS NULL OR e."at" > m."read_at"), false) AS "unread"
	FROM (
		SELECT "created_at" AS "at" FROM "issue_history" WHERE "issue_id" = s."issue_id" AND "source" NOT IN ('user', 'obsidian', 'recurring', 'agent-chat', 'triage-rule')
		UNION ALL
		SELECT "created_at" FROM "comments" WHERE "issue_id" = s."issue_id" AND "source" NOT IN ('user', 'obsidian', 'recurring', 'agent-chat', 'triage-rule')
		UNION ALL
		SELECT "remind_at" FROM "issue_reminders" WHERE "issue_id" = s."issue_id" AND "user_id" = s."user_id" AND "remind_at" <= now()
	) e
	WHERE m."archived_at" IS NULL OR e."at" > m."archived_at"
) old
WHERE NOT old."unread" AND (
	EXISTS (SELECT 1 FROM "issue_history" h WHERE h."issue_id" = s."issue_id" AND h."source" IN ('user', 'obsidian', 'agent-chat') AND h."user_id" <> s."user_id")
	OR EXISTS (SELECT 1 FROM "comments" c WHERE c."issue_id" = s."issue_id" AND c."source" IN ('user', 'obsidian', 'agent-chat') AND c."user_id" <> s."user_id")
)
ON CONFLICT ("issue_id", "user_id") DO UPDATE SET "read_at" = excluded."read_at", "archived_at" = excluded."archived_at";
