import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SharedText, smallestChange } from './sharedText';

function field(base: string, fail?: () => boolean) {
  const saves: [string, string][] = [];
  const errors: string[] = [];
  const late: string[] = [];
  const text = new SharedText(
    base,
    async (value, from) => {
      if (fail?.()) throw new Error('refused');
      saves.push([value, from]);
    },
    (_error, value) => errors.push(value),
    (saved) => late.push(saved),
  );
  return { text, saves, errors, late };
}

describe('SharedText', () => {
  it('never saves a field nobody edited, also after somebody else changed the text', async () => {
    const { text, saves } = field('old');
    await text.commit('old');
    assert.equal(text.incoming('theirs', 'old'), 'theirs');
    await text.commit('theirs');
    assert.deepEqual(saves, []);
  });

  it('keeps an edit in progress and says what it started from', async () => {
    const { text, saves } = field('old');
    assert.equal(text.incoming('theirs', 'old, edited'), null);
    await text.commit('old, edited');
    assert.deepEqual(saves, [['old, edited', 'old']]);
  });

  it('starts the next save from the last one, not from what the page still shows', async () => {
    const { text, saves } = field('a');
    void text.commit('ab');
    void text.commit('ab');
    await text.commit('abc');
    assert.deepEqual(saves, [
      ['ab', 'a'],
      ['abc', 'ab'],
    ]);
  });

  it('tries a failed save again', async () => {
    let down = true;
    const { text, saves, errors } = field('a', () => down);
    await text.commit('ab');
    down = false;
    await text.commit('ab');
    assert.deepEqual(errors, ['ab']);
    assert.deepEqual(saves, [['ab', 'a']]);
  });

  it('ignores how the saved text ends its lines, and keeps it for the server', async () => {
    const { text, saves } = field('a\r\nb');
    await text.commit('a\nb');
    assert.deepEqual(saves, []);
    assert.equal(text.incoming('a\r\nc', 'a\nb'), 'a\nc');
    await text.commit('a\nc!');
    assert.deepEqual(saves, [['a\nc!', 'a\r\nc']]);
  });

  it('keeps an edit undone while it was being saved', async () => {
    const { text, saves, late } = field('old');
    const saving = text.commit('new');
    // The page hears of the save before it is over here, and the field is back at "old".
    assert.equal(text.incoming('new', 'old'), null);
    await saving;
    assert.deepEqual(late, []);
    await text.commit('old');
    assert.deepEqual(saves, [
      ['new', 'old'],
      ['old', 'new'],
    ]);
  });

  it("asks again about somebody else's text that came during a save", async () => {
    const { text, late } = field('old');
    const saving = text.commit('mine');
    assert.equal(text.incoming('theirs', 'mine'), null);
    await saving;
    assert.deepEqual(late, ['theirs']);
    assert.equal(text.incoming('theirs', 'mine'), 'theirs');
  });
});

describe('smallestChange', () => {
  it('replaces only what differs', () => {
    for (const [from, to] of [
      ['one two three', 'one 2 three'],
      ['aa', 'aaa'],
      ['aaa', 'aa'],
      ['', 'new'],
      ['gone', ''],
      ['same', 'same'],
    ] as const) {
      const c = smallestChange(from, to);
      assert.equal(from.slice(0, c.from) + c.insert + from.slice(c.to), to);
    }
    assert.deepEqual(smallestChange('one two three', 'one 2 three'), {
      from: 4,
      to: 7,
      insert: '2',
    });
  });
});
