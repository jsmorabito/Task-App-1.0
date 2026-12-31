import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import type { ConnectorContext, ConnectorIssue } from '../../types';
import { createObsidianConnector } from '.';

const ID = '11111111-2222-3333-4444-555555555555';

it('still uploads an image that arrives after a sync was interrupted', async () => {
  const vault = await mkdtemp(join(tmpdir(), 'task-app-interrupted-'));
  await mkdir(join(vault, '.obsidian'));
  await mkdir(join(vault, 'Tasks'));
  const note = join(vault, 'Tasks', 'TSK-1 Door.md');
  // Without `aliases`, so that the sync has something to write to the note.
  await writeFile(note, '---\nid: TSK-1\nstatus: Todo\npriority: none\n---\n![[late.png]]\n');

  let issue: ConnectorIssue = {
    id: 'one',
    identifier: 'TSK-1',
    teamKey: 'TSK',
    title: 'Door',
    description: '',
    status: 'Todo',
    statusType: 'unstarted',
    priority: 0,
    dueDate: null,
    targetDate: null,
    labels: [],
    updatedAt: new Date(0),
  };
  let config: Record<string, unknown> = {};
  let interrupted = 0;
  const ctx: ConnectorContext = {
    workspace: { id: 'w', isFirst: true },
    env: { OBSIDIAN_VAULT_PATH: vault },
    log: () => {},
    setStatus: () => {},
    upsertIssue: () => assert.fail(),
    getState: async () => ({ config, cursor: null }),
    setState: async (patch) => {
      config = structuredClone(patch.config ?? config);
    },
    images: {
      read: async () => null,
      create: async () => ID,
    },
    issues: {
      list: async () => [issue],
      get: async () => issue,
      create: () => assert.fail(),
      onChange: () => () => {},
      update: async (_ref, patch) => {
        // A moment before the edit below: Linux's file times lag by a few milliseconds, and the later side wins.
        const updatedAt = new Date(Date.now() - 1000);
        issue = { ...issue, description: patch.description ?? '', updatedAt };
        if (interrupted++ === 0) {
          // The user goes on typing just then, and the server stops before it can sync again.
          await writeFile(note, `${await readFile(note, 'utf8')}more\n`);
          kept = structuredClone(config);
        }
        return issue;
      },
    },
  };
  let kept: Record<string, unknown> = {};
  // As left by an earlier run: the folder is this workspace's.
  await writeFile(join(vault, 'Tasks', '.task-app-workspace'), 'w\n');

  try {
    const first = createObsidianConnector();
    const stop = await first.start!(ctx);
    await (stop as () => Promise<void>)();
    assert.ok(issue.description.includes('![[late.png]]'));

    config = kept;
    await writeFile(join(vault, 'late.png'), 'the picture');
    const stopAgain = await createObsidianConnector().start!(ctx);
    await (stopAgain as () => Promise<void>)();
    assert.ok(issue.description.startsWith(`![](/files/${ID})`), issue.description);
    assert.ok((await readdir(join(vault, 'Tasks'))).includes('TSK-1 Door.md'));
  } finally {
    await rm(vault, { recursive: true, force: true });
  }
});
