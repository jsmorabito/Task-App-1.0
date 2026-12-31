import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import type { ConnectorContext, ConnectorIssue, IssueChange } from '../../types';
import { createObsidianConnector } from '.';

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

// An editor saves by emptying the file and then writing it, and the sync may read it in between.
it('takes a note that is just being saved for neither an empty nor a new one', async () => {
  const vault = await mkdtemp(join(tmpdir(), 'task-app-mid-write-'));
  await mkdir(join(vault, '.obsidian'));
  let issue: ConnectorIssue = {
    id: 'one',
    identifier: 'TSK-1',
    teamKey: 'TSK',
    title: 'Door',
    description: 'Paint it',
    status: 'Todo',
    statusType: 'unstarted',
    priority: 0,
    dueDate: null,
    targetDate: null,
    labels: [],
    updatedAt: new Date(0),
  };
  const texts: (string | null | undefined)[] = [];
  let changed: (change: IssueChange) => void = () => {};
  const ctx: ConnectorContext = {
    workspace: { id: 'w', isFirst: true },
    env: { OBSIDIAN_VAULT_PATH: vault },
    log: () => {},
    setStatus: () => {},
    upsertIssue: () => assert.fail(),
    getState: async () => ({ config: {}, cursor: null }),
    setState: async () => {},
    images: { read: async () => null, create: async () => null },
    issues: {
      list: async () => [issue],
      get: async () => issue,
      create: () => assert.fail('a second issue'),
      onChange: (listener) => {
        changed = listener;
        return () => {};
      },
      update: async (_ref, patch) => {
        texts.push(patch.description);
        issue = { ...issue, description: patch.description ?? '', updatedAt: new Date() };
        return issue;
      },
    },
  };
  const note = join(vault, 'Tasks', 'TSK-1 Door.md');
  const stop = await createObsidianConnector().start!(ctx);
  try {
    const typed = `${await readFile(note, 'utf8')}Twice\n`;
    await writeFile(note, '');
    changed({ type: 'upsert', id: issue.id });
    await pause(20);
    await writeFile(note, typed);
    for (let i = 0; i < 100 && !issue.description?.includes('Twice'); i++) await pause(25);
    assert.deepEqual(texts, ['Paint it\nTwice']);
    assert.equal(await readFile(note, 'utf8'), typed);
  } finally {
    await (stop as () => Promise<void>)();
    await rm(vault, { recursive: true, force: true });
  }
});
