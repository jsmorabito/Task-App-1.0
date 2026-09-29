import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toggleTaskMarker } from './taskToggle';

describe('toggleTaskMarker', () => {
  it('returns null for a line with no task marker', () => {
    assert.equal(toggleTaskMarker('- just a bullet'), null);
  });

  it('checks an unchecked box', () => {
    assert.equal(toggleTaskMarker('- [ ] buy milk'), '- [x] buy milk');
  });

  it('unchecks a checked box', () => {
    assert.equal(toggleTaskMarker('- [x] buy milk'), '- [ ] buy milk');
  });

  it('unchecks an uppercase-X checked box', () => {
    assert.equal(toggleTaskMarker('- [X] buy milk'), '- [ ] buy milk');
  });

  it('preserves surrounding text', () => {
    assert.equal(toggleTaskMarker('  1. [ ] item'), '  1. [x] item');
  });
});
