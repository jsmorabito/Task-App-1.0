# Tasks

## 1. Schema

- [x] 1.1 Add `recurrence_unit` pg enum (`day`, `week`, `month`, `year`) and `recurring_issues` table
      (team, title, description, priority, project, milestone, `intervalCount`, `intervalUnit`,
      `nextRunAt`, `active`, timestamps) plus `recurring_issue_labels` join table to `apps/server/src/db/schema.ts`,
      with Drizzle `relations()` entries mirroring `issues`/`issueLabels`; verify by running `pnpm db:generate`
      and confirming the generated migration only adds the new enum/tables (no unrelated diffs)
- [x] 1.2 Apply the migration to the local dev DB (`pnpm db:push` or restart the dev server) and verify
      `recurring_issues` and `recurring_issue_labels` exist via `pnpm db:studio` or `psql`

## 2. Server date-math helper

- [x] 2.1 Port the local-calendar date helpers needed server-side (`todayISO`, `addDays`, plus new
      `addWeeks`/`addMonths`/`addYears`) into a new `apps/server/src/lib/dates.ts`, adapted from
      `apps/web/src/lib/dates.ts`'s existing `toISODate`/`fromISODate`/`addDays`; verify with a small
      `node:test` unit test covering month/year rollover (e.g. Jan 31 + 1 month, leap-year Feb 29 + 1 year)

## 3. Service layer

- [x] 3.1 Add `createRecurringIssueInput`/`updateRecurringIssueInput` Zod schemas to `services/schemas.ts`
      (mirroring `createIssueInput`/`updateIssueInput`, plus `intervalCount: z.number().int().positive()`
      and `intervalUnit`), reusing the same `projectForMilestone`-style project/milestone consistency check
      described in design.md
- [x] 3.2 Create `services/recurring-issues.ts` with `createRecurringIssue`, `listRecurringIssues`,
      `updateRecurringIssue` (interval, stamped fields, `active` toggle), `deleteRecurringIssue`; verify
      with `node:test` unit tests covering: minimal creation, blank-title rejection, non-positive interval
      rejection, mismatched project/milestone rejection, pause/resume not backfilling (`nextRunAt` on
      resume is `max(nextRunAt, today)`)
- [x] 3.3 Implement `runDueRecurringIssues()` in the same module: selects active templates with
      `nextRunAt <= today`, and for each, in one transaction, calls `createIssue({ ...stamped, dueDate:
    nextRunAt }, 'recurring')` then advances `nextRunAt` by one interval from its previous value (single
      catch-up step, not a loop back to today); verify with a `node:test` (or the existing
      `TEST_DATABASE_URL`-gated Postgres integration pattern from `project-activity.db.test.ts`) covering:
      due template spawns exactly one issue and advances `nextRunAt`, not-yet-due template spawns nothing,
      a template whose `nextRunAt` is 3 intervals in the past spawns exactly one issue and advances by
      exactly one interval, an inactive template is skipped
- [x] 3.4 Create `services/recurring-runtime.ts` with `startRecurringRuntime()` (runs `runDueRecurringIssues()`
      once immediately, then every 5 minutes via `setInterval`) and `stopRecurringRuntime()` (clears the
      interval); wire both into `apps/server/src/main.ts` next to `startConnectors()`/`stopConnectors()`;
      verify by starting the dev server and confirming (via a log line or `console.error` trace) that it
      runs once at boot

## 4. tRPC

- [x] 4.1 Add `apps/server/src/trpc/routers/recurring-issue.ts` (`list`, `create`, `update`, `delete`,
      following `trpc/routers/issue.ts`'s shape) and register it on `appRouter`; verify with `pnpm typecheck`
      and a manual call from the web app once the UI lands (task 5)

## 5. Web — create dialog

- [x] 5.1 Add a "Repeat" toggle to `CreateIssueDialog` that, when on, replaces the due-date field with
      "First due" + interval controls (count input + unit picker: day/week/month/year) and swaps the
      submit button to "Create recurring issue" calling `trpc.recurringIssue.create` instead of
      `trpc.issue.create`; verify by creating a recurring template through the running dev server and
      confirming it appears via `trpc.recurringIssue.list` (no issue created yet)
- [x] 5.2 Add the same toggle as a chip to `CreateIssueSheet` (phone variant); verify at a mobile viewport
      width in the browser preview

## 6. Web — Settings management

- [x] 6.1 Add a "Recurring" section to the Settings page listing `trpc.recurringIssue.list` (title, team,
      "every N unit", next run date, active `Switch`, delete button), using existing `SettingsSection`/
      shadcn component patterns; verify by pausing, resuming, and deleting a template in the browser
      preview and confirming the list updates

## 7. Verification

- [x] 7.1 Run `pnpm typecheck` and `pnpm test` and confirm both pass
- [x] 7.2 Manually exercise the full flow against the dev server: create a recurring template with a
      first-due date of today and a 1-day interval, confirm no issue exists yet, wait for (or trigger) a
      runtime pass, confirm an issue is spawned due today with the template's fields and `source: 'recurring'`
      visible in its activity history, then confirm the template's next run advanced by one day
