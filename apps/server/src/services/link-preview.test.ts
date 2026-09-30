import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeUrl, parsePreview } from './link-preview';

describe('normalizeUrl', () => {
  it('adds https to a bare address', () => {
    assert.equal(normalizeUrl(' obsidian.md/community '), 'https://obsidian.md/community');
  });
  it('reads a port as a port, not a scheme', () => {
    assert.equal(normalizeUrl('example.com:8080/x'), 'https://example.com:8080/x');
    assert.equal(normalizeUrl('localhost:3100/issue/TSK-1'), 'http://localhost:3100/issue/TSK-1');
  });
  it('keeps web, Obsidian and mail links', () => {
    assert.equal(normalizeUrl('http://localhost:3100/x'), 'http://localhost:3100/x');
    assert.equal(
      normalizeUrl('obsidian://open?vault=V&file=Note'),
      'obsidian://open?vault=V&file=Note',
    );
    assert.equal(normalizeUrl('mailto:a@b.co'), 'mailto:a@b.co');
  });
  it('refuses anything else', () => {
    assert.equal(normalizeUrl('javascript:alert(1)'), null);
    assert.equal(normalizeUrl('data:text/html,hi'), null);
    assert.equal(normalizeUrl('not a link'), null);
    assert.equal(normalizeUrl('word'), null);
    assert.equal(normalizeUrl(''), null);
  });
});

describe('parsePreview', () => {
  const page = 'https://obsidian.md/community';

  it('reads Open Graph first, then <title> and the meta description', () => {
    const html = `<html><head>
      <title>Fallback</title>
      <meta property="og:title" content="Obsidian Community">
      <meta name="description" content='Discover plugins, themes, and more &amp; more'>
      <link rel="icon" href="/favicon-32.png" sizes="32x32">
      <link rel="shortcut icon" href="/icon.svg" type="image/svg+xml">
    </head>`;
    assert.deepEqual(parsePreview(html, page), {
      title: 'Obsidian Community',
      description: 'Discover plugins, themes, and more & more',
      iconUrl: 'https://obsidian.md/icon.svg',
    });
  });

  it('falls back to the title tag and /favicon.ico', () => {
    const html = '<head><title>\n  A &#8211; page\n</title></head>';
    assert.deepEqual(parsePreview(html, page), {
      title: 'A – page',
      description: null,
      iconUrl: 'https://obsidian.md/favicon.ico',
    });
  });

  it('drops an icon that is not a web or image URL', () => {
    const html = '<link rel="icon" href="javascript:alert(1)">';
    assert.equal(parsePreview(html, page).iconUrl, null);
  });

  it('clips a long description', () => {
    const html = `<meta name="description" content="${'word '.repeat(200)}">`;
    const { description } = parsePreview(html, page);
    assert.ok(description && description.length <= 300 && description.endsWith('…'));
  });
});
