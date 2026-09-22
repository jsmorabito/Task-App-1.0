ALTER TABLE "project_milestones" ADD COLUMN "sort_order" real DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Hand-added backfill: number each project's milestones in the order they were displayed before
-- (target date, undated last, then creation), so upgrading doesn't reshuffle anything.
UPDATE "project_milestones" AS m
SET "sort_order" = ordered.n
FROM (
  SELECT "id", row_number() OVER (
    PARTITION BY "project_id" ORDER BY "target_date" ASC NULLS LAST, "created_at" ASC
  ) AS n
  FROM "project_milestones"
) AS ordered
WHERE m."id" = ordered."id";
