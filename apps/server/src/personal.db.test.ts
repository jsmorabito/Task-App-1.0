import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SessionUser } from './services/users';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
//
// Two people in one workspace: Ana, its owner, and Sam, a member. What is personal (the inbox, reminders,
// favorites, the checklist, chats, connected apps, the calendar address) is one's own, whatever the role.
// isolation.db.test.ts is the same between workspaces.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'personal: two people in one workspace each have their own',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    process.env.API_TOKEN = 'machine-token';
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.CALENDAR_TOKEN = '';
    const { runMigrations } = await import('./db/migrate');
    const { db, pool, schema } = await import('./db');
    const { and, eq, inArray } = await import('drizzle-orm');
    const { MockLanguageModelV4 } = await import('ai/test');
    const { calendarRoutes } = await import('./routes/calendar');
    const { mcpRoutes } = await import('./routes/mcp');
    const { MODEL_FAILED, runAgentTurn } = await import('./services/agent');
    const issues = await import('./services/issues');
    const oauth = await import('./services/oauth');
    const { createTeam } = await import('./services/teams');
    const triage = await import('./services/triage');
    const { createRule } = await import('./services/triage-rules');
    const { getSuggestions } = await import('./services/triage-suggestions');
    const { personIn } = await import('./services/users');
    const { TOOLS } = await import('./tools');
    const { appRouter } = await import('./trpc');

    await runMigrations();
    const stamp = Date.now().toString(36);
    const [ws] = await db
      .insert(schema.workspaces)
      .values({ slug: `personal-${stamp}`, name: 'Personal' })
      .returning();
    const scope = { workspaceId: ws!.id };

    const join = async (name: string, role: 'owner' | 'member') => {
      const [user] = await db
        .insert(schema.users)
        .values({ email: `${name}-${stamp}@example.com` })
        .returning();
      const ids = { ...scope, userId: user!.id };
      await db.insert(schema.memberships).values({ ...ids, role });
      await db.insert(schema.assignees).values({ ...ids, kind: 'person', name });
      const person: SessionUser = (await personIn(user!.id, scope))!;
      return {
        person,
        me: { ...ids, source: 'user' },
        via: (source: string) => ({ ...ids, source }),
        api: appRouter.createCaller({ auth: 'session', account: person, person }),
        tool: (tool: string, args: Record<string, unknown> = {}) =>
          TOOLS.find((x) => x.name === tool)!.run(args, { ...ids, source: 'mcp' }),
      };
    };
    const ana = await join('Ana', 'owner');
    const sam = await join('Sam', 'member');
    type Who = typeof ana;
    const nobody = (source: string) => ({ ...scope, source, userId: null });
    const team = await createTeam({ key: 'PER', name: 'Team' }, ana.me);

    const inbox = async (who: Who, id: string) =>
      (await who.api.inbox.list()).find((row) => row.issue.id === id);
    /** The kind of the latest event on it, or null when it isn't in their inbox. */
    const news = async (who: Who, id: string) => {
      const row = await inbox(who, id);
      return row ? (row.latest.field ?? row.latest.kind) : null;
    };
    const make = (who: Who, title: string, rest: object = {}) =>
      issues.createIssue({ teamId: team.id, title: `${title} ${stamp}`, ...rest }, who.me);
    const comment = (who: Who, ref: string) => who.api.issue.addComment({ ref, body: 'Hello' });
    const missing = { code: 'NOT_FOUND' };

    await t.test(
      'a mention in a comment reaches that person, also after unsubscribing',
      async () => {
        const idOf = async (who: Who) => (await who.api.assignee.list()).find((a) => a.isMe)!.id;
        const issue = await make(ana, 'Mention');
        const at = `[@Sam](/person/${await idOf(sam)})`;
        await comment(ana, issue.id);
        assert.equal(await news(sam, issue.id), null);
        await ana.api.issue.addComment({ ref: issue.id, body: `${at} can you look?` });
        assert.equal((await inbox(sam, issue.id))!.latest.mentionsMe, true);
        assert.equal((await inbox(sam, issue.id))!.unreadCount, 1);

        await sam.api.issue.setSubscribed({ ref: issue.id, subscribed: false });
        await comment(ana, issue.id);
        assert.equal(await news(sam, issue.id), null);
        await ana.api.issue.addComment({ ref: issue.id, body: at });
        assert.equal(await news(sam, issue.id), 'comment');
        // Mentioning oneself is no news, and an id from nowhere is only text.
        await ana.api.issue.addComment({
          ref: issue.id,
          body: `[@Ana](/person/${await idOf(ana)}) [@x](/person/${crypto.randomUUID()})`,
        });
        assert.equal(await news(ana, issue.id), null);
      },
    );

    await t.test('someone in another workspace is never reached by a mention', async () => {
      const [other] = await db
        .insert(schema.workspaces)
        .values({ slug: `mention-${stamp}`, name: 'Other' })
        .returning();
      const [user] = await db.insert(schema.users).values({}).returning();
      const ids = { workspaceId: other!.id, userId: user!.id };
      await db.insert(schema.memberships).values({ ...ids, role: 'owner' });
      const [outsider] = await db
        .insert(schema.assignees)
        .values({ ...ids, kind: 'person', name: 'Out' })
        .returning();
      const issue = await make(ana, 'Outsider');
      await ana.api.issue.addComment({ ref: issue.id, body: `[@Out](/person/${outsider!.id})` });
      const rows = await db
        .select()
        .from(schema.issueSubscriptions)
        .where(eq(schema.issueSubscriptions.userId, user!.id));
      assert.deepEqual(rows, []);
    });

    await t.test('a description somebody else changed is not overwritten unseen', async () => {
      const issue = await make(ana, 'Shared', { description: 'start' });
      const project = await ana.api.project.create({ name: 'Shared', description: 'start' });
      const initiative = await ana.api.initiative.create({ name: 'Shared', description: 'start' });
      type Text = { description: string; descriptionBase?: string };
      const kinds = [
        (who: Who, patch: Text) => who.api.issue.update({ ref: issue.id, patch }),
        (who: Who, patch: Text) => who.api.project.update({ id: project.id, patch }),
        (who: Who, patch: Text) => who.api.initiative.update({ id: initiative.id, patch }),
      ];
      for (const save of kinds) {
        await save(sam, { description: 'Sam', descriptionBase: 'start' });
        await assert.rejects(save(ana, { description: 'Ana', descriptionBase: 'start' }), {
          code: 'CONFLICT',
        });
        // The same text again (a retry), then on top of Sam's, then without asking.
        await save(ana, { description: 'Sam', descriptionBase: 'start' });
        await save(ana, { description: 'both', descriptionBase: 'Sam' });
        assert.equal((await save(sam, { description: 'last' })).description, 'last');
      }
      // Two saves at once from the same start: one of them is told.
      const both = await Promise.allSettled(
        [ana, sam].map((who) =>
          who.api.issue.update({
            ref: issue.id,
            patch: { description: who.person.name, descriptionBase: 'last' },
          }),
        ),
      );
      assert.deepEqual(both.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    });

    await t.test('saving an issue does not wait for a comment being added to it', async () => {
      const issue = await make(ana, 'Busy');
      await db.transaction(async (tx) => {
        await tx.insert(schema.comments).values({ issueId: issue.id, body: 'x', source: 'user' });
        const saved = ana.api.issue.update({ ref: issue.id, patch: { title: 'Saved' } });
        const late = new Promise((_, no) => setTimeout(no, 5000, new Error('it waited')).unref());
        await Promise.race([saved, late]);
      });
    });

    await t.test('a comment has a longest length', async () => {
      const issue = await make(ana, 'Long');
      const say = (n: number) => ana.api.issue.addComment({ ref: issue.id, body: '['.repeat(n) });
      await say(100_000);
      await assert.rejects(say(100_001), /at most 100,000 characters/);
    });

    try {
      await t.test('assigned: subscribed, and the assignment is in their inbox', async () => {
        const issue = await make(ana, 'Assigned');
        assert.equal(await news(sam, issue.id), null);
        await ana.api.issue.update({ ref: issue.id, patch: { assignee: 'Sam' } });
        const row = await inbox(sam, issue.id);
        assert.equal(row?.latest.field, 'assignee');
        assert.equal(row?.latest.by?.name, 'Ana');
        assert.equal(row?.unreadCount, 1, 'what came before it is not news to them');
        assert.equal((await sam.api.issue.get({ ref: issue.id })).subscribed, true);
        assert.equal(await news(ana, issue.id), null, 'her own doing');

        const given = await make(ana, 'Created for', { assignee: 'Sam' });
        assert.equal(await news(sam, given.id), 'created');
      });

      await t.test('an unsubscribe holds through an assignment and a comment', async () => {
        const issue = await make(ana, 'Unsubscribed');
        await sam.api.issue.setSubscribed({ ref: issue.id, subscribed: false });
        await ana.api.issue.update({ ref: issue.id, patch: { assignee: 'Sam' } });
        await comment(sam, issue.id);
        await comment(ana, issue.id);
        assert.equal(await news(sam, issue.id), null);
        assert.equal((await sam.api.issue.get({ ref: issue.id })).subscribed, false);
        await sam.api.issue.setSubscribed({ ref: issue.id, subscribed: true });
        assert.equal(await news(sam, issue.id), 'comment');
        assert.equal((await ana.api.issue.get({ ref: issue.id })).subscribed, true, 'hers is hers');
      });

      await t.test('what nobody made is the owner’s to see', async () => {
        const issue = await issues.createIssue(
          { teamId: team.id, title: `Hook ${stamp}` },
          nobody('generic'),
        );
        assert.equal(await news(ana, issue.id), 'created');
        assert.equal(await news(sam, issue.id), null);
      });

      await t.test('a colleague’s comment is news to who follows, not to its author', async () => {
        const issue = await make(ana, 'Commented');
        await comment(sam, issue.id);
        const row = await inbox(ana, issue.id);
        assert.deepEqual([row?.latest.kind, row?.unread], ['comment', true]);
        assert.equal(row?.latest.by?.name, 'Sam');
        assert.equal(await news(sam, issue.id), null);
        // Commenting subscribed him: a reply reaches him.
        await comment(ana, issue.id);
        assert.equal(await news(sam, issue.id), 'comment');
      });

      await t.test('a comment made while triaging subscribes its author too', async () => {
        const queue = await createTeam({ key: 'PTC', name: 'Queue with comments' }, ana.me);
        await triage.enableTriage(queue.id, ana.me);
        const actions = {
          accept: (id: string) => triage.acceptIssue(id, { comment: 'Why?' }, sam.me),
          decline: (id: string) => triage.declineIssue(id, { comment: 'Why?' }, sam.me),
          route: (id: string) =>
            triage.routeIssue(id, { teamKey: team.key, comment: 'Why?' }, sam.me),
        };
        for (const [name, act] of Object.entries(actions)) {
          const issue = await issues.createIssue(
            { teamId: queue.id, title: `To ${name}` },
            nobody('generic'),
          );
          await act(issue.id);
          assert.equal((await sam.api.issue.get({ ref: issue.id })).subscribed, true, name);
          await comment(ana, issue.id);
          assert.equal(await news(sam, issue.id), 'comment', name);
        }
      });

      await t.test('someone who doesn’t follow an issue hears nothing of it', async () => {
        const issue = await make(sam, 'Not followed');
        await comment(sam, issue.id);
        assert.equal(await news(ana, issue.id), null, 'the owner neither');
      });

      await t.test('a colleague’s wording and labels are quiet, the rest is news', async () => {
        const issue = await make(ana, 'Edited');
        const patch = (p: object) => sam.api.issue.update({ ref: issue.id, patch: p });
        await patch({ title: `Edited more ${stamp}`, description: 'New', labels: ['Bug'] });
        assert.equal(await news(ana, issue.id), null);
        await patch({ priority: 1 });
        assert.equal(await news(ana, issue.id), 'priority');
        // Claude's edits are news whatever the field, to whoever it did them for too.
        const his = await make(sam, 'By Claude');
        await sam.tool('update_issue', { ref: his.id, title: `By Claude, again ${stamp}` });
        assert.equal(await news(sam, his.id), 'title');
      });

      await t.test('one’s agent chat is quiet to oneself, news to colleagues', async () => {
        const issue = await make(ana, 'From a chat');
        await issues.addComment(issue.id, 'Hi', sam.me);
        await sam.api.inbox.archiveAll({});
        await issues.updateIssue(issue.id, { priority: 2 }, sam.via('agent-chat'));
        assert.equal(await news(ana, issue.id), 'priority');
        assert.equal(await news(sam, issue.id), null);
      });

      await t.test(
        'Claude’s comment for someone subscribes them and is in their inbox',
        async () => {
          const issue = await make(ana, 'Claude comments');
          await sam.tool('add_comment', { ref: issue.id, body: 'Looked at it' });
          assert.equal(await news(sam, issue.id), 'comment');
          assert.equal(await news(ana, issue.id), 'comment');
        },
      );

      await t.test('a triage rule’s own changes are quiet, what it hands over isn’t', async () => {
        const queue = await createTeam({ key: 'PTR', name: 'Queue' }, ana.me);
        await triage.enableTriage(queue.id, ana.me);
        await createRule(
          {
            teamId: queue.id,
            name: 'To Sam',
            conditions: [{ field: 'text', in: 'title', anyOf: ['handover'] }],
            actions: [
              { type: 'assignee', assigneeId: (await assigneeId(sam))! },
              { type: 'priority', value: 1 },
            ],
          },
          ana.me,
        );
        const issue = await issues.createIssue(
          { teamId: queue.id, title: 'A handover' },
          nobody('generic'),
        );
        assert.equal(issue.assignee?.name, 'Sam');
        for (const who of [ana, sam]) {
          const row = await inbox(who, issue.id);
          assert.deepEqual([row?.latest.field, row?.unreadCount], ['created', 1]);
        }
      });

      await t.test('read and archive marks, and the count, are one’s own', async () => {
        const issue = await make(ana, 'Marks', { assignee: 'Sam' });
        await issues.addComment(issue.id, 'From outside', nobody('generic'));
        assert.equal((await inbox(ana, issue.id))?.unread, true);
        const before = await sam.api.inbox.unreadCount();
        await ana.api.inbox.archive({ refs: [issue.id] });
        assert.equal(await news(ana, issue.id), null);
        assert.equal((await inbox(sam, issue.id))?.unread, true);
        await ana.api.inbox.markAllRead();
        assert.equal(await ana.api.inbox.unreadCount(), 0);
        assert.equal(await sam.api.inbox.unreadCount(), before);
        await sam.api.inbox.markRead({ refs: [issue.id] });
        assert.equal(await sam.api.inbox.unreadCount(), before - 1);

        await ana.api.issue.delete({ ref: issue.id });
        assert.equal(await news(sam, issue.id), null, 'trashed: in nobody’s');
      });

      await t.test('reminders: one each, seen and heard by who set it', async () => {
        const issue = await make(ana, 'Reminder');
        const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
        const reminder = async (who: Who) =>
          (await who.api.issue.get({ ref: issue.id })).reminder?.remindAt.toISOString();
        const [hers, his] = [at(1), at(2)];
        await ana.api.reminder.set({ ref: issue.id, remindAt: hers });
        assert.equal(await reminder(sam), undefined);
        await sam.api.reminder.set({ ref: issue.id, remindAt: his });
        assert.deepEqual([await reminder(ana), await reminder(sam)], [hers, his]);
        await ana.api.reminder.clear({ ref: issue.id });
        assert.deepEqual([await reminder(ana), await reminder(sam)], [undefined, his]);
        // His comes due: in his inbox though he doesn't follow the issue, and not in hers.
        await db
          .update(schema.issueReminders)
          .set({ remindAt: new Date(Date.now() - 1000) })
          .where(eq(schema.issueReminders.issueId, issue.id));
        assert.equal((await sam.api.issue.get({ ref: issue.id })).subscribed, false);
        assert.equal(await news(sam, issue.id), 'reminder');
        assert.equal(await news(ana, issue.id), null);
      });

      await t.test('favorites and folders', async () => {
        const target = { kind: 'team' as const, id: team.id };
        await ana.api.favorite.add(target);
        await sam.api.favorite.add(target);
        const folder = await sam.api.favorite.createFolder({ name: 'His' });
        const his = (await sam.api.favorite.list()).favorites[0]!;
        const hers = (await ana.api.favorite.list()).favorites[0]!;
        assert.deepEqual((await ana.api.favorite.list()).folders, []);

        const state = async () => JSON.stringify(await sam.api.favorite.list());
        const untouched = await state();
        const { favorite } = ana.api;
        await assert.rejects(favorite.renameFolder({ id: folder.id, name: 'Hers' }), missing);
        await assert.rejects(favorite.deleteFolder({ id: folder.id }), missing);
        await assert.rejects(favorite.move({ id: his.id, folderId: null }), missing);
        await assert.rejects(favorite.move({ id: hers.id, folderId: folder.id }), missing);
        await favorite.arrange({
          entries: [{ type: 'folder', id: folder.id, children: [his.id, hers.id] }],
        });
        assert.equal((await favorite.list()).favorites[0]!.folderId, null);
        await favorite.remove(target);
        assert.deepEqual((await favorite.list()).favorites, []);
        assert.equal(await state(), untouched);
      });

      await t.test('the checklist, on the web and in tools', async () => {
        const item = await sam.api.checklist.add({ text: 'Milk' });
        assert.ok(!('userId' in item));
        assert.deepEqual(await ana.api.checklist.list(), []);
        assert.deepEqual(await ana.tool('list_checklist'), []);
        await assert.rejects(ana.api.checklist.setDone({ id: item.id, done: true }), missing);
        await assert.rejects(ana.api.checklist.add({ id: item.id, text: 'x' }), /taken/);
        await assert.rejects(ana.tool('set_checklist_item_done', { id: item.id, done: true }));
        await assert.rejects(ana.tool('update_checklist_item', { id: item.id, text: 'x' }));
        await ana.tool('delete_checklist_item', { id: item.id });
        await ana.api.checklist.remove({ ids: [item.id] });
        assert.deepEqual(await sam.api.checklist.list(), [item]);
      });

      await t.test('the sidebar: arranging it changes only one’s own', async () => {
        const start = await sam.api.sidebar.get();
        const hidden = start.items.map((e) => ({
          ...e,
          show: e.id === 'projects' ? ('never' as const) : e.show,
        }));
        await sam.api.sidebar.save({ items: hidden });
        const saved = await sam.api.sidebar.get();
        assert.deepEqual(saved, { items: hidden, customized: true });
        assert.deepEqual(await ana.api.sidebar.get(), start);
        await ana.api.sidebar.reset();
        assert.deepEqual(await sam.api.sidebar.get(), saved, "a reset is one's own too");
        await sam.api.sidebar.reset();
        assert.deepEqual(await sam.api.sidebar.get(), start);
      });

      await t.test(
        'my issues: assigned, created, subscribed and activity are each their own',
        async () => {
          const mine = async (who: Who, view: 'assigned' | 'created' | 'subscribed' | 'activity') =>
            (await who.api.issue.mine({ view })).map((row) => row.id);
          const issue = await make(ana, 'Mine');
          assert.ok((await mine(ana, 'created')).includes(issue.id));
          assert.ok((await mine(ana, 'subscribed')).includes(issue.id));
          assert.equal((await mine(ana, 'activity'))[0], issue.id);
          for (const view of ['assigned', 'created', 'subscribed', 'activity'] as const)
            assert.ok(!(await mine(sam, view)).includes(issue.id), view);

          await ana.api.issue.update({ ref: issue.id, patch: { assignee: 'Sam' } });
          assert.ok((await mine(sam, 'assigned')).includes(issue.id));
          assert.ok(!(await mine(ana, 'assigned')).includes(issue.id));
          assert.ok((await mine(sam, 'subscribed')).includes(issue.id));
          assert.ok(
            !(await mine(sam, 'activity')).includes(issue.id),
            'being given it is not doing',
          );

          const later = await make(ana, 'Later');
          await comment(sam, issue.id);
          assert.equal((await mine(sam, 'activity'))[0], issue.id);
          await comment(ana, issue.id);
          assert.deepEqual((await mine(ana, 'activity')).slice(0, 2), [issue.id, later.id]);

          await sam.api.issue.setSubscribed({ ref: issue.id, subscribed: false });
          assert.ok(!(await mine(sam, 'subscribed')).includes(issue.id));
          await ana.api.issue.delete({ ref: issue.id });
          assert.ok(!(await mine(sam, 'assigned')).includes(issue.id), 'in the trash');
        },
      );

      await t.test('chats are private, to the owner too', async () => {
        let calls = 0;
        let broken = false;
        const model = new MockLanguageModelV4({
          doStream: async () => {
            calls++;
            if (broken) throw new Error('no route to http://10.0.0.9:11434');
            return {
              stream: new ReadableStream({
                start(c) {
                  c.enqueue({ type: 'text-start', id: 't' });
                  c.enqueue({ type: 'text-delta', id: 't', delta: 'Sure.' });
                  c.enqueue({ type: 'text-end', id: 't' });
                  c.enqueue({
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: undefined },
                    usage: {
                      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                      outputTokens: { total: 1, text: 1, reasoning: 0 },
                    },
                  });
                  c.close();
                },
              }),
            };
          },
        });
        const say = async (
          who: Who,
          chatId: string,
          provider: 'openai-compatible' | 'claude-code' = 'openai-compatible',
        ) => {
          const parts = [{ type: 'text', text: 'A secret plan' }];
          const message = { id: crypto.randomUUID(), role: 'user' as const, parts };
          const signal = new AbortController().signal;
          const res = await runAgentTurn({ chatId, message }, who.person, signal, {
            model,
            provider,
          });
          const text = await res.text();
          await new Promise((r) => setTimeout(r, 50)); // the reply is stored after the last chunk
          return text;
        };
        const id = crypto.randomUUID();
        await say(sam, id);
        const before = await sam.api.agent.get({ id });
        assert.equal(before.messages.length, 2);
        assert.deepEqual(await ana.api.agent.list(), []);
        await assert.rejects(ana.api.agent.get({ id }), missing);
        await assert.rejects(ana.api.agent.rename({ id, title: 'Mine' }), missing);
        await ana.api.agent.delete({ id });
        await assert.rejects(say(ana, id), /Chat not found/);
        assert.equal(calls, 1, 'the model wasn’t asked');
        assert.deepEqual(await sam.api.agent.get({ id }), before);

        // The model's own error may describe the server: for its owner, not for a workspace's.
        broken = true;
        for (const who of [ana, sam]) {
          const answer = await say(who, crypto.randomUUID());
          assert.ok(answer.includes(MODEL_FAILED) && !answer.includes('10.0.0.9'));
        }
        const runsIt = { ...ana, person: { ...ana.person, isServerOwner: true } };
        assert.match(await say(runsIt, crypto.randomUUID()), /10\.0\.0\.9/);

        // Somebody's own Claude plan answers nobody else, and nothing is stored of the attempt.
        const asked = calls;
        const refused = crypto.randomUUID();
        for (const who of [ana, sam]) {
          await assert.rejects(say(who, refused, 'claude-code'), /only available to them/);
          await assert.rejects(who.api.agent.get({ id: refused }), missing);
        }
        assert.equal(calls, asked);
      });

      await t.test('suggestions made on that plan can be seen, not asked for', async () => {
        let calls = 0;
        const model = new MockLanguageModelV4({
          doGenerate: async () => {
            calls++;
            return {
              content: [{ type: 'text', text: '{"team":null,"labels":[],"duplicates":[]}' }],
              finishReason: { unified: 'stop', raw: undefined },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
              },
              warnings: [],
            };
          },
        });
        const [queue] = await db
          .select()
          .from(schema.teams)
          .where(and(eq(schema.teams.workspaceId, ws!.id), eq(schema.teams.key, 'PTR')));
        const issue = await issues.createIssue(
          { teamId: queue!.id, title: 'Suggest', triage: true },
          ana.me,
        );
        const onPlan = { model, provider: 'claude-code' as const };
        assert.equal((await getSuggestions(issue.id, sam.me, {}, onPlan)).available, false);
        assert.equal(calls, 0);
        await getSuggestions(issue.id, sam.me, {}, { model, provider: 'openai-compatible' });
        assert.equal(calls, 1);
        assert.equal((await getSuggestions(issue.id, sam.me, {}, onPlan)).available, true);
        assert.equal(calls, 1);

        const broken = new MockLanguageModelV4({
          doGenerate: async () => {
            throw new Error('no route to http://10.0.0.9:11434');
          },
        });
        const failing = await issues.createIssue(
          { teamId: queue!.id, title: 'Suggest, but broken', triage: true },
          ana.me,
        );
        const deps = { model: broken, provider: 'openai-compatible' as const };
        for (const who of [ana, sam]) {
          const got = await getSuggestions(failing.id, who.me, {}, deps);
          assert.ok('error' in got && got.error === 'The model failed');
        }
      });

      await t.test('one app, connected by two people', async () => {
        const redirectUri = 'https://example.com/cb';
        const { client_id: clientId } = await oauth.registerClient({
          client_name: 'Claude',
          redirect_uris: [redirectUri],
        });
        const request = {
          clientId,
          redirectUri,
          // The challenge of the verifier below (RFC 7636, appendix B).
          codeChallenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
          codeChallengeMethod: 'S256',
          responseType: 'code',
        };
        const exchange = (code: string) =>
          oauth.exchangeToken({
            grant_type: 'authorization_code',
            code,
            client_id: clientId,
            redirect_uri: redirectUri,
            code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
          });
        const refresh = (refresh_token: string) =>
          oauth.exchangeToken({ grant_type: 'refresh_token', refresh_token });
        const connect = async (who: Who) =>
          exchange((await outside(who).oauth.approve({ ...request, workspace: ws!.slug })).code);
        // The consent page stands outside any workspace, and neither of them is in the first one, which is
        // what a request that names none means.
        const outside = (who: Who) =>
          appRouter.createCaller({ auth: 'session', account: who.person, person: null });
        const connected = async (who: Who) =>
          (await outside(who).oauth.request(request)).workspaces.find((w) => w.slug === ws!.slug)!
            .connected;
        const call = async (token: string, name: string, args: object = {}) => {
          const res = await mcpRoutes.request('/mcp', {
            method: 'POST',
            headers: {
              authorization: `Bearer ${token}`,
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: { name, arguments: args },
            }),
          });
          return { status: res.status, body: (await res.json()) as any };
        };

        await assert.rejects(outside(sam).oauth.approve(request), /Choose a workspace/);
        const hers = await connect(ana);
        assert.deepEqual([await connected(ana), await connected(sam)], [true, false]);
        assert.deepEqual((await sam.api.oauth.connections()).connections, []);
        let his = await connect(sam);

        // It acts for whoever approved it.
        const made = await call(his.access_token, 'create_issue', {
          title: `Mine ${stamp}`,
          teamKey: 'PER',
          assignee: 'me',
        });
        const issue = JSON.parse(made.body.result.content[0].text) as { id: string };
        const got = await ana.api.issue.get({ ref: issue.id });
        assert.equal(got.assignee?.name, 'Sam');
        const created = got.history.find((h) => h.field === 'created')!;
        assert.deepEqual([created.source, created.by?.name], ['mcp', 'Sam']);

        // While he is deactivated it does nothing, and nothing of it is used up.
        const access = (deactivatedAt: Date | null) =>
          db
            .update(schema.memberships)
            .set({ deactivatedAt })
            .where(
              and(
                eq(schema.memberships.workspaceId, ws!.id),
                eq(schema.memberships.userId, sam.person.id),
              ),
            );
        const { code } = await sam.api.oauth.approve({ ...request, workspace: ws!.slug });
        await access(new Date());
        assert.equal((await call(his.access_token, 'list_teams')).status, 403);
        await assert.rejects(refresh(his.refresh_token), /no longer has access/);
        await assert.rejects(exchange(code), /no longer has access/);
        assert.equal((await call(hers.access_token, 'list_teams')).status, 200);
        await access(null);
        his = await refresh(his.refresh_token);
        assert.equal((await call(his.access_token, 'list_teams')).status, 200);

        await ana.api.oauth.disconnect({ clientId });
        assert.equal((await call(hers.access_token, 'list_teams')).status, 401);
        assert.equal((await call(his.access_token, 'list_teams')).status, 200);
        assert.equal((await sam.api.oauth.connections()).connections.length, 1);
        await sam.api.oauth.disconnect({ clientId });
        assert.equal((await call(his.access_token, 'list_teams')).status, 401);
        const left = await db.$count(
          schema.oauthClients,
          eq(schema.oauthClients.clientId, clientId),
        );
        assert.equal(left, 0, 'the last one takes the registration along');
      });

      await t.test('each has a calendar address, which ends with their access', async () => {
        await make(ana, 'Due', { dueDate: '2027-01-15' });
        const [hers, his] = [
          (await ana.api.calendar.feed()).path,
          (await sam.api.calendar.feed()).path,
        ];
        assert.notEqual(hers, his);
        const get = async (path: string) => {
          const res = await calendarRoutes.request(`https://tasks.example.com${path}`);
          return { status: res.status, text: await res.text() };
        };
        for (const path of [hers, his]) {
          const got = await get(path);
          assert.equal(got.status, 200);
          assert.ok(got.text.includes(`Due ${stamp}`));
        }
        // Her id with his signature, and his address for another workspace.
        const crossed = hers.replace(/\.[\w-]+$/, his.slice(his.lastIndexOf('.')));
        assert.equal((await get(crossed)).status, 404);
        assert.equal((await get(his.replace(ws!.slug, 'main'))).status, 404);
        await ana.api.user.deactivate({ id: sam.person.id });
        assert.equal((await get(his)).status, 404);
        assert.equal((await get(hers)).status, 200);
      });

      await t.test('every issue is followed by somebody', async () => {
        // Everything anyone made is followed by somebody: the inbox of a new issue is never nobody's.
        const rows = await db
          .select({ id: schema.issues.id })
          .from(schema.issues)
          .where(eq(schema.issues.workspaceId, ws!.id));
        const followed = await db
          .selectDistinct({ id: schema.issueSubscriptions.issueId })
          .from(schema.issueSubscriptions)
          .where(
            inArray(
              schema.issueSubscriptions.issueId,
              rows.map((r) => r.id),
            ),
          );
        assert.equal(followed.length, rows.length);
      });
    } finally {
      await pool.end();
    }

    async function assigneeId(who: Who) {
      return (await who.api.assignee.list()).find((a) => a.isMe)?.id;
    }
  },
);
