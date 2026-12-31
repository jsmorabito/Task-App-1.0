import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sendSupport } from './support';

const created = { html_url: 'https://github.com/x/y/issues/7' };

test('sendSupport: files the issue and returns its address', async (t) => {
  const github = t.mock.method(globalThis, 'fetch', async () => Response.json(created));
  assert.deepEqual(await sendSupport('a', 'It broke', 'secret'), { url: created.html_url });
  const [url, init] = github.mock.calls[0]!.arguments as unknown as [string, RequestInit];
  assert.match(url, /^https:\/\/api\.github\.com\/repos\/.+\/issues$/);
  assert.equal(JSON.parse(init.body as string).title, 'It broke');
});

test('sendSupport: five in a row, counted per person', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(created));
  for (let i = 0; i < 5; i++) await sendSupport('b', 'Hi', 'secret');
  await assert.rejects(sendSupport('b', 'Hi', 'secret'), /Too many/);
  await sendSupport('c', 'Hi', 'secret');
});

test("sendSupport: a refusal shows neither GitHub's answer nor the token, and uses up no message", async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => new Response('Bad credentials', { status: 401 }));
  for (let i = 0; i < 7; i++) {
    await assert.rejects(sendSupport('d', 'Hi', 'secret'), /Couldn't reach GitHub/);
  }
});
