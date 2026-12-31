import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  baseOf,
  oldLinkTarget,
  slugIn,
  suggestSlug,
  validSlug,
  withoutBase,
} from './workspacePath';

test('the workspace is read from the address', () => {
  assert.equal(slugIn('/w/acme'), 'acme');
  assert.equal(slugIn('/w/acme/'), 'acme');
  assert.equal(slugIn('/w/acme/issue/TSK-12'), 'acme');
  for (const path of ['/', '/w', '/w/', '/week', '/issue/w/acme']) assert.equal(slugIn(path), null);
});

test('a path loses its workspace, and only its own', () => {
  const base = baseOf('acme');
  assert.equal(withoutBase('/w/acme', base), '/');
  assert.equal(withoutBase('/w/acme/', base), '/');
  assert.equal(withoutBase('/w/acme/week', base), '/week');
  assert.equal(withoutBase('/w/acme-2/week', base), null);
  assert.equal(withoutBase('/issue/TSK-12', base), null);
  assert.equal(withoutBase('/join', baseOf(null)), '/join');
});

test('a link without a workspace opens the first one', () => {
  assert.equal(oldLinkTarget('/issue/TSK-12'), '/w/main/issue/TSK-12');
  assert.equal(oldLinkTarget('/week'), '/w/main/week');
  for (const path of ['/', '/join', '/connect', '/new-workspace', '/w', '/w/', '/w/acme/week']) {
    assert.equal(oldLinkTarget(path), null, path);
  }
});

test('an address is suggested from the name', () => {
  assert.equal(suggestSlug('Café & Co.'), 'cafe-co');
  assert.equal(suggestSlug('  Acme  '), 'acme');
  assert.equal(suggestSlug('日本'), '');
  assert.ok(validSlug(suggestSlug(`${'x'.repeat(39)} yz`)));
  assert.equal(validSlug('a'), false);
  assert.equal(validSlug('a--b'), false);
});
