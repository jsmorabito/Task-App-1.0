import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { TriageAction, TriageCondition, TriageRuleConflict } from '../db/schema';
import type { Actor } from './actor';
import { BadRequestError, NotFoundError } from './errors';
import { assignableId, resolveAssignee } from './assignees';
import { updateIssueTx } from './issues';
import { liveProject, liveProjectById } from './live-projects';
import type { Scope } from './scope';
import { inWorkspace, ofWorkspaceTeam } from './scoped';
import type {
  CreateTriageRuleInput,
  TriageActionInput,
  TriageConditionInput,
  UpdateTriageRuleInput,
} from './schemas';
import { resolveState, resolveTeam } from './teams';
import { plan, type RuleConflict, type RuleFacts } from './triage-rules-match';

const { assignees, issueHistory, issueLabels, issues, labels, projects, teams, triageRules } =
  schema;
const { workflowStates } = schema;

/*
 * Triage rules (OpenSpec: triage-rules). Each triage queue — a team's, or the workspace's (the
 * intake team's row) — has an ordered list. They run when an issue *enters* a triage status
 * (`createIssueTx` / `updateIssueTx` call `runTriageRules`), inside that transaction, and change it
 * through `updateIssueTx` with source `triage-rule`, so history, events and label resolution are the
 * usual ones. A route into another team's triage enters triage there, which runs that team's rules
 * through the same hook; `run.visited` stops cycles. Matching and planning are pure
 * (`triage-rules-match.ts`).
 */

export const RULE_SOURCE = 'triage-rule';
const ruleActor = ({ workspaceId }: Scope): Actor => ({
  workspaceId,
  source: RULE_SOURCE,
  userId: null,
});

/** Threaded through the issue writers so a chain of routes shares one guard. */
export type RuleRun = { visited: Set<string> };

const PRIORITY_NAMES = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];

// --- Queues -------------------------------------------------------------------------------------

/** The queue a rule list belongs to: a team by id/key, else the workspace's (the intake team). */
async function queueTeam(ex: Executor, ref: { teamId?: string; teamKey?: string }, scope: Scope) {
  if (ref.teamId || ref.teamKey) {
    const team = await resolveTeam(ex, ref, scope);
    return team;
  }
  const [intake] = await ex
    .select()
    .from(teams)
    .where(and(inWorkspace(teams, scope), eq(teams.kind, 'intake')));
  if (!intake) throw new BadRequestError('Turn on the workspace triage first');
  return intake;
}

async function hasTriage(ex: Executor, teamId: string) {
  const [s] = await ex
    .select({ id: workflowStates.id })
    .from(workflowStates)
    .where(and(eq(workflowStates.teamId, teamId), eq(workflowStates.type, 'triage')));
  return !!s;
}

/** Rules are edited only while their queue exists (its triage is on); they are kept while off. */
async function assertQueueOn(ex: Executor, team: { id: string; kind: string; key: string }) {
  if (await hasTriage(ex, team.id)) return;
  throw new BadRequestError(
    team.kind === 'intake'
      ? 'Turn on the workspace triage to edit its rules'
      : `Turn on triage for ${team.key} to edit its rules`,
  );
}

// --- Reading ------------------------------------------------------------------------------------

/** A stored action plus the names the UI and MCP show (null = the target is gone). */
export type ActionView = TriageAction & {
  teamKey?: string | null;
  teamName?: string | null;
  stateName?: string | null;
  projectName?: string | null;
  assigneeName?: string | null;
};

async function describeActions(ex: Executor, rows: { actions: TriageAction[] }[], scope: Scope) {
  const all = rows.flatMap((r) => r.actions);
  const ids = (pick: (a: TriageAction) => string | null | undefined) => [
    ...new Set(all.map(pick).filter((x): x is string => !!x)),
  ];
  const teamIds = ids((a) => (a.type === 'route' ? a.teamId : null));
  const stateIds = ids((a) => (a.type === 'accept' ? a.stateId : null));
  const projectIds = ids((a) => (a.type === 'project' ? a.projectId : null));
  const assigneeIds = ids((a) => (a.type === 'assignee' ? a.assigneeId : null));
  const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
  const [ts, ss, ps, as] = await Promise.all([
    teamIds.length
      ? ex
          .select({ id: teams.id, key: teams.key, name: teams.name })
          .from(teams)
          .where(and(inArray(teams.id, teamIds), inWorkspace(teams, scope)))
      : [],
    stateIds.length
      ? ex
          .select({ id: workflowStates.id, name: workflowStates.name })
          .from(workflowStates)
          .where(
            and(
              inArray(workflowStates.id, stateIds),
              ofWorkspaceTeam(workflowStates.teamId, scope),
            ),
          )
      : [],
    projectIds.length
      ? ex
          .select({ id: projects.id, name: projects.name })
          .from(projects)
          .where(and(inArray(projects.id, projectIds), liveProject(scope)))
      : [],
    assigneeIds.length
      ? ex
          .select({ id: assignees.id, name: assignees.name })
          .from(assignees)
          .where(and(inArray(assignees.id, assigneeIds), inWorkspace(assignees, scope)))
      : [],
  ]);
  const [tm, sm, pm, am] = [byId(ts), byId(ss), byId(ps), byId(as)];
  return (actions: TriageAction[]): ActionView[] =>
    actions.map((a) => {
      switch (a.type) {
        case 'route': {
          const t = tm.get(a.teamId);
          return { ...a, teamKey: t?.key ?? null, teamName: t?.name ?? null };
        }
        case 'accept':
          return a.stateId ? { ...a, stateName: sm.get(a.stateId)?.name ?? null } : a;
        case 'project':
          return a.projectId ? { ...a, projectName: pm.get(a.projectId)?.name ?? null } : a;
        case 'assignee':
          return a.assigneeId ? { ...a, assigneeName: am.get(a.assigneeId)?.name ?? null } : a;
        default:
          return a;
      }
    });
}

/** A queue's rules in order, with names for their targets. */
export async function listRules(ref: { teamId?: string; teamKey?: string }, scope: Scope) {
  const team = await queueTeam(db, ref, scope);
  const rows = await db
    .select()
    .from(triageRules)
    .where(eq(triageRules.teamId, team.id))
    .orderBy(asc(triageRules.position), asc(triageRules.createdAt));
  const describe = await describeActions(db, rows, scope);
  return {
    team: { id: team.id, key: team.key, name: team.name, kind: team.kind },
    enabled: await hasTriage(db, team.id),
    rules: rows.map((r) => ({ ...r, actions: describe(r.actions) })),
  };
}

// --- Writing ------------------------------------------------------------------------------------

const normalizeConditions = (input: TriageConditionInput[]): TriageCondition[] =>
  input.map((c) => ({ ...c, anyOf: [...new Set<string | number>(c.anyOf)] }) as TriageCondition);

/** Input (ids or names) → stored actions (ids), validated against the rule's queue. */
async function normalizeActions(
  ex: Executor,
  queue: { id: string; kind: string },
  input: TriageActionInput[],
  actor: Actor,
): Promise<TriageAction[]> {
  const out: TriageAction[] = [];
  const routes = input.filter((a) => a.type === 'route').length;
  if (routes > 1) throw new BadRequestError('A rule can route to one team');
  for (const a of input) {
    switch (a.type) {
      case 'route': {
        if (!a.teamId && !a.teamKey) throw new BadRequestError('Route to which team?');
        const team = await resolveTeam(ex, { teamId: a.teamId, teamKey: a.teamKey }, actor);
        if (team.kind === 'intake') throw new BadRequestError('Route it to a team');
        if (team.id === queue.id) throw new BadRequestError("A rule can't route to its own team");
        out.push({ type: 'route', teamId: team.id });
        break;
      }
      case 'addLabels':
        out.push({ type: 'addLabels', names: [...new Set(a.names)] });
        break;
      case 'priority':
        out.push({ type: 'priority', value: a.value });
        break;
      case 'assignee': {
        let assigneeId: string | null = null;
        if (a.assigneeId) {
          const [row] = await ex
            .select({ id: assignees.id })
            .from(assignees)
            .where(and(eq(assignees.id, a.assigneeId), inWorkspace(assignees, actor)));
          if (!row) throw new NotFoundError('Unknown assignee');
          assigneeId = row.id;
        } else if (a.assignee) {
          // Never creates an agent: a typo in a rule would quietly make one.
          assigneeId = await resolveAssignee(ex, a.assignee, actor, { create: false });
        }
        out.push({ type: 'assignee', assigneeId });
        break;
      }
      case 'project': {
        let projectId: string | null = null;
        if (a.projectId) {
          const [row] = await ex
            .select({ id: projects.id })
            .from(projects)
            .where(liveProjectById(a.projectId, actor));
          if (!row) throw new NotFoundError('Unknown project');
          projectId = row.id;
        } else if (a.project) {
          const found = await ex
            .select({ id: projects.id })
            .from(projects)
            // Exact (case-insensitive) name: `ilike` would read % and _ as wildcards.
            .where(and(sql`lower(${projects.name}) = lower(${a.project})`, liveProject(actor)));
          if (found.length !== 1)
            throw new BadRequestError(
              found.length
                ? `Several projects are called ${a.project}`
                : `No project called ${a.project}`,
            );
          projectId = found[0]!.id;
        }
        out.push({ type: 'project', projectId });
        break;
      }
      case 'accept': {
        if (queue.kind === 'intake') {
          if (!routes)
            throw new BadRequestError('A workspace rule can accept only along with a route');
          if (a.stateId || a.state)
            throw new BadRequestError('An accept with a route goes to the team’s default status');
          out.push({ type: 'accept' });
          break;
        }
        if (!a.stateId && !a.state) {
          out.push({ type: 'accept' });
          break;
        }
        const state = await resolveState(ex, queue.id, { stateId: a.stateId, state: a.state });
        if (state.teamId !== queue.id) throw new BadRequestError('That status is another team’s');
        if (state.type === 'triage')
          throw new BadRequestError('Accept into a status outside triage');
        out.push({ type: 'accept', stateId: state.id });
        break;
      }
    }
  }
  if (!out.length) throw new BadRequestError('A rule needs at least one action');
  return out;
}

export async function createRule(input: CreateTriageRuleInput, actor: Actor) {
  const id = await db.transaction(async (tx) => {
    const team = await queueTeam(tx, input, actor);
    await assertQueueOn(tx, team);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'triage-rules:' + team.id}))`);
    const [{ next }] = (await tx
      .select({ next: sql<number>`coalesce(max(${triageRules.position}), 0) + 1` })
      .from(triageRules)
      .where(eq(triageRules.teamId, team.id))) as [{ next: number }];
    const [row] = await tx
      .insert(triageRules)
      .values({
        teamId: team.id,
        position: Number(next),
        name: input.name,
        enabled: input.enabled ?? true,
        conditions: normalizeConditions(input.conditions),
        actions: await normalizeActions(tx, team, input.actions, actor),
      })
      .returning({ id: triageRules.id });
    return row!.id;
  });
  return getRule(id, actor);
}

async function ruleRow(ex: Executor, id: string, scope: Scope) {
  const [row] = await ex
    .select()
    .from(triageRules)
    .where(and(eq(triageRules.id, id), ofWorkspaceTeam(triageRules.teamId, scope)));
  if (!row) throw new NotFoundError('Triage rule not found');
  const [team] = await ex.select().from(teams).where(eq(teams.id, row.teamId));
  return { row, team: team! };
}

export async function getRule(id: string, scope: Scope) {
  const { row } = await ruleRow(db, id, scope);
  const describe = await describeActions(db, [row], scope);
  return { ...row, actions: describe(row.actions) };
}

export async function updateRule(input: UpdateTriageRuleInput, actor: Actor) {
  await db.transaction(async (tx) => {
    const { row, team } = await ruleRow(tx, input.id, actor);
    await assertQueueOn(tx, team);
    const set: Partial<typeof triageRules.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.enabled !== undefined) set.enabled = input.enabled;
    if (input.conditions) set.conditions = normalizeConditions(input.conditions);
    if (input.actions) set.actions = await normalizeActions(tx, team, input.actions, actor);
    // An edited rule starts clean: its last conflict was about the old version.
    if (input.conditions || input.actions) set.lastConflict = null;
    await tx.update(triageRules).set(set).where(eq(triageRules.id, row.id));
  });
  return getRule(input.id, actor);
}

/** `ids` is the queue's whole list in the new order (like `reorderMilestones`). */
export async function reorderRules(
  input: { teamId?: string; teamKey?: string; ids: string[] },
  scope: Scope,
) {
  await db.transaction(async (tx) => {
    const team = await queueTeam(tx, input, scope);
    await assertQueueOn(tx, team);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'triage-rules:' + team.id}))`);
    const rows = await tx
      .select({ id: triageRules.id })
      .from(triageRules)
      .where(eq(triageRules.teamId, team.id));
    const have = new Set(rows.map((r) => r.id));
    if (input.ids.length !== have.size || !input.ids.every((id) => have.delete(id))) {
      throw new BadRequestError("Reorder with the queue's whole list of rules");
    }
    for (const [i, id] of input.ids.entries()) {
      await tx
        .update(triageRules)
        .set({ position: i + 1 })
        .where(eq(triageRules.id, id));
    }
  });
  return listRules(input, scope);
}

/** Web only (MCP has no delete tools). */
export async function deleteRule(id: string, scope: Scope) {
  await db.transaction(async (tx) => {
    const { team } = await ruleRow(tx, id, scope);
    await assertQueueOn(tx, team);
    await tx.delete(triageRules).where(eq(triageRules.id, id));
  });
}

// --- Running ------------------------------------------------------------------------------------

/** What rules test: who created the issue (its `created` row; none = before history = the owner). */
async function factsOf(ex: Executor, issueId: string): Promise<RuleFacts & { teamId: string }> {
  const [issue] = await ex.select().from(issues).where(eq(issues.id, issueId));
  const [created] = await ex
    .select({ source: issueHistory.source })
    .from(issueHistory)
    .where(and(eq(issueHistory.issueId, issueId), eq(issueHistory.field, 'created')))
    .limit(1);
  const names = await ex
    .select({ name: labels.name })
    .from(issueLabels)
    .innerJoin(labels, eq(labels.id, issueLabels.labelId))
    .where(eq(issueLabels.issueId, issueId));
  return {
    teamId: issue!.teamId,
    source: created?.source ?? 'user',
    title: issue!.title,
    description: issue!.description,
    labels: names.map((n) => n.name),
    priority: issue!.priority,
  };
}

const conflict = (issue: { id: string; identifier: string }, message: string) =>
  ({
    issueId: issue.id,
    identifier: issue.identifier,
    message,
    at: new Date().toISOString(),
  }) satisfies TriageRuleConflict;

/** "Skipped priority Low: an earlier rule set High", with names for ids. */
async function conflictMessage(ex: Executor, c: RuleConflict, scope: Scope) {
  if (c.field === 'team') {
    const [t] = await ex
      .select({ name: teams.name })
      .from(teams)
      .where(and(eq(teams.id, c.skipped as string), inWorkspace(teams, scope)));
    return `Skipped the route to ${t?.name ?? 'a deleted team'}: an earlier rule accepted it`;
  }
  const name = async (v: unknown): Promise<string> => {
    if (v === null || v === undefined) {
      return c.field === 'status' ? 'the default status' : `no ${c.field}`;
    }
    if (c.field === 'priority') return PRIORITY_NAMES[v as number] ?? String(v);
    const id = v as string;
    const table =
      c.field === 'assignee'
        ? { t: assignees, n: assignees.name, i: assignees.id }
        : c.field === 'project'
          ? { t: projects, n: projects.name, i: projects.id }
          : { t: workflowStates, n: workflowStates.name, i: workflowStates.id };
    const [row] = await ex
      .select({ name: table.n })
      .from(table.t)
      // A trashed project reads as removed (`liveProject`).
      .where(
        c.field === 'project'
          ? liveProjectById(id, scope)
          : and(
              eq(table.i, id),
              c.field === 'assignee'
                ? inWorkspace(assignees, scope)
                : ofWorkspaceTeam(workflowStates.teamId, scope),
            ),
      );
    return row?.name ?? 'a removed one';
  };
  return `Skipped ${c.field} ${await name(c.skipped)}: an earlier rule set ${await name(c.kept)}`;
}

/**
 * Runs the rules of the queue `issueId` just entered. Called by the issue writers when an issue
 * lands in a triage status (created there, moved there, routed there), inside their transaction.
 */
export async function runTriageRules(tx: Executor, issueId: string, run: RuleRun, scope: Scope) {
  const facts = await factsOf(tx, issueId);
  const [team] = await tx.select().from(teams).where(eq(teams.id, facts.teamId));
  const identifier = async () => {
    const [i] = await tx
      .select({ number: issues.number, teamId: issues.teamId })
      .from(issues)
      .where(eq(issues.id, issueId));
    const [t] = await tx.select({ key: teams.key }).from(teams).where(eq(teams.id, i!.teamId));
    return { id: issueId, identifier: `${t!.key}-${i!.number}` };
  };
  if (run.visited.has(team!.id)) return 'cycle' as const;
  run.visited.add(team!.id);

  const rules = await tx
    .select()
    .from(triageRules)
    .where(and(eq(triageRules.teamId, team!.id), eq(triageRules.enabled, true)))
    .orderBy(asc(triageRules.position), asc(triageRules.createdAt));
  if (!rules.length) return;
  const p = plan(rules, facts);
  if (!p.matched.length) return;

  const problems = new Map<string, string>();
  const note = (ruleId: string, message: string) => {
    if (!problems.has(ruleId)) problems.set(ruleId, message);
  };
  for (const c of p.conflicts) note(c.ruleId, await conflictMessage(tx, c, scope));
  const ruleOf = (pick: (a: TriageAction) => boolean) =>
    rules.find((r) => p.matched.includes(r.id) && r.actions.some(pick))?.id;

  // Where a route goes, decided up front: labels are added with the move, so they resolve in the
  // destination team (never as labels of the hidden intake team) and its rules see them.
  let dest: typeof teams.$inferSelect | undefined;
  if (p.route) {
    const [row] = await tx
      .select()
      .from(teams)
      .where(and(eq(teams.id, p.route.teamId), inWorkspace(teams, scope)));
    if (!row || row.kind !== 'team') {
      note(p.route.ruleId, 'Skipped the route: that team no longer exists');
    } else if (run.visited.has(row.id)) {
      note(p.route.ruleId, `Skipped the route to ${row.key}: its rules already ran (a cycle)`);
    } else dest = row;
  }
  const have = new Set(facts.labels.map((l) => l.toLowerCase()));
  const added = p.addLabels.filter((l) => !have.has(l.toLowerCase()));
  const labels = added.length ? [...facts.labels, ...added] : undefined;

  // 1. Properties, in the issue's current team.
  const patch: Parameters<typeof updateIssueTx>[2] = {};
  if (labels && !dest) {
    if (team!.kind === 'intake') {
      note(
        ruleOf((x) => x.type === 'addLabels')!,
        'Skipped the labels: an unrouted issue has no team to label it in',
      );
    } else patch.labels = labels;
  }
  if (p.priority !== undefined && p.priority !== facts.priority) patch.priority = p.priority;
  if (p.assigneeId !== undefined) {
    if (p.assigneeId === null) patch.assignee = null;
    else {
      const id = await assignableId(tx, p.assigneeId, scope);
      if (id) patch.assignee = id;
      else
        note(
          ruleOf((x) => x.type === 'assignee')!,
          'Skipped the assignee: it no longer exists or lost access',
        );
    }
  }
  if (p.projectId !== undefined) {
    if (p.projectId === null) patch.projectId = null;
    else {
      const [live] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(liveProjectById(p.projectId, scope));
      if (live) patch.projectId = live.id;
      else
        note(
          ruleOf((x) => x.type === 'project')!,
          'Skipped the project: it no longer exists',
        );
    }
  }
  if (p.accept && !p.route) {
    if (team!.kind === 'intake') {
      note(
        ruleOf((x) => x.type === 'accept')!,
        'Skipped accept: route it to a team first',
      );
    } else if (p.accept.stateId) {
      const [s] = await tx
        .select()
        .from(workflowStates)
        .where(and(eq(workflowStates.id, p.accept.stateId), eq(workflowStates.teamId, team!.id)));
      if (s) patch.stateId = s.id;
      else
        note(
          ruleOf((x) => x.type === 'accept')!,
          'Skipped accept: that status no longer exists',
        );
    } else {
      patch.stateId = (await resolveState(tx, team!.id, {})).id;
    }
  }
  if (Object.keys(patch).length) await updateIssueTx(tx, issueId, patch, ruleActor(scope), run);

  // 2. The route: into the destination's triage (whose rules then run through the hook), or into
  //    its default status when a rule accepts or the destination has triage off.
  if (dest) {
    const [triage] = await tx
      .select()
      .from(workflowStates)
      .where(and(eq(workflowStates.teamId, dest.id), eq(workflowStates.type, 'triage')));
    const state = !p.accept && triage ? triage : await resolveState(tx, dest.id, {});
    await updateIssueTx(
      tx,
      issueId,
      { teamId: dest.id, stateId: state.id, ...(labels ? { labels } : {}) },
      ruleActor(scope),
      run,
    );
  }

  // 3. Each matched rule shows its last problem, or none once it ran cleanly.
  const where = await identifier();
  for (const ruleId of p.matched) {
    const message = problems.get(ruleId);
    await tx
      .update(triageRules)
      .set({ lastConflict: message ? conflict(where, message) : null })
      .where(eq(triageRules.id, ruleId));
  }
}
