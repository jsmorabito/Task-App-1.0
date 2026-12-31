import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { embeddedFiles, referencedImages, toIssueImages, toNoteImages } from './images';
import { noteFields, parseNote, renderNote, type ImageFiles, type Snapshot } from './note';

const ID = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-2222-3333-4444-555555555555';
const images: ImageFiles = {
  idOf: (file) => (file === 'shot.png' || file === 'Pics/shot.png' ? ID : undefined),
  fileOf: (id) => (id === ID ? 'shot.png' : undefined),
};
const toNote = (text: string) => toNoteImages(text, images.fileOf);
const toIssue = (text: string) => toIssueImages(text, images.idOf);

describe('images between an issue and its note', () => {
  it('goes there and back unchanged', () => {
    for (const [issue, note] of [
      [`![](/files/${ID})`, '![[shot.png]]'],
      [`a ![The door](/files/${ID}) b`, 'a ![[shot.png|The door]] b'],
      [`![a|b](/files/${ID})`, '![[shot.png|a|b]]'],
      [`- x\n  ![300](/files/${ID})`, '- x\n  ![[shot.png|300]]'],
      [`| a | ![](/files/${ID}) |`, '| a | ![[shot.png]] |'],
    ] as const) {
      assert.equal(toNote(issue), note);
      assert.equal(toIssue(note), issue);
    }
  });

  it('leaves what it cannot bring back', () => {
    const inTable = `| a | ![The door](/files/${ID}) |`;
    for (const text of [
      inTable,
      `![x](/files/${OTHER})`,
      '![x](https://example.com/a.png)',
      `[x](/files/${ID})`,
    ]) {
      assert.equal(toNote(text), text);
    }
    for (const text of ['![[gone.png]]', '![[Some note]]', '[[shot.png]]', '![[paper.pdf]]']) {
      assert.equal(toIssue(text), text);
    }
  });

  it('leaves code alone', () => {
    for (const wrap of [
      (x: string) => `\`${x}\``,
      (x: string) => `\`\`a \` ${x}\`\``,
      (x: string) => `\`\`\`md\n${x}\n\`\`\``,
      (x: string) => `~~~~\n~~~\n${x}\n~~~~`,
      (x: string) => `- \`\`\`\n  ${x}\n  \`\`\``,
      (x: string) => `> 1. \`\`\`js\n> ${x}\n> \`\`\``,
    ]) {
      const issue = wrap(`![](/files/${ID})`);
      assert.equal(toNote(issue), issue);
      assert.deepEqual(referencedImages(issue), []);
      const note = wrap('![[shot.png]]');
      assert.equal(toIssue(note), note);
      assert.deepEqual(embeddedFiles(note), []);
    }
    assert.equal(toIssue('```\nx\n```\n![[shot.png]]'), `\`\`\`\nx\n\`\`\`\n![](/files/${ID})`);
  });

  it('finds images after code', () => {
    for (const before of [
      '- ```\n  x\n  ```',
      '```x``` y',
      '```\nx\n```',
      '- `a`\n1. ~~~\n   ~~~',
    ]) {
      assert.equal(toIssue(`${before}\n![[shot.png]]`), `${before}\n![](/files/${ID})`);
    }
  });

  it('lists each image once', () => {
    assert.deepEqual(referencedImages(`![](/files/${ID}) ![b](/files/${ID})`), [ID]);
    assert.deepEqual(embeddedFiles('![[a.PNG]] ![[a.PNG|x]] ![[b c.jpeg]]'), ['a.PNG', 'b c.jpeg']);
  });
});

describe('a note with images', () => {
  const snapshot: Snapshot = {
    title: 'Door',
    description: `Look:\n\n![](/files/${ID})`,
    status: 'Todo',
    priority: 0,
    dueDate: '',
    targetDate: '',
    labels: [],
  };
  const parse = (raw: string) => {
    const parsed = parseNote(raw);
    assert.ok(parsed.ok);
    return parsed;
  };

  it('is written once', () => {
    const raw = renderNote('', parse(''), 'TSK-1', snapshot, images);
    assert.match(raw, /!\[\[shot\.png\]\]/);
    assert.equal(renderNote(raw, parse(raw), 'TSK-1', snapshot, images), raw);
    const { description } = noteFields(parse(raw), 'TSK-1 Door', 'TSK-1', 'Door', images);
    assert.equal(description, snapshot.description);
  });

  it('keeps the way the user embedded the image', () => {
    const raw = renderNote('', parse(''), 'TSK-1', snapshot, images);
    const own = raw.replace('[[shot.png]]', '[[Pics/shot.png]]');
    assert.equal(renderNote(own, parse(own), 'TSK-1', snapshot, images), own);
  });

  it('turns a reference from before into an embed, and touches nothing else', () => {
    const raw = renderNote('', parse(''), 'TSK-1', snapshot);
    assert.match(raw, /\/files\//);
    const next = renderNote(raw, parse(raw), 'TSK-1', snapshot, images);
    assert.equal(next, raw.replace(`![](/files/${ID})`, '![[shot.png]]'));
  });
});
