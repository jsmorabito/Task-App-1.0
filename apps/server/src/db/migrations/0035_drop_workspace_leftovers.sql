-- Hand-written: removes what migration 0034 kept for the version before it, which schema.ts never had.
-- With two workspaces, a default would file a row in the wrong one without a word.
DROP TRIGGER "legacy_membership_to_user" ON "memberships";--> statement-breakpoint
DROP TRIGGER "legacy_user_to_membership" ON "users";--> statement-breakpoint
DROP FUNCTION "legacy_membership_to_user"();--> statement-breakpoint
DROP FUNCTION "legacy_user_to_membership"();--> statement-breakpoint
DROP INDEX "legacy_connector_state_idx";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "deactivated_at";--> statement-breakpoint
ALTER TABLE "agent_chats" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "assignees" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "checklist_items" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "connector_state" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "external_links" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "favorite_folders" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "favorites" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "initiative_labels" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "initiatives" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "issues" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "oauth_codes" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "teams" ALTER COLUMN "workspace_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "account_links" ALTER COLUMN "workspace_id" DROP DEFAULT;
