import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER, via } from '../test-actors';
import { FIRST_WORKSPACE } from './scope';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'attribution: changes carry their person, and two people never merge',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema } = await import('../db');
    const { and, eq } = await import('drizzle-orm');
    const { ownerActor } = await import('./actor');
    const { assignableId } = await import('./assignees');
    const { createConnectorContext } = await import('./connector-context');
    const issues = await import('./issues');
    const activity = await import('./project-activity');
    const { createProject } = await import('./projects');
    const { createRecurringIssue } = await import('./recurring-issues');
    const { addRelation, removeRelation } = await import('./relations');
    const { addIssueResource, removeIssueResource } = await import('./issue-resources');
    const { createTeam } = await import('./teams');
    const { enableTriage } = await import('./triage');
    const { createRule } = await import('./triage-rules');
    const { deactivate, ownerUser } = await import('./users');
    const { todayISO } = await import('../lib/dates');
    const { appRouter } = await import('../trpc');

    await runMigrations();
    const suffix = Date.now().toString(36);
    const join = async (name: string) => {
      const [user] = await db
        .insert(schema.users)
        .values({ email: `${name}-${suffix}@example.com` })
        .returning();
      await db
        .insert(schema.memberships)
        .values({ ...FIRST_WORKSPACE, userId: user!.id, role: 'member' });
      const [assignee] = await db
        .insert(schema.assignees)
        .values({ ...FIRST_WORKSPACE, kind: 'person', name: `${name} ${suffix}`, userId: user!.id })
        .returning();
      return { id: user!.id, name: assignee!.name, assigneeId: assignee!.id };
    };
    const ana = await join('Ana');
    const sam = await join('Sam');
    const [asAna, asSam] = [via('user', ana.id), via('user', sam.id)];
    const team = await createTeam({ key: `A${suffix.slice(-4)}`, name: `Attr ${suffix}` }, USER);
    const create = (title: string, actor = asAna) =>
      issues.createIssue({ title: `${title} ${suffix}`, teamId: team.id }, actor);
    const rows = async (id: string, field: string) =>
      (await issues.getIssue(id, USER)).history.filter((h) => h.field === field);
    const caller = (user: { id: string; name: string }, role: 'member' | 'admin' = 'member') =>
      appRouter.createCaller({
        auth: 'session',
        account: null,
        person: { ...FIRST_WORKSPACE, ...user, email: null, role, isServerOwner: false },
      });

    await t.test(
      'the person and the source are recorded, and only an id and a name shown',
      async () => {
        const issue = await create('one');
        await issues.updateIssue(issue.id, { state: 'Todo' }, asAna);
        await issues.addComment(issue.id, 'hi', asSam);
        await issues.updateIssue(issue.id, { title: `renamed ${suffix}` }, via('mcp', sam.id));
        const got = await issues.getIssue(issue.id, USER);
        assert.deepEqual(got.comments[0]!.by, { id: sam.id, name: sam.name });
        const status = (await rows(issue.id, 'status'))[0]!;
        assert.deepEqual([status.source, status.by?.name], ['user', ana.name]);
        const title = (await rows(issue.id, 'title'))[0]!;
        assert.deepEqual([title.source, title.by?.name], ['mcp', sam.name]);
      },
    );

    await t.test('a webhook is nobody; Obsidian is the owner', async () => {
      const hook = await createConnectorContext('generic', USER).upsertIssue({
        externalId: `h${suffix}`,
        title: 'hook',
        teamKey: team.key,
      });
      const created = (await rows(hook.identifier, 'created'))[0]!;
      assert.deepEqual([created.source, created.by], ['generic', null]);
      const note = await createConnectorContext('obsidian', USER).issues.create({
        title: 'note',
        teamKey: team.key,
      });
      assert.equal((await rows(note.id, 'created'))[0]!.by?.id, (await ownerUser(USER)).id);
    });

    await t.test('one person’s edits merge; another’s never do', async () => {
      const issue = await create('merge');
      await issues.updateIssue(issue.id, { priority: 3 }, asAna);
      await issues.updateIssue(issue.id, { priority: 2 }, asAna);
      assert.equal((await rows(issue.id, 'priority')).length, 1);
      await issues.updateIssue(issue.id, { priority: 4 }, asSam);
      assert.deepEqual(
        (await rows(issue.id, 'priority')).map((h) => h.by?.name),
        [ana.name, sam.name],
      );
    });

    await t.test('undoing someone else’s change leaves both', async () => {
      const issue = await create('undo');
      const other = await create('other');
      await issues.updateIssue(issue.id, { state: 'Todo' }, asAna);
      await issues.updateIssue(issue.id, { state: 'Backlog' }, asSam);
      assert.equal((await rows(issue.id, 'status')).length, 2);

      await addRelation({ ref: issue.id, kind: 'related', otherRef: other.id }, asAna);
      await removeRelation({ ref: issue.id, otherRef: other.id }, asSam);
      assert.equal((await rows(issue.id, 'relation')).length, 2);

      const link = await addIssueResource(
        { ref: issue.id, url: 'http://127.0.0.1:9/x', title: 'x' },
        asAna,
      );
      await removeIssueResource(link.id, asSam);
      assert.equal((await rows(issue.id, 'link')).length, 2);

      await issues.deleteIssue(issue.id, asAna);
      await issues.restoreIssue(issue.id, asSam);
      assert.equal((await rows(issue.id, 'deleted')).length, 1);
      assert.equal((await rows(issue.id, 'restored')).length, 1);
    });

    await t.test('"me" is whoever acts, and nobody for a webhook', async () => {
      const issue = await create('me');
      const mine = await issues.updateIssue(issue.id, { assignee: 'me' }, via('mcp', sam.id));
      assert.equal(mine.assignee?.id, sam.assigneeId);
      const his = await issues.updateIssue(issue.id, { assignee: 'me' }, asAna);
      assert.equal(his.assignee?.id, ana.assigneeId);
      await assert.rejects(
        issues.updateIssue(issue.id, { assignee: 'me' }, via('generic')),
        /needs a person/,
      );
      const list = await caller(sam).assignee.list();
      assert.equal(list[0]!.id, sam.assigneeId, 'yourself first');
      assert.deepEqual(list.filter((a) => a.isMe).length, 1);
    });

    await t.test(
      'rules and recurring issues assign a colleague, or an owner called Me',
      async () => {
        await enableTriage(team.id, USER);
        const owner = await ownerActor('user', USER);
        const [ownerRow] = await db
          .select()
          .from(schema.assignees)
          .where(
            and(
              eq(schema.assignees.userId, owner.userId!),
              eq(schema.assignees.workspaceId, USER.workspaceId),
            ),
          );
        await db
          .update(schema.assignees)
          .set({ name: 'Me' })
          .where(eq(schema.assignees.id, ownerRow!.id));
        const rule = (contains: string, assignee: string) =>
          createRule(
            {
              teamId: team.id,
              name: contains,
              conditions: [{ field: 'text', in: 'title', anyOf: [contains] }],
              actions: [{ type: 'assignee', assignee }],
            },
            owner,
          );
        await rule('for-sam', sam.name);
        await rule('for-owner', 'me');
        assert.equal((await create('for-sam', via('mcp', ana.id))).assignee?.id, sam.assigneeId);
        assert.equal((await create('for-owner', via('mcp', ana.id))).assignee?.id, ownerRow!.id);

        for (const [who, id] of [
          [sam.name, sam.assigneeId],
          ['me', ownerRow!.id],
        ] as const) {
          const title = `weekly ${id}`;
          await createRecurringIssue(
            {
              title,
              teamId: team.id,
              assignee: who,
              firstDueDate: todayISO(),
              intervalCount: 1,
              intervalUnit: 'week',
            },
            owner,
          );
          const [spawned] = await issues.listIssues({ query: title }, USER);
          assert.equal(spawned?.assignee?.id, id);
          assert.equal((await rows(spawned!.id, 'created'))[0]!.by, null);
        }
        await db
          .update(schema.assignees)
          .set({ name: ownerRow!.name })
          .where(eq(schema.assignees.id, ownerRow!.id));
      },
    );

    await t.test('only the author or an admin deletes a project comment or update', async () => {
      const project = await createProject({ name: `P ${suffix}` }, USER);
      const comment = await activity.addProjectComment({ projectId: project.id, body: 'a' }, asAna);
      const update = await activity.postProjectUpdate(
        { projectId: project.id, health: 'on_track', body: '' },
        asAna,
      );
      const forbidden = { code: 'FORBIDDEN' };
      await assert.rejects(
        caller(sam).projectActivity.deleteComment({ id: comment.id }),
        forbidden,
      );
      await assert.rejects(caller(sam).projectActivity.deleteUpdate({ id: update.id }), forbidden);
      const feed = await caller(sam).projectActivity.list({ projectId: project.id });
      assert.deepEqual(
        feed.map((e) => e.row.by?.name),
        [ana.name, ana.name],
      );
      await caller(ana).projectActivity.deleteComment({ id: comment.id });
      await caller(sam, 'admin').projectActivity.deleteUpdate({ id: update.id });
      assert.equal((await activity.listProjectActivity(project.id, USER)).length, 0);
    });

    await t.test('a picture is one’s own; a deactivated person keeps their name', async () => {
      const image = 'data:image/png;base64,AAAA';
      await caller(sam).assignee.setMyImage({ image });
      const seen = (await caller(ana).assignee.list()).filter((a) => a.image === image);
      assert.deepEqual(
        seen.map((a) => a.id),
        [sam.assigneeId],
      );
      await assert.rejects(caller(sam).assignee.setMyImage({ image: 'javascript:1' }), /small PNG/);

      const issue = await create('gone', asSam);
      await deactivate(sam.id, { ...FIRST_WORKSPACE, id: ana.id });
      assert.equal((await rows(issue.id, 'created'))[0]!.by?.name, sam.name);
      assert.equal(await assignableId(db, sam.assigneeId, USER), null);
      await deactivate(ana.id, { ...FIRST_WORKSPACE, id: sam.id });
    });
  },
);
