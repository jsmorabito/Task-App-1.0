import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  findsSetting,
  isSettingsPath,
  OLD_SETTINGS,
  SETTINGS_GROUPS,
  settingsTitle,
} from './settingsPages';

test('Settings and team settings have the settings sidebar, other pages do not', () => {
  for (const path of ['/settings', '/settings/people', '/team/TSK/settings'])
    assert.ok(isSettingsPath(path), path);
  for (const path of ['/', '/settingsx', '/team/TSK', '/team/SETTINGS', '/project/settings'])
    assert.ok(!isSettingsPath(path), path);
});

test('a settings tab is named after its page', () => {
  assert.equal(settingsTitle('/settings/people'), 'Settings › People');
  assert.equal(settingsTitle('/settings'), 'Settings');
  assert.equal(settingsTitle('/settings/nothing'), 'Settings');
  assert.equal(settingsTitle('/inbox'), undefined);
});

test('search matches every word in the name or keywords', () => {
  assert.ok(findsSetting('dark', 'Appearance', 'theme light dark'));
  assert.ok(findsSetting('DARK the', 'Appearance', 'theme light dark'));
  assert.ok(!findsSetting('dark invite', 'Appearance', 'theme light dark'));
  assert.ok(findsSetting('', 'Profile'));
});

test('the old addresses lead to pages that exist', () => {
  const ids = SETTINGS_GROUPS.flatMap((g) => g.pages.map((p) => p.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of Object.values(OLD_SETTINGS)) assert.ok(ids.includes(id!));
});
