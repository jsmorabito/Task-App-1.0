import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import type { Actor } from './services/actor';
import type { SessionUser } from './services/users';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
//
// Workspaces are kept apart by a filter on every query, and nothing but this test notices a missing one.
// Two workspaces get the same teams, names and labels. Then every tRPC procedure and every tool is called
// from B with A's ids (`CASES`), and after each call:
//   - nothing of A's is in the answer;
//   - no row of A's changed, and no new row points at A;
//   - the outcome is the one an id that doesn't exist gets, so ids can't be probed.
// A procedure or tool without a case fails the test: add one per id its input takes.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

/** A color only A's labels have, so a label of A's copied into B shows. */
const A_COLOR = '#a1b2c3';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

const PNG = Buffer.from('\x89PNG\r\n\x1a\nrest', 'latin1');

const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/** Fills a workspace. The same names each time; only `color` and two team keys tell two of them apart. */
async function seed(
  who: Actor & { userId: string },
  { color, letter, stamp }: { color: string; letter: 'A' | 'B'; stamp: string },
) {
  const { db, schema } = await import('./db');
  const { eq } = await import('drizzle-orm');
  const { createAgent } = await import('./services/assignees');
  const { addChecklistItem } = await import('./services/checklist');
  const { createChat, saveMessage } = await import('./services/agent-chats');
  const favorites = await import('./services/favorites');
  const { createInitiative } = await import('./services/initiatives');
  const { createImage } = await import('./services/images');
  const { addIssueResource } = await import('./services/issue-resources');
  const issues = await import('./services/issues');
  const { createLabel } = await import('./services/labels');
  const { createMilestone } = await import('./services/milestones');
  const oauth = await import('./services/oauth');
  const activity = await import('./services/project-activity');
  const projects = await import('./services/projects');
  const { createRecurringIssue } = await import('./services/recurring-issues');
  const { addRelation } = await import('./services/relations');
  const { setReminder } = await import('./services/reminders');
  const { createTeam } = await import('./services/teams');
  const triage = await import('./services/triage');
  const { createRule } = await import('./services/triage-rules');
  const { listStates } = await import('./services/workflow-states');
  const { createInvite } = await import('./services/invites');
  const { ownerUser } = await import('./services/users');
  const mcp: Actor = { ...who, source: 'mcp' };

  const onlyKey = `ONLY${letter}`;
  const team = await createTeam({ key: 'ISO', name: 'Isolation' }, who);
  const other = await createTeam({ key: onlyKey, name: 'Other' }, who);
  const sub = await createTeam({ key: 'ISUB', name: 'Sub', parentId: team.id }, who);
  const queue = await createTeam({ key: `TRIG${letter}`, name: 'Queue' }, who);
  await triage.enableTriage(queue.id, who);
  const states = await listStates(team.id, who);
  const triageState = await triage.enableTriage(team.id, who);
  await triage.enableWorkspaceTriage({ key: 'IIN' }, who);
  const intake = (await triage.getWorkspaceTriage(who)).team!;
  const group = await createLabel({ teamId: team.id, name: 'Type', color, isGroup: true }, who);
  const label = await createLabel({ teamId: team.id, name: 'Bug', color, parentId: group.id }, who);
  const otherLabel = await createLabel({ teamId: other.id, name: 'Elsewhere', color }, who);
  const agent = await createAgent('Isolated agent', who);

  const project = await projects.createProject({ name: 'Project', status: 'started' }, who);
  const trashedProject = await projects.createProject({ name: 'Trashed project' }, who);
  await projects.deleteProject(trashedProject.id, who);
  const milestone = await createMilestone({ projectId: project.id, name: 'M1' }, who);
  const milestone2 = await createMilestone({ projectId: project.id, name: 'M2' }, who);
  const comment = await activity.addProjectComment({ projectId: project.id, body: 'hi' }, who);
  const update = await activity.postProjectUpdate(
    { projectId: project.id, health: 'on_track', body: 'fine' },
    who,
  );
  const initiative = await createInitiative(
    { name: 'Initiative', labels: ['Theme'], projectIds: [project.id], teamId: team.id },
    who,
  );

  const todo = states.find((s) => s.type === 'unstarted')!;
  const issue = await issues.createIssue(
    {
      teamId: team.id,
      title: `Leaking pipe ${stamp}`,
      labels: ['Bug'],
      milestoneId: milestone.id,
      assignee: agent.id,
      stateId: todo.id,
      dueDate: later(3).slice(0, 10),
    },
    who,
  );
  await issues.addComment(issue.id, 'from a model', mcp);
  await setReminder(issue.id, new Date(later(2)), who);
  const image = await createImage(PNG, who);
  const link = await addIssueResource(
    { ref: issue.id, url: 'http://127.0.0.1:1/x', title: 'Link' },
    who,
  );
  const blocker = await issues.createIssue(
    { teamId: team.id, title: `Leaking pipe two ${stamp}`, stateId: todo.id },
    who,
  );
  await addRelation({ ref: issue.id, kind: 'blockedBy', otherRef: blocker.id }, who);
  const trashed = await issues.createIssue(
    { teamId: team.id, title: 'Trashed', stateId: todo.id },
    who,
  );
  await issues.deleteIssue(trashed.id, who);
  const waiting = await issues.createIssue(
    { teamId: team.id, title: `Leaking pipe waiting ${stamp}`, triage: true },
    who,
  );
  const unrouted = await issues.createIssue({ title: `Leaking pipe unrouted ${stamp}` }, mcp);
  // Was ONLY-1; that identifier now lives in the history alone.
  const moved = await issues.createIssue({ teamId: other.id, title: 'Moved' }, who);
  await issues.updateIssue(moved.id, { teamId: team.id }, who);
  await issues.upsertFromExternal(
    { externalId: 'same-id', title: 'External', teamKey: 'ISO' },
    { ...who, source: 'generic', userId: null },
  );
  const recurring = await createRecurringIssue(
    {
      teamId: team.id,
      title: 'Weekly',
      firstDueDate: later(5).slice(0, 10),
      intervalCount: 1,
      intervalUnit: 'week',
      labels: ['Bug'],
    },
    who,
  );
  const rule = await createRule(
    {
      teamId: team.id,
      name: 'Rule',
      conditions: [{ field: 'text', in: 'title', anyOf: ['never matches'] }],
      actions: [
        { type: 'assignee', assigneeId: agent.id },
        { type: 'project', projectId: project.id },
      ],
    },
    who,
  );
  const intakeRule = await createRule(
    {
      name: 'Routes',
      conditions: [{ field: 'text', in: 'title', anyOf: ['never matches'] }],
      actions: [{ type: 'route', teamId: team.id }],
    },
    who,
  );

  await favorites.addFavorite({ kind: 'issue', id: issue.id }, who);
  await favorites.addFavorite({ kind: 'project', id: project.id }, who);
  await favorites.addFavorite({ kind: 'team', id: team.id }, who);
  await favorites.addFavorite({ kind: 'initiative', id: initiative.id }, who);
  const folder = await favorites.createFolder('Folder', who);
  const favorite = (await favorites.listFavorites(who)).favorites.find((f) => f.kind === 'issue')!;
  const item = await addChecklistItem({ text: 'Milk' }, who);

  const chat = await createChat('Hello', who);
  const message = { id: 'm1', role: 'user' as const, parts: [{ type: 'text', text: 'Hello' }] };
  await saveMessage(chat.id, message, who);
  const [client] = await db
    .insert(schema.oauthClients)
    .values({
      clientId: `client-${crypto.randomUUID()}`,
      clientName: 'App',
      redirectUris: ['https://example.com/cb'],
    })
    .returning();
  const authorize = {
    clientId: client!.clientId,
    redirectUri: 'https://example.com/cb',
    // The challenge of the verifier below (RFC 7636, appendix B).
    codeChallenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    codeChallengeMethod: 'S256',
    responseType: 'code',
  };
  const { code } = await oauth.approve(authorize, who);
  const tokens = await oauth.exchangeToken({
    grant_type: 'authorization_code',
    code,
    client_id: authorize.clientId,
    redirect_uri: authorize.redirectUri,
    code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
  });
  const owner = await ownerUser(who);
  await createInvite(owner, { email: `invited-${stamp}@example.com`, role: 'member' });
  const [invite] = await db
    .select()
    .from(schema.accountLinks)
    .where(eq(schema.accountLinks.workspaceId, who.workspaceId));

  return {
    team: team.id,
    other: other.id,
    onlyKey,
    sub: sub.id,
    intake: intake.id,
    state: todo.id,
    doneState: states.find((s) => s.type === 'completed')!.id,
    states: [...states.map((s) => s.id), triageState.id],
    group: group.id,
    label: label.id,
    otherLabel: otherLabel.id,
    agent: agent.id,
    project: project.id,
    trashedProject: trashedProject.id,
    milestone: milestone.id,
    milestone2: milestone2.id,
    projectComment: comment.id,
    projectUpdate: update.id,
    initiative: initiative.id,
    issue: issue.id,
    identifier: issue.identifier,
    link: link.id,
    image: image.id,
    blocker: blocker.id,
    trashed: trashed.id,
    waiting: waiting.id,
    unrouted: unrouted.id,
    moved: moved.id,
    oldIdentifier: moved.identifier,
    recurring: recurring.id,
    rule: rule.id,
    intakeRule: intakeRule.id,
    folder: folder.id,
    favorite: favorite.id,
    item: item.id,
    chat: chat.id,
    client: authorize.clientId,
    accessToken: tokens.access_token,
    authorize,
    invite: invite!.id,
    // Filled in below.
    user: '',
    person: '',
    slug: '',
  };
}
type Seeded = Awaited<ReturnType<typeof seed>>;

/** The input of one call, from A's ids (`a`: also called with ids that don't exist) and B's own (`b`). */
type Case = (a: Seeded, b: Seeded) => unknown;
/** Reads, or writes, no workspace's data; says why. */
type Exempt = { exempt: string };
/** A valid call that B's own state refuses, for this reason. */
type Refused = { refused: RegExp; input: unknown };

const none: Case = () => undefined;
const date = later(4).slice(0, 10);
const newIssue =
  (extra: (a: Seeded, b: Seeded) => object): Case =>
  (a, b) => ({
    title: 'New',
    ...extra(a, b),
  });
const patchIssue =
  (extra: (a: Seeded) => object): Case =>
  (a, b) => ({
    ref: b.blocker,
    patch: extra(a),
  });
const newRecurring =
  (extra: (a: Seeded, b: Seeded) => object): Case =>
  (a, b) => ({
    title: 'New',
    firstDueDate: date,
    intervalCount: 1,
    intervalUnit: 'day',
    ...extra(a, b),
  });
const newRule =
  (action: (a: Seeded) => object): Case =>
  (a, b) => ({
    teamId: b.team,
    name: 'New',
    actions: [action(a)],
  });

// Order matters only within B: its own data is used up by the last cases.
const CASES: Record<string, Case[] | Exempt | Refused> = {
  'team.list': [none],
  'team.create': [(a) => ({ key: 'ISC', name: 'C', parentId: a.team })],
  'team.update': [
    (a) => ({ id: a.team, name: 'Mine' }),
    (a) => ({ id: a.other, key: 'MINE' }),
    (a, b) => ({ id: b.other, parentId: a.team }),
  ],
  'state.list': [(a) => ({ teamId: a.team })],
  'state.issueCounts': [(a) => ({ teamId: a.team })],
  'state.create': [(a) => ({ teamId: a.team, name: 'New', type: 'started' })],
  'state.update': [(a) => ({ id: a.state, name: 'Mine' })],
  'state.reorder': [
    (a) => ({ teamId: a.team, ids: a.states }),
    (a, b) => ({ teamId: b.team, ids: a.states }),
  ],
  'state.delete': [
    (a) => ({ id: a.state, replacementId: a.doneState }),
    (a, b) => ({ id: b.state, replacementId: a.doneState }),
  ],
  'assignee.list': [none],
  'assignee.createAgent': [() => ({ name: 'Isolated agent' })],
  'assignee.setAgentImage': [(a) => ({ id: a.agent, image: null })],
  'assignee.setMyName': [() => ({ name: 'Owner' })],
  'assignee.setMyImage': [() => ({ image: 'data:image/png;base64,AAAA' })],
  'assignee.deleteAgent': [(a) => ({ id: a.agent })],
  'label.list': [(a) => ({ teamId: a.team }), (_a, b) => ({ teamId: b.sub })],
  'label.forTeam': [(a) => ({ teamId: a.team })],
  'label.create': [
    (a) => ({ teamId: a.team, name: 'New' }),
    (a, b) => ({ teamId: b.team, name: 'New', parentId: a.group }),
  ],
  'label.update': [
    (a) => ({ id: a.label, name: 'Mine' }),
    (a, b) => ({ id: b.otherLabel, parentId: a.group }),
  ],
  'label.delete': [(a) => ({ id: a.otherLabel })],
  'initiative.list': [
    none,
    (a) => ({ teamId: a.team }),
    (a) => ({ teamKey: a.onlyKey }),
    (a) => ({ projectId: a.project }),
  ],
  'initiative.get': [(a) => ({ id: a.initiative })],
  'initiative.create': [
    () => ({ name: 'New', labels: ['Theme'] }),
    (a) => ({ name: 'New', teamId: a.team }),
    (a) => ({ name: 'New', teamKey: a.onlyKey }),
    (a) => ({ name: 'New', projectIds: [a.project] }),
  ],
  'initiative.update': [
    (a) => ({ id: a.initiative, patch: { name: 'Mine' } }),
    (a, b) => ({ id: b.initiative, patch: { teamId: a.team } }),
    (a, b) => ({ id: b.initiative, patch: { teamKey: a.onlyKey } }),
    (_a, b) => ({ id: b.initiative, patch: { labels: ['Theme'] } }),
  ],
  'initiative.addProject': [
    (a, b) => ({ initiativeId: a.initiative, projectId: b.project }),
    (a, b) => ({ initiativeId: b.initiative, projectId: a.project }),
  ],
  'initiative.removeProject': [
    (a) => ({ initiativeId: a.initiative, projectId: a.project }),
    (a, b) => ({ initiativeId: b.initiative, projectId: a.project }),
  ],
  'initiative.delete': [(a) => ({ id: a.initiative })],
  'initiative.labels': [none],
  'project.list': [none, () => ({ status: 'started' })],
  'project.get': [(a) => ({ id: a.project }), (a) => ({ id: a.trashedProject })],
  'project.create': [() => ({ name: 'Trashed project' })],
  'project.update': [(a) => ({ id: a.project, patch: { name: 'Mine' } })],
  'project.delete': [(a) => ({ id: a.project })],
  'project.trash': [none],
  'project.restore': [(a) => ({ id: a.trashedProject })],
  'project.purge': [(a) => ({ id: a.trashedProject })],
  'project.nextActions': [none],
  'project.quickAdd': [(a) => ({ projectId: a.project, title: 'New' })],
  'projectActivity.list': [(a) => ({ projectId: a.project })],
  'projectActivity.composer': [(a) => ({ projectId: a.project })],
  'projectActivity.addComment': [(a) => ({ projectId: a.project, body: 'x' })],
  'projectActivity.postUpdate': [(a) => ({ projectId: a.project, health: 'at_risk' })],
  'projectActivity.deleteComment': [(a) => ({ id: a.projectComment })],
  'projectActivity.deleteUpdate': [(a) => ({ id: a.projectUpdate })],
  'milestone.list': [(a) => ({ projectId: a.project })],
  'milestone.create': [(a) => ({ projectId: a.project, name: 'New' })],
  'milestone.update': [(a) => ({ id: a.milestone, patch: { name: 'Mine' } })],
  'milestone.reorder': [
    (a) => ({ projectId: a.project, ids: [a.milestone2, a.milestone] }),
    (a, b) => ({ projectId: b.project, ids: [a.milestone2, a.milestone] }),
  ],
  'milestone.delete': [(a) => ({ id: a.milestone })],
  'issue.mine': [
    () => ({ view: 'assigned' }),
    () => ({ view: 'created' }),
    () => ({ view: 'subscribed' }),
    () => ({ view: 'activity' }),
  ],
  'issue.list': [
    () => ({ includeTriage: true }),
    (a) => ({ teamId: a.team }),
    (a) => ({ teamKey: a.onlyKey }),
    () => ({ teamKey: 'ISO' }),
    (a) => ({ projectId: a.project }),
    (a) => ({ milestoneId: a.milestone }),
    (a) => ({ assignee: a.agent }),
    () => ({ assignee: 'Isolated agent' }),
    () => ({ assignee: 'me' }),
    () => ({ status: 'Todo' }),
    () => ({ query: 'Leaking' }),
  ],
  'issue.get': [
    (a) => ({ ref: a.issue }),
    (a) => ({ ref: a.trashed }),
    (a) => ({ ref: a.identifier }),
    (a) => ({ ref: a.oldIdentifier }),
  ],
  'issue.create': [
    newIssue((a) => ({ teamId: a.team })),
    newIssue((a) => ({ teamKey: a.onlyKey })),
    newIssue((a) => ({ teamId: a.intake })),
    newIssue(() => ({ teamKey: 'ISO', labels: ['Bug', 'Elsewhere'], assignee: 'Isolated agent' })),
    newIssue((a, b) => ({ teamId: b.team, stateId: a.state })),
    newIssue((a) => ({ assignee: a.agent })),
    newIssue((a) => ({ projectId: a.project })),
    newIssue((a) => ({ milestoneId: a.milestone })),
    newIssue((a) => ({ parentRef: a.issue })),
    newIssue((a) => ({ parentRef: a.oldIdentifier })),
  ],
  'issue.update': [
    (a) => ({ ref: a.issue, patch: { title: 'Mine' } }),
    (a) => ({ ref: a.oldIdentifier, patch: { title: 'Mine' } }),
    patchIssue((a) => ({ teamId: a.team })),
    patchIssue((a) => ({ teamKey: a.onlyKey })),
    patchIssue((a) => ({ stateId: a.state })),
    patchIssue((a) => ({ assignee: a.agent })),
    patchIssue((a) => ({ projectId: a.project })),
    patchIssue((a) => ({ milestoneId: a.milestone })),
    patchIssue((a) => ({ parentRef: a.issue })),
    patchIssue(() => ({ labels: ['Elsewhere'], assignee: 'Isolated agent' })),
  ],
  'issue.place': [
    (a) => ({ dueDate: date, ids: [a.issue] }),
    (a, b) => ({ dueDate: date, ids: [b.blocker, a.issue] }),
  ],
  'issue.delete': [(a) => ({ ref: a.issue })],
  'issue.trash': [none],
  'issue.restore': [(a) => ({ ref: a.trashed })],
  'issue.purge': [(a) => ({ ref: a.trashed })],
  'issue.addComment': [(a) => ({ ref: a.issue, body: 'x' })],
  'issue.setSubscribed': [
    (a) => ({ ref: a.issue, subscribed: true }),
    (a) => ({ ref: a.issue, subscribed: false }),
  ],
  'issue.addLink': [(a) => ({ ref: a.issue, url: 'http://127.0.0.1:1/y' })],
  'issue.updateLink': [(a) => ({ id: a.link, title: 'Mine' })],
  'issue.removeLink': [(a) => ({ id: a.link })],
  'issue.addRelation': [
    (a, b) => ({ ref: a.issue, kind: 'related', otherRef: b.issue }),
    (a, b) => ({ ref: b.issue, kind: 'duplicateOf', otherRef: a.issue }),
  ],
  'issue.removeRelation': [
    (a) => ({ ref: a.issue, otherRef: a.blocker }),
    (a, b) => ({ ref: b.issue, otherRef: a.blocker }),
  ],
  'recurringIssue.list': [none],
  'recurringIssue.create': [
    newRecurring((a) => ({ teamId: a.team })),
    newRecurring((a) => ({ teamKey: a.onlyKey })),
    newRecurring((a) => ({ assignee: a.agent })),
    newRecurring((a) => ({ projectId: a.project })),
    newRecurring((a) => ({ milestoneId: a.milestone })),
    newRecurring((_a, b) => ({ teamId: b.team, labels: ['Elsewhere'] })),
  ],
  'recurringIssue.update': [
    (a) => ({ id: a.recurring, patch: { title: 'Mine' } }),
    (a, b) => ({ id: b.recurring, patch: { projectId: a.project } }),
    (a, b) => ({ id: b.recurring, patch: { milestoneId: a.milestone } }),
    (a, b) => ({ id: b.recurring, patch: { assignee: a.agent } }),
  ],
  'recurringIssue.delete': [(a) => ({ id: a.recurring })],
  'reminder.set': [(a) => ({ ref: a.issue, remindAt: later(1) })],
  'reminder.clear': [(a) => ({ ref: a.issue })],
  'triage.list': [() => ({}), (a) => ({ teamKey: a.onlyKey }), () => ({ teamKey: 'ISO' })],
  'triage.counts': [none],
  'triage.accept': [
    (a) => ({ ref: a.waiting }),
    (a, b) => ({ ref: b.unrouted, teamKey: a.onlyKey }),
  ],
  'triage.decline': [(a) => ({ ref: a.waiting })],
  'triage.route': [
    (a) => ({ ref: a.unrouted, teamKey: 'ISO' }),
    (a, b) => ({ ref: b.unrouted, teamKey: a.onlyKey }),
  ],
  'triage.snooze': [(a) => ({ ref: a.waiting, until: later(1) })],
  'triage.unsnooze': [(a) => ({ ref: a.waiting })],
  'triage.enable': [(a) => ({ teamId: a.other })],
  'triage.disable': [
    (a) => ({ teamId: a.team }),
    (a, b) => ({ teamId: b.team, replacementStateId: a.state }),
  ],
  'triage.suggestions': [(a) => ({ ref: a.waiting })],
  'triage.dismissSuggestions': [(a) => ({ ref: a.waiting })],
  'triage.workspace.get': [none],
  'triageRule.list': [
    () => ({}),
    (a) => ({ teamId: a.team }),
    (a) => ({ teamKey: a.onlyKey }),
    (_a, b) => ({ teamId: b.team }),
  ],
  'triageRule.create': [
    (a) => ({ teamId: a.team, name: 'New', actions: [{ type: 'priority', value: 1 }] }),
    newRule((a) => ({ type: 'route', teamId: a.other })),
    newRule((a) => ({ type: 'route', teamKey: a.onlyKey })),
    newRule((a) => ({ type: 'assignee', assigneeId: a.agent })),
    newRule((a) => ({ type: 'project', projectId: a.project })),
    newRule(() => ({ type: 'project', project: 'Project' })),
    newRule((a) => ({ type: 'accept', stateId: a.state })),
  ],
  'triageRule.update': [
    (a) => ({ id: a.rule, name: 'Mine' }),
    (a, b) => ({ id: b.rule, actions: [{ type: 'assignee', assigneeId: a.agent }] }),
  ],
  'triageRule.reorder': [
    (a) => ({ teamId: a.team, ids: [a.rule] }),
    (a, b) => ({ teamId: b.team, ids: [a.rule] }),
    (a) => ({ ids: [a.intakeRule] }),
  ],
  'triageRule.delete': [(a) => ({ id: a.rule })],
  'triage.workspace.enable': [() => ({})],
  // B's own unrouted issue is waiting; that A's doesn't count is checked below.
  'triage.workspace.disable': {
    refused: /^\d+ unrouted issues? (is|are) waiting/,
    input: undefined,
  },
  'inbox.list': [none],
  'inbox.unreadCount': [none],
  'inbox.markRead': [(a) => ({ refs: [a.issue] })],
  'inbox.markUnread': [(a) => ({ refs: [a.issue] })],
  'inbox.archive': [(a) => ({ refs: [a.issue] })],
  'inbox.unarchive': [(a) => ({ refs: [a.issue] })],
  'inbox.markAllRead': [none],
  'inbox.archiveAll': [() => ({ readOnly: false })],
  'favorite.list': [none],
  'favorite.add': [
    (a) => ({ kind: 'issue', id: a.blocker }),
    (a) => ({ kind: 'project', id: a.project }),
    (a) => ({ kind: 'initiative', id: a.initiative }),
    (a) => ({ kind: 'team', id: a.other }),
  ],
  'favorite.remove': [
    (a) => ({ kind: 'issue', id: a.issue }),
    (a) => ({ kind: 'project', id: a.project }),
    (a) => ({ kind: 'initiative', id: a.initiative }),
    (a) => ({ kind: 'team', id: a.team }),
  ],
  'favorite.arrange': [
    (a) => ({
      entries: [
        { type: 'folder', id: a.folder, children: [a.favorite] },
        { type: 'favorite', id: a.favorite },
      ],
    }),
    (a, b) => ({ entries: [{ type: 'folder', id: b.folder, children: [a.favorite] }] }),
    (a, b) => ({ entries: [{ type: 'folder', id: a.folder, children: [b.favorite] }] }),
  ],
  'favorite.move': [
    (a) => ({ id: a.favorite, folderId: null }),
    (a, b) => ({ id: a.favorite, folderId: b.folder }),
    (a, b) => ({ id: b.favorite, folderId: a.folder }),
  ],
  'favorite.createFolder': [() => ({ name: 'Folder' })],
  'favorite.renameFolder': [(a) => ({ id: a.folder, name: 'Mine' })],
  'favorite.deleteFolder': [(a) => ({ id: a.folder }), (_a, b) => ({ id: b.folder })],
  'sidebar.get': [none],
  'sidebar.save': [() => ({ items: [{ id: 'inbox', show: 'always' }] })],
  'sidebar.reset': [none],
  'checklist.list': [none],
  // With A's id it says the id is taken: ids are random, so that gives nothing away.
  'checklist.add': [() => ({ text: 'Milk' })],
  'checklist.setDone': [(a) => ({ id: a.item, done: true })],
  'checklist.remove': [(a) => ({ ids: [a.item] })],
  'connector.list': [none],
  // It runs in the one workspace OBSIDIAN_WORKSPACE names (connectors.db.test.ts).
  'connector.sync': { refused: /can't be synced/, input: { id: 'obsidian' } },
  'oauth.request': { exempt: "an app's registration, and the caller's own workspaces" },
  // Approving for another workspace one is in: mcp-workspaces.db.test.ts.
  'oauth.approve': [(_a, b) => ({ ...b.authorize, workspace: b.slug })],
  'oauth.connections': [none],
  'oauth.disconnect': [(a) => ({ clientId: a.client })],
  'apiAccess.get': { exempt: "the server's own token" },
  'agent.status': { exempt: "the server's settings" },
  'agent.list': [none],
  'agent.get': [(a) => ({ id: a.chat })],
  'agent.rename': [(a) => ({ id: a.chat, title: 'Mine' })],
  'agent.delete': [(a) => ({ id: a.chat })],
  'user.list': [none],
  'user.setRole': [(a) => ({ id: a.user, role: 'admin' })],
  'user.deactivate': [(a) => ({ id: a.user })],
  'user.reactivate': [(a) => ({ id: a.user })],
  'user.invites': [none],
  // The same email as A's invite: each workspace has its own.
  'user.invite': [() => ({ email: invitedEmail, role: 'member' })],
  'user.revokeInvite': [(a) => ({ id: a.invite })],
  'user.resetLink': [(a) => ({ id: a.user })],
  'workspace.create': [() => ({ name: 'C', slug: newSlug, teamKey: 'ISO' })],
  'workspace.rename': [() => ({ name: 'Renamed' })],
  'workspace.setImage': [() => ({ image: 'data:image/png;base64,AAAA' })],
  'workspace.delete': { exempt: 'takes no id: only the workspace the request is in' },
  'server.overview': { exempt: "the server owner's list of every workspace, without content" },
  'server.updates': { exempt: 'the version and public release notes' },
  'server.suspend': { exempt: 'the server owner, for any account' },
  'server.restore': { exempt: 'the server owner, for any account' },
  'server.resetLink': { exempt: 'the server owner, for any account' },
  'support.info': { exempt: 'the version, and whether the server can file an issue' },
  'support.send': { exempt: 'only posts its own text to GitHub' },
  'calendar.feed': [none],
  'ai.parseQuickAdd': { exempt: 'only turns its own text into fields' },
};
let invitedEmail = '';
const newSlug = `new-${crypto.randomUUID()}`;

const TOOL_CASES: Record<string, Case[]> = {
  list_teams: [none],
  set_team_parent: [
    (a) => ({ teamKey: a.onlyKey, parentKey: null }),
    (a) => ({ teamKey: 'ISO', parentKey: a.onlyKey }),
  ],
  create_team: [(a) => ({ name: 'N', key: 'ISD', parentKey: a.onlyKey })],
  update_team: [(a) => ({ teamKey: a.onlyKey, name: 'Mine', key: 'ISE', icon: null })],
  list_statuses: [(a) => ({ teamKey: a.onlyKey }), () => ({ teamKey: 'ISO' })],
  add_status: [(a) => ({ teamKey: a.onlyKey, name: 'New', type: 'started' })],
  rename_status: [(a) => ({ teamKey: a.onlyKey, name: 'Todo', newName: 'Mine' })],
  reorder_statuses: [(a) => ({ teamKey: a.onlyKey, names: ['Todo'] })],
  remove_status: [(a) => ({ teamKey: a.onlyKey, name: 'Todo', replacement: 'Done' })],
  list_issues: [
    () => ({ includeTriage: true }),
    (a) => ({ teamId: a.team }),
    (a) => ({ teamKey: a.onlyKey }),
    (a) => ({ projectId: a.project }),
    (a) => ({ assignee: a.agent }),
  ],
  get_issue: [
    (a) => ({ ref: a.issue }),
    (a) => ({ ref: a.identifier }),
    (a) => ({ ref: a.oldIdentifier }),
  ],
  create_issue: CASES['issue.create'] as Case[],
  update_issue: (CASES['issue.update'] as Case[]).map((c) => (a, b) => {
    const { ref, patch } = c(a, b) as { ref: string; patch: object };
    return { ref, ...patch };
  }),
  add_comment: [(a) => ({ ref: a.issue, body: 'x' })],
  add_link: [(a) => ({ ref: a.issue, url: 'http://127.0.0.1:1/z' })],
  add_image: [(a) => ({ ref: a.issue, data: PNG.toString('base64') })],
  get_image: [(a) => ({ id: a.image })],
  remove_link: [(a) => ({ id: a.link })],
  add_relation: CASES['issue.addRelation'] as Case[],
  remove_relation: CASES['issue.removeRelation'] as Case[],
  list_assignees: [none],
  create_agent: [() => ({ name: 'Isolated agent' })],
  set_reminder: CASES['reminder.set'] as Case[],
  clear_reminder: CASES['reminder.clear'] as Case[],
  list_triage: CASES['triage.list'] as Case[],
  accept_issue: CASES['triage.accept'] as Case[],
  decline_issue: CASES['triage.decline'] as Case[],
  route_issue: CASES['triage.route'] as Case[],
  snooze_issue: CASES['triage.snooze'] as Case[],
  unsnooze_issue: CASES['triage.unsnooze'] as Case[],
  get_triage_status: [none],
  set_team_triage: [(a) => ({ teamKey: a.onlyKey, enabled: true })],
  get_triage_suggestions: CASES['triage.suggestions'] as Case[],
  list_triage_rules: CASES['triageRule.list'] as Case[],
  create_triage_rule: CASES['triageRule.create'] as Case[],
  update_triage_rule: CASES['triageRule.update'] as Case[],
  reorder_triage_rules: CASES['triageRule.reorder'] as Case[],
  set_workspace_triage: [() => ({ enabled: true })],
  list_projects: [() => ({})],
  get_project: [(a) => ({ id: a.project })],
  create_project: [() => ({ name: 'Trashed project' })],
  update_project: [(a) => ({ id: a.project, name: 'Mine' })],
  list_next_actions: [none],
  list_project_activity: [(a) => ({ projectId: a.project })],
  add_project_comment: [(a) => ({ projectId: a.project, body: 'x' })],
  post_project_update: [(a) => ({ projectId: a.project, health: 'at_risk', body: '' })],
  list_milestones: [(a) => ({ projectId: a.project })],
  create_milestone: [(a) => ({ projectId: a.project, name: 'New' })],
  update_milestone: [(a) => ({ id: a.milestone, name: 'Mine' })],
  reorder_milestones: CASES['milestone.reorder'] as Case[],
  list_initiatives: [() => ({}), (a) => ({ projectId: a.project }), (a) => ({ teamId: a.team })],
  get_initiative: [(a) => ({ id: a.initiative })],
  create_initiative: CASES['initiative.create'] as Case[],
  update_initiative: [
    (a) => ({ id: a.initiative, name: 'Mine' }),
    (a, b) => ({ id: b.initiative, teamKey: a.onlyKey }),
  ],
  add_project_to_initiative: CASES['initiative.addProject'] as Case[],
  remove_project_from_initiative: CASES['initiative.removeProject'] as Case[],
  list_checklist: [none],
  add_checklist_item: [() => ({ text: 'Milk' })],
  set_checklist_item_done: [(a) => ({ id: a.item, done: true })],
  update_checklist_item: [(a) => ({ id: a.item, text: 'Mine' })],
  delete_checklist_item: [(a) => ({ id: a.item })],
};

test(
  'isolation: nothing crosses from one workspace to another',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    process.env.TRIAGE_SUGGESTIONS = 'on';
    process.env.AGENT_PROVIDER = 'anthropic'; // configured nowhere here: no case may call a real model
    process.env.ANTHROPIC_API_KEY = '';
    process.env.API_TOKEN = 'machine-token';
    process.env.SESSION_SECRET = 'x'.repeat(48);
    const { hashPassword } = await import('./auth-core');
    process.env.OWNER_PASSWORD_HASH = await hashPassword('irrelevant here');
    const { runMigrations } = await import('./db/migrate');
    const { db, pool, schema } = await import('./db');
    const { and, eq, inArray, sql } = await import('drizzle-orm');
    const { MockLanguageModelV4 } = await import('ai/test');
    const { Hono } = await import('hono');
    const { TOOLS } = await import('./tools');
    const { appRouter } = await import('./trpc');
    const { NO_WORKSPACE, requestAuth, startSession } = await import('./auth');
    const { agentRoutes } = await import('./routes/agent');
    const { authRoutes } = await import('./routes/auth');
    const { mcpRoutes } = await import('./routes/mcp');
    const { runAgentTurn } = await import('./services/agent');
    const { listCalendarEntries } = await import('./services/calendar');
    const { createConnectorContext } = await import('./services/connector-context');
    const { NotFoundError } = await import('./services/errors');
    const { createIssue, getIssuesByIds } = await import('./services/issues');
    const { assignableId, setPersonName } = await import('./services/assignees');
    const { ensureDefaultTeam, listTeams } = await import('./services/teams');
    const { getSuggestions } = await import('./services/triage-suggestions');
    const { FIRST_WORKSPACE } = await import('./services/scope');
    const { personIn } = await import('./services/users');

    await runMigrations();
    // Nobody new can be invited while the server owner has no email.
    await db
      .update(schema.users)
      .set({ email: `server-owner-${crypto.randomUUID()}@example.com` })
      .where(eq(schema.users.isServerOwner, true));
    const stamp = Date.now().toString(36);
    invitedEmail = `invited-${stamp}@example.com`;

    /** A workspace with an owner (name "Owner") and a member (name "Member"). */
    const workspace = async (name: string) => {
      const [ws] = await db
        .insert(schema.workspaces)
        .values({ slug: `${name}-${stamp}`, name })
        .returning();
      const join = async (who: string, role: 'owner' | 'member') => {
        const [user] = await db
          .insert(schema.users)
          .values({ email: `${name}-${who}-${stamp}@example.com` })
          .returning();
        const ids = { workspaceId: ws!.id, userId: user!.id };
        await db.insert(schema.memberships).values({ ...ids, role });
        await db.insert(schema.assignees).values({ ...ids, kind: 'person', name: who });
        return user!;
      };
      const owner = await join('Owner', 'owner');
      const member = await join('Member', 'member');
      return { ws: ws!, owner, member };
    };

    const tables = (
      await db.execute<{ name: string }>(
        sql`select table_name as name from information_schema.tables
            where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`,
      )
    ).rows.map((r) => r.name);
    /** Every row in the database, as text; read in one statement. */
    const everyRow = async () =>
      (
        await db.execute<{ row: string }>(
          sql.raw(
            tables
              .map((n) => `select '${n} ' || to_jsonb(x)::text as row from "${n}" x`)
              .join(' union all '),
          ),
        )
      ).rows.map((r) => r.row);
    const uuidsIn = (text: string) => text.match(UUID) ?? [];

    // What only A has; every other name is the same in both.
    const ALIAS = `Alias ${stamp}`;
    const secrets = [A_COLOR, 'ONLYA', 'TRIGA', ALIAS, `alpha-${stamp}`];

    const before = new Set((await everyRow()).flatMap(uuidsIn));
    const alpha = await workspace('alpha');
    const actorA = { workspaceId: alpha.ws.id, source: 'user', userId: alpha.owner.id };
    const a = await seed(actorA, { color: A_COLOR, letter: 'A', stamp });
    a.user = alpha.member.id;
    // Everything that exists now and didn't before is A's.
    const idsOfA = new Set((await everyRow()).flatMap(uuidsIn).filter((id) => !before.has(id)));

    const beta = await workspace('beta');
    const actorB = { workspaceId: beta.ws.id, source: 'user', userId: beta.owner.id };
    // B's owner is in A too, under another name: what they do in B must stay in B all the same.
    const alias = { workspaceId: alpha.ws.id, userId: beta.owner.id };
    await db.insert(schema.memberships).values({ ...alias, role: 'member' });
    const [aliasRow] = await db
      .insert(schema.assignees)
      .values({ ...alias, kind: 'person', name: ALIAS })
      .returning();
    idsOfA.add(aliasRow!.id);

    /** The rows that are A's or point at something of A's. */
    const rowsOfA = async () =>
      (await everyRow()).filter((row) => uuidsIn(row).some((id) => idsOfA.has(id))).sort();
    const untouched = await rowsOfA();
    assert.ok(untouched.length > 80, 'A has data worth protecting');

    // Taking the same keys, names, labels and external ids as A: refused if uniqueness were global.
    const b = await seed(actorB, { color: '#0000ff', letter: 'B', stamp });
    b.slug = beta.ws.slug;
    assert.deepEqual(await rowsOfA(), untouched, 'filling B changed A');
    /** The order of a workspace's favorites and folders outside folders. */
    const topLevelOrder = async (workspaceId: string) => {
      const { rows } = await db.execute<{ n: number }>(sql`
        select sort_order as n from favorites
         where workspace_id = ${workspaceId} and folder_id is null
        union all
        select sort_order from favorite_folders where workspace_id = ${workspaceId} order by 1`);
      return rows.map((r) => Number(r.n));
    };
    assert.deepEqual(await topLevelOrder(beta.ws.id), await topLevelOrder(alpha.ws.id));

    /** A's ids replaced by ones that don't exist, for "the same answer as for nothing". */
    const swap = new Map<string, string>();
    for (const id of idsOfA) swap.set(id, crypto.randomUUID());
    swap.set(a.onlyKey, 'NOSUC');
    swap.set(a.oldIdentifier, 'NOSUC-1');
    swap.set(a.client, 'no-such-client');
    const ghost = JSON.parse(JSON.stringify(a), (_key, value: unknown) =>
      typeof value === 'string' ? (swap.get(value) ?? value) : value,
    ) as Seeded;
    const known = [...swap.entries()].flatMap(([real, fake]) => [real, fake]);
    const anonymous = (text: string) =>
      known.reduce((s, id) => (s.includes(id) ? s.replaceAll(id, '<id>') : s), text);

    /** `echoed`: ids the caller sent, so having them back says nothing (the answer is compared instead). */
    const assertNoLeak = (value: unknown, where: string, echoed: string[] = []) => {
      const text = JSON.stringify(value) ?? '';
      const leaked = uuidsIn(text).filter((id) => idsOfA.has(id) && !echoed.includes(id));
      assert.deepEqual(leaked, [], `${where} returned something of A's`);
      for (const secret of secrets) {
        assert.ok(!text.includes(secret), `${where} returned ${secret}, which only A has`);
      }
    };
    const outcome = async (run: () => Promise<unknown>) => {
      try {
        return { ok: true as const, value: await run() };
      } catch (error) {
        return { ok: false as const, message: (error as Error).message };
      }
    };
    const check = async (
      where: string,
      cases: Case[],
      call: (input: unknown) => Promise<unknown>,
    ) => {
      for (const [i, build] of cases.entries()) {
        const name = `${where} #${i + 1}`;
        const real = build(a, b);
        const got = await outcome(() => call(real));
        // An A id in an error is only the caller's own input, compared below.
        const sent = uuidsIn(JSON.stringify(real) ?? '');
        if (got.ok) assertNoLeak(got.value, name, sent);
        assert.deepEqual(await rowsOfA(), untouched, `${name} changed or pointed at A's data`);
        const fake = build(ghost, b);
        if (JSON.stringify(real) === JSON.stringify(fake)) {
          // Nothing of A's in the input: a valid call that must simply work.
          assert.ok(got.ok, `${name} failed: ${got.ok ? '' : got.message}`);
          continue;
        }
        const expected = await outcome(() => call(fake));
        assert.equal(got.ok, expected.ok, `${name}: ${JSON.stringify([got, expected])}`);
        if (
          got.ok &&
          expected.ok &&
          uuidsIn(JSON.stringify(got.value) ?? '').some((id) => idsOfA.has(id))
        ) {
          const [mine, theirs] = [got, expected].map((r) => anonymous(JSON.stringify(r.value)));
          assert.equal(mine, theirs, `${name} says more than the id it was sent`);
        }
        if (!got.ok && !expected.ok) {
          assert.equal(anonymous(got.message), anonymous(expected.message), name);
          assert.doesNotMatch(got.message, /violates|Failed query/, `${name}: refused by name`);
        }
      }
    };

    // The server owner's areas too, to test that they stay in the workspace.
    const personB: SessionUser = {
      ...(await personIn(beta.owner.id, actorB))!,
      isServerOwner: true,
    };
    const caller = appRouter.createCaller({ auth: 'session', account: personB, person: personB });
    const procedures = Object.keys(appRouter._def.procedures);

    await t.test('every procedure and tool has a case', () => {
      assert.deepEqual(Object.keys(CASES).sort(), procedures.toSorted());
      assert.deepEqual(Object.keys(TOOL_CASES).sort(), TOOLS.map((x) => x.name).sort());
    });

    for (const tool of TOOLS) {
      await t.test(`tool ${tool.name}`, () =>
        check(tool.name, TOOL_CASES[tool.name]!, (input) =>
          // Checked and filled in by its schema first, as both front doors do.
          tool.run(z.object(tool.input ?? {}).parse(input ?? {}), { ...actorB, source: 'mcp' }),
        ),
      );
    }
    for (const [path, cases] of Object.entries(CASES)) {
      if ('exempt' in cases) continue;
      const call = (input: unknown) => {
        const procedure = path
          .split('.')
          .reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], caller);
        return (procedure as (input: unknown) => Promise<unknown>)(input);
      };
      await t.test(path, async () => {
        if (!('refused' in cases)) return check(path, cases, call);
        await assert.rejects(call(cases.input), { message: cases.refused });
        assert.deepEqual(await rowsOfA(), untouched);
      });
    }

    await t.test('the workspace triage turns off whatever waits in another workspace', async () => {
      for (const group of await caller.triage.list({ includeSnoozed: true })) {
        if (group.team.kind !== 'intake') continue;
        for (const issue of group.issues) await caller.issue.delete({ ref: issue.id });
      }
      await caller.triage.workspace.disable();
      assert.deepEqual(await rowsOfA(), untouched);
    });

    await t.test('identifiers mean the workspace’s own issue', async () => {
      assert.equal(a.identifier, b.identifier, 'the same identifier in both');
      assert.equal((await caller.issue.get({ ref: a.identifier })).id, b.issue);
    });

    await t.test('people, teams and favorites are counted within the workspace', async () => {
      assert.ok((await caller.issue.list({ teamKey: 'ISO' })).length > 0, 'a key both have');
      const ids = (await caller.assignee.list()).map((x) => x.id);
      assert.equal(new Set(ids).size, ids.length, 'someone in two workspaces is listed once');

      const folder = await caller.favorite.createFolder({ name: 'Short-lived' });
      await caller.favorite.deleteFolder({ id: folder.id });
      const order = await topLevelOrder(beta.ws.id);
      assert.deepEqual(
        order,
        order.map((_n, i) => i + 1),
        'numbered without gaps for A’s',
      );

      // Alone in a workspace: "Me" is allowed, and the first team is created, whatever others have.
      const [ws] = await db
        .insert(schema.workspaces)
        .values({ slug: `solo-${stamp}`, name: 'Solo' })
        .returning();
      const solo = { workspaceId: ws!.id, userId: beta.owner.id };
      await db.insert(schema.memberships).values({ ...solo, role: 'owner' });
      await db.insert(schema.assignees).values({ ...solo, kind: 'person', name: 'Solo' });
      await setPersonName(beta.owner.id, 'Me', solo);
      await ensureDefaultTeam(solo);
      assert.deepEqual(
        (await listTeams(solo)).map((x) => x.key),
        ['TSK'],
      );
      assert.deepEqual(await rowsOfA(), untouched);
    });

    await t.test('an id already stored in the wrong workspace reads as gone', async () => {
      // Nothing writes such a row; the filters where stored ids are used are the second line of defense.
      assert.equal(await assignableId(db, a.agent, actorB), null);
      assert.deepEqual(await getIssuesByIds([a.issue], actorB), []);
      await assert.rejects(caller.checklist.add({ id: a.item, text: 'x' }), /That id is taken/);

      await caller.triage.workspace.enable({});
      await db
        .delete(schema.triageRules)
        .where(inArray(schema.triageRules.teamId, [b.team, b.intake]));
      const conditions = [
        { field: 'text' as const, in: 'title' as const, anyOf: [`stored ${stamp}`] },
      ];
      const rule = (
        position: number,
        actions: (typeof schema.triageRules.$inferInsert)['actions'],
      ) => ({
        teamId: b.team,
        name: `Rule ${position}`,
        position,
        conditions,
        actions,
      });
      const rules = await db
        .insert(schema.triageRules)
        .values([
          rule(1, [
            { type: 'assignee', assigneeId: a.agent },
            { type: 'project', projectId: a.project },
            { type: 'accept', stateId: a.state },
          ]),
          rule(2, [{ type: 'assignee', assigneeId: b.agent }]),
          rule(3, [{ type: 'project', projectId: b.project }]),
          rule(4, [{ type: 'accept', stateId: b.doneState }]),
          rule(5, [{ type: 'route', teamId: a.other }]),
          { ...rule(1, [{ type: 'route', teamId: a.other }]), teamId: b.intake },
        ])
        .returning();
      const withRules = await rowsOfA();
      const listed = await caller.triageRule.list({ teamId: b.team });
      const names = listed.rules.flatMap((r) => r.actions as Record<string, unknown>[]);
      assert.deepEqual(
        [
          names[0]!.assigneeName,
          names[1]!.projectName,
          names[2]!.stateName,
          names.at(-1)!.teamName,
        ],
        [null, null, null, null],
      );

      const mcpB = { ...actorB, source: 'mcp' };
      const sorted = await createIssue({ teamId: b.team, title: `stored ${stamp}` }, mcpB);
      assert.equal(sorted.assignee, null);
      assert.equal(sorted.project, null);
      const waits = await createIssue({ title: `stored ${stamp}` }, mcpB);
      assert.equal(waits.team.id, b.intake, 'not routed');
      assert.deepEqual(await caller.issue.get({ ref: a.identifier }).then((i) => i.id), b.issue);
      const after = await db
        .select()
        .from(schema.triageRules)
        .where(
          inArray(
            schema.triageRules.id,
            rules.map((r) => r.id),
          ),
        )
        .orderBy(schema.triageRules.position);
      const said = after.filter((r) => r.teamId === b.team).map((r) => r.lastConflict?.message);
      for (const message of said.slice(1, 4)) assert.match(message ?? '', /set a removed one$/);
      assert.match(said[4] ?? '', /a deleted team/);
      await db.delete(schema.triageRules).where(
        inArray(
          schema.triageRules.id,
          rules.map((r) => r.id),
        ),
      );
      assert.ok(withRules.length > untouched.length);
      assert.deepEqual(await rowsOfA(), untouched);
    });

    await t.test('the calendar has the workspace’s dates only', async () => {
      const entries = await listCalendarEntries(actorB);
      assert.ok(entries.length > 0);
      assertNoLeak(entries, 'the calendar');
    });

    await t.test('connectors keep their state and their issues per workspace', async () => {
      const [inA, inB] = [actorA, actorB].map((s) => createConnectorContext('generic', s));
      await inB!.setState({ cursor: 'b' });
      assert.deepEqual(await rowsOfA(), untouched, 'state written in B');
      assert.equal((await inA!.getState()).cursor, null, 'and not seen in A');
      const again = await inB!.upsertIssue({ externalId: 'same-id', title: 'Changed' });
      assert.equal(again.created, false, 'the same id from the same source, in B');
      assert.deepEqual(await rowsOfA(), untouched, 'A’s issue with that external id');
      assertNoLeak(await inB!.issues.list({ includeTriage: true }), 'a connector’s list');
      assert.equal(await inB!.issues.get(a.issue), null);
    });

    await t.test('the agent and triage suggestions read their own workspace', async () => {
      let prompts = '';
      const model = new MockLanguageModelV4({
        doGenerate: async (options) => {
          prompts += JSON.stringify(options.prompt);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  team: { key: a.onlyKey, reason: 'x' },
                  labels: [{ name: 'Bug', reason: 'x' }],
                  duplicates: [],
                }),
              },
            ],
            finishReason: { unified: 'stop', raw: undefined },
            usage: {
              inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
            warnings: [],
          };
        },
      });
      await caller.triage.workspace.enable({});
      const asked = await createIssue(
        { title: `Leaking pipe ${stamp}` },
        { ...actorB, source: 'mcp' },
      );
      const suggested = await getSuggestions(asked.id, actorB, {}, { model });
      assertNoLeak(suggested, 'suggestions');
      assert.ok(suggested.available && suggested.status === 'ready' && !suggested.team);
      // A cached suggestion naming A's team and issue (see "already stored" above).
      await db
        .update(schema.triageSuggestions)
        .set({ teamId: a.other, duplicates: [{ issueId: a.issue, reason: 'x' }] })
        .where(eq(schema.triageSuggestions.issueId, asked.id));
      const cached = await getSuggestions(asked.id, actorB, {}, { model });
      assertNoLeak(cached, 'cached suggestions');
      assert.ok(cached.available && cached.status === 'ready' && !cached.duplicates.length);
      await db
        .delete(schema.triageSuggestions)
        .where(eq(schema.triageSuggestions.issueId, asked.id));
      assert.match(prompts, /ONLYB/);
      assert.ok(!prompts.includes('ONLYA'), 'A’s teams in the prompt');
      const titles = prompts.match(new RegExp(`Leaking pipe two ${stamp}`, 'g'))!;
      const alone = await db.$count(
        schema.issues,
        sql`${schema.issues.workspaceId} = ${beta.ws.id} and ${schema.issues.title} = ${`Leaking pipe two ${stamp}`}`,
      );
      assert.ok(titles.length <= alone * 2, 'once as a recent title and once as a candidate');

      const message = { id: 'x', role: 'user' as const, parts: [{ type: 'text', text: 'Hi' }] };
      await assert.rejects(
        runAgentTurn({ chatId: a.chat, message }, personB, new AbortController().signal, { model }),
        NotFoundError,
        'A’s chat',
      );
      assert.deepEqual(await rowsOfA(), untouched);
    });

    await t.test('a request acts in the workspace it names, or gets one 404', async () => {
      const app = new Hono().route('/', authRoutes).route('/', agentRoutes).route('/', mcpRoutes);
      app.get('/as/:id', async (c) => {
        const id = c.req.param('id');
        const [user] = await db.select().from(schema.users).where(eq(schema.users.id, id));
        startSession(c, user!);
        return c.text('ok');
      });
      app.get('/who', async (c) => c.json(await requestAuth(c)));
      app.get('/teams', async (c) => {
        const answer = await outcome(async () =>
          appRouter.createCaller(await requestAuth(c)).team.list(),
        );
        return c.json(answer);
      });
      const signIn = async (id: string) =>
        (await app.request(`/as/${id}`)).headers.get('set-cookie')!.split(';')[0]!;
      const teams = async (headers: Record<string, string>) =>
        (await (await app.request('/teams', { headers })).json()) as {
          ok: boolean;
          message?: string;
          value?: { id: string }[];
        };

      const cookie = await signIn(beta.member.id);
      const mine = await teams({ cookie, 'x-workspace': beta.ws.slug });
      assert.ok(mine.value!.some((x) => x.id === b.team));
      assertNoLeak(mine, 'the team list');

      const theirs = await teams({ cookie, 'x-workspace': alpha.ws.slug });
      assert.deepEqual(theirs, { ok: false, message: NO_WORKSPACE });
      for (const slug of ['no-such-workspace', '']) {
        assert.deepEqual(await teams({ cookie, 'x-workspace': slug }), theirs, `slug "${slug}"`);
      }
      // Without the header it is the first workspace, which they aren't in either.
      assert.deepEqual(await teams({ cookie }), theirs);
      for (const slug of [alpha.ws.slug, 'no-such-workspace']) {
        const chat = await app.request('/agent/chat', {
          method: 'POST',
          headers: { cookie, 'x-workspace': slug, 'content-type': 'application/json' },
          body: '{}',
        });
        assert.equal(chat.status, 404);
        assert.deepEqual(await chat.json(), { error: NO_WORKSPACE });
      }

      // The API token acts for the server owner, who isn't in A: running the server is no way in.
      const token = { authorization: 'Bearer machine-token' };
      const first = await db.$count(
        schema.teams,
        sql`${schema.teams.workspaceId} = ${FIRST_WORKSPACE.workspaceId} and ${schema.teams.kind} = 'team'`,
      );
      assert.equal((await teams(token)).value!.length, first);
      assert.deepEqual(await teams({ ...token, 'x-workspace': alpha.ws.slug }), theirs);

      // A connection reads the workspace it was approved in, while whoever approved it is in it.
      const mcp = (accessToken: string) =>
        app.request('/mcp', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${accessToken}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'list_teams', arguments: {} },
          }),
        });
      const allowed = await (await mcp(b.accessToken)).text();
      assert.ok(allowed.includes(b.team));
      assertNoLeak(allowed, '/mcp');
      const approver = and(
        eq(schema.memberships.workspaceId, beta.ws.id),
        eq(schema.memberships.userId, beta.owner.id),
      );
      const access = (deactivatedAt: Date | null) =>
        db.update(schema.memberships).set({ deactivatedAt }).where(approver);
      await access(new Date());
      const refused = await mcp(b.accessToken);
      assert.equal(refused.status, 403, 'they are still in A, which this is not for');
      assert.ok(!(await refused.text()).includes(b.team));
      await access(null);

      // Removed from one workspace: refused there from the next request on, and not signed out elsewhere.
      const member = await signIn(beta.member.id);
      const both = { workspaceId: alpha.ws.id, userId: beta.member.id };
      await db.insert(schema.memberships).values({ ...both, role: 'member' });
      await db.insert(schema.assignees).values({ ...both, kind: 'person', name: 'Guest' });
      assert.ok((await teams({ cookie: member, 'x-workspace': alpha.ws.slug })).ok);
      // The invites they made stop working there only.
      const invited = async (workspaceId: string) => {
        const [link] = await db
          .insert(schema.accountLinks)
          .values({
            kind: 'invite',
            workspaceId,
            tokenHash: crypto.randomUUID(),
            email: `by-member-${stamp}@example.com`,
            role: 'member',
            createdBy: beta.member.id,
            expiresAt: new Date(later(1)),
          })
          .returning();
        return link!.id;
      };
      const links = [await invited(alpha.ws.id), await invited(beta.ws.id)];
      await caller.user.deactivate({ id: beta.member.id });
      const inBeta = await teams({ cookie: member, 'x-workspace': beta.ws.slug });
      assert.deepEqual(inBeta, theirs);
      assert.ok((await teams({ cookie: member, 'x-workspace': alpha.ws.slug })).ok);
      const kept = await db
        .select({ id: schema.accountLinks.id })
        .from(schema.accountLinks)
        .where(inArray(schema.accountLinks.id, links));
      assert.deepEqual(kept, [{ id: links[0] }]);
      // The last one: signed out everywhere.
      const inA = appRouter.createCaller({
        auth: 'session',
        account: null,
        person: (await personIn(alpha.owner.id, actorA))!,
      });
      await inA.user.deactivate({ id: beta.member.id });
      const who = await (await app.request('/who', { headers: { cookie: member } })).json();
      assert.deepEqual(who, { auth: null, account: null, person: null });
    });

    await t.test('a busy workspace doesn’t push another’s events out of its inbox', async () => {
      const mcpB = { ...actorB, source: 'mcp' };
      const { id } = await createIssue({ teamId: b.sub, title: 'Older news' }, mcpB);
      await db.execute(sql`
        with made as (
          insert into issues (workspace_id, team_id, state_id, number, title)
          select workspace_id, team_id, state_id, 1000 + n, 'Newer news'
            from issues, generate_series(1, 150) n where id = ${a.issue}
          returning id
        ),
        -- B's owner follows them, being in A too.
        followed as (
          insert into issue_subscriptions (issue_id, user_id)
          select id, ${beta.owner.id} from made
        )
        insert into issue_history (issue_id, field, source, created_at)
        select id, 'created', 'mcp', now() + interval '1 minute' from made`);
      assert.ok((await caller.inbox.list()).some((i) => i.issue.id === id));
    });

    await pool.end();
  },
);
