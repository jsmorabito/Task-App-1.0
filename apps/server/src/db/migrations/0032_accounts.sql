CREATE TYPE "public"."account_link_kind" AS ENUM('invite', 'reset');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('owner', 'admin', 'member');--> statement-breakpoint
CREATE TABLE "account_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "account_link_kind" NOT NULL,
	"token_hash" text NOT NULL,
	"email" text,
	"role" "user_role",
	"user_id" uuid,
	"created_by" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_links_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text,
	"password_hash" text,
	"role" "user_role" NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"seed_hash" text,
	"deactivated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Hand-edited: rename the value in place (drizzle-kit would rebuild the type and fail on existing rows).
DROP INDEX "assignees_one_owner_idx";--> statement-breakpoint
ALTER TYPE "public"."assignee_kind" RENAME VALUE 'owner' TO 'person';--> statement-breakpoint
ALTER TABLE "assignees" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "account_links" ADD CONSTRAINT "account_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_links" ADD CONSTRAINT "account_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "users_one_owner_idx" ON "users" USING btree ("role") WHERE "users"."role" = 'owner';--> statement-breakpoint
ALTER TABLE "assignees" ADD CONSTRAINT "assignees_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignees" ADD CONSTRAINT "assignees_user_id_unique" UNIQUE("user_id");--> statement-breakpoint
-- The existing owner becomes the first account. Its password is copied from OWNER_PASSWORD_HASH at boot
-- (services/users.ts), since a migration can't read the environment.
INSERT INTO "users" ("role") VALUES ('owner');--> statement-breakpoint
UPDATE "assignees" SET "user_id" = (SELECT "id" FROM "users" WHERE "role" = 'owner') WHERE "kind" = 'person';--> statement-breakpoint
ALTER TABLE "assignees" ADD CONSTRAINT "assignees_person_has_user" CHECK (("assignees"."kind" = 'person') = ("assignees"."user_id" is not null));