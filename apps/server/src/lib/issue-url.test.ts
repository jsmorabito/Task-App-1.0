import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { issueUrl, withIssueUrls } from './issue-url';

const BASE = 'https://tasks.example.com';

describe('issueUrl', () => {
  it('builds an absolute link with the identifier in the path', () => {
    assert.equal(issueUrl(BASE, 'TAS-4'), 'https://tasks.example.com/issue/TAS-4');
  });
  it('tolerates a trailing slash and keeps a path prefix', () => {
    assert.equal(issueUrl(`${BASE}/`, 'TAS-4'), 'https://tasks.example.com/issue/TAS-4');
    assert.equal(issueUrl(`${BASE}/app/`, 'TAS-4'), 'https://tasks.example.com/app/issue/TAS-4');
  });
  it('is undefined without a usable base URL', () => {
    assert.equal(issueUrl(undefined, 'TAS-4'), undefined);
    assert.equal(issueUrl('', 'TAS-4'), undefined);
    assert.equal(issueUrl('not a url', 'TAS-4'), undefined);
    assert.equal(issueUrl('javascript:alert(1)', 'TAS-4'), undefined);
  });
});

describe('withIssueUrls', () => {
  const issue = {
    identifier: 'TAS-4',
    title: 'Renamed title',
    children: [{ identifier: 'TAS-5', title: 'Child' }],
    parent: { identifier: 'TAS-1', title: 'Parent' },
    relations: { blockedBy: [{ identifier: 'TAS-2', title: 'Blocker' }] },
    dueDate: '2026-12-02',
    createdAt: new Date(0),
  };

  it('adds url to issues, including nested ones, and changes nothing else', () => {
    type Out = {
      url?: string;
      children: { url?: string }[];
      parent: { url?: string };
      relations: { blockedBy: { url?: string }[] };
      createdAt: unknown;
    };
    const out = withIssueUrls(issue, BASE) as unknown as Out;
    assert.equal(out.url, `${BASE}/issue/TAS-4`);
    assert.equal(out.children[0]?.url, `${BASE}/issue/TAS-5`);
    assert.equal(out.parent.url, `${BASE}/issue/TAS-1`);
    assert.equal(out.relations.blockedBy[0]?.url, `${BASE}/issue/TAS-2`);
    assert.ok(out.createdAt instanceof Date);
    // Stripping every url gives back the input: no other field was touched.
    const strip = (v: unknown): unknown =>
      JSON.parse(JSON.stringify(v), (k, x) => (k === 'url' ? undefined : x));
    assert.deepEqual(strip(out), JSON.parse(JSON.stringify(issue)));
  });

  it('handles list results and leaves non-issues alone', () => {
    const out = withIssueUrls(
      [
        { identifier: 'TAS-9', title: 'x' },
        { key: 'TAS', name: 'Tasks' },
      ],
      BASE,
    );
    assert.equal((out[0] as { url?: string }).url, `${BASE}/issue/TAS-9`);
    assert.ok(!('url' in (out[1] as object)));
  });

  it('omits url, returning the input untouched, when no base URL is set', () => {
    assert.equal(withIssueUrls(issue, undefined), issue);
    assert.ok(!('url' in (withIssueUrls(issue, '') as object)));
  });
});
