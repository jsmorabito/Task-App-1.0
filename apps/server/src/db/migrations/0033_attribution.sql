ALTER TABLE "comments" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "issue_history" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "project_comments" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "project_updates" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_history" ADD CONSTRAINT "issue_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_comments" ADD CONSTRAINT "project_comments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_updates" ADD CONSTRAINT "project_updates_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- What was done before accounts, by hand or through Claude, the agent chat or Obsidian, was the owner's.
UPDATE "comments" SET "user_id" = (SELECT "id" FROM "users" WHERE "role" = 'owner') WHERE "source" IN ('user', 'mcp', 'agent-chat', 'obsidian');--> statement-breakpoint
UPDATE "issue_history" SET "user_id" = (SELECT "id" FROM "users" WHERE "role" = 'owner') WHERE "source" IN ('user', 'mcp', 'agent-chat', 'obsidian');--> statement-breakpoint
UPDATE "project_comments" SET "user_id" = (SELECT "id" FROM "users" WHERE "role" = 'owner') WHERE "source" IN ('user', 'mcp', 'agent-chat', 'obsidian');--> statement-breakpoint
UPDATE "project_updates" SET "user_id" = (SELECT "id" FROM "users" WHERE "role" = 'owner') WHERE "source" IN ('user', 'mcp', 'agent-chat', 'obsidian');
