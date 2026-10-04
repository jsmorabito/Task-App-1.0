-- Added without a default first, so existing rows stay null (unknown) instead of all reading "now".
ALTER TABLE "issue_labels" ADD COLUMN "applied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "issue_labels" ALTER COLUMN "applied_at" SET DEFAULT now();
