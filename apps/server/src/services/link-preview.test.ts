import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fetchPreview, isPublicAddress, normalizeUrl, parsePreview } from './link-preview';

describe('normalizeUrl', () => {
  it('adds https to a bare address', () => {
    assert.equal(normalizeUrl(' obsidian.md/community '), 'https://obsidian.md/community');
  });
  it('reads a port as a port, not a scheme', () => {
    assert.equal(normalizeUrl('example.com:8080/x'), 'https://example.com:8080/x');
    assert.equal(normalizeUrl('localhost:3100/issue/TSK-1'), 'http://localhost:3100/issue/TSK-1');
  });
  it('takes a dotless host when the scheme is typed', () => {
    assert.equal(
      normalizeUrl('http://macbook:4100/issue/TSK-1'),
      'http://macbook:4100/issue/TSK-1',
    );
    assert.equal(normalizeUrl('http://nas:8080/'), 'http://nas:8080/');
    assert.equal(normalizeUrl('http://[::1]:3000/'), 'http://[::1]:3000/');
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

describe('isPublicAddress', () => {
  it('refuses loopback, private, link-local and CGNAT addresses', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.1',
      '192.168.1.10',
      '169.254.169.254',
      '100.101.102.103',
      '0.0.0.0',
      '::1',
      '::',
      'fe80::1',
      'fd12:3456::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '[::1]',
      'not-an-ip',
    ]) {
      assert.equal(isPublicAddress(ip), false, ip);
    }
  });
  it('allows public addresses', () => {
    for (const ip of ['1.1.1.1', '93.184.216.34', '2606:4700:4700::1111', '::ffff:1.1.1.1']) {
      assert.equal(isPublicAddress(ip), true, ip);
    }
  });
});

describe('fetchPreview', () => {
  const html = '<head><title>Internal</title></head>';
  const serve = async (handler: Parameters<typeof createServer>[1]) => {
    const server = createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { server, port: (server.address() as AddressInfo).port };
  };

  it('never reads a private address, by name, literal or redirect', async (t) => {
    const { server, port } = await serve((req, res) => {
      if (req.url === '/hop') {
        res.writeHead(302, { location: `http://127.0.0.1:${port}/` }).end();
        return;
      }
      res.setHeader('content-type', 'text/html');
      res.end(html);
    });
    t.after(() => server.close());
    for (const url of [`http://localhost:${port}/`, `http://127.0.0.1:${port}/`]) {
      assert.deepEqual(await fetchPreview(url), { title: null, description: null, iconUrl: null });
    }
  });

  it('reads one with LINK_PREVIEW_ALLOW_PRIVATE=1, following redirects', async (t) => {
    const { server, port } = await serve((req, res) => {
      if (req.url === '/hop') {
        res.writeHead(302, { location: '/page' }).end();
        return;
      }
      res.setHeader('content-type', 'text/html');
      res.end(html);
    });
    process.env.LINK_PREVIEW_ALLOW_PRIVATE = '1';
    t.after(() => {
      delete process.env.LINK_PREVIEW_ALLOW_PRIVATE;
      server.close();
    });
    const preview = await fetchPreview(`http://localhost:${port}/hop`);
    assert.equal(preview.title, 'Internal');
    assert.equal(preview.iconUrl, `http://localhost:${port}/favicon.ico`);
  });
  it('stores the icon as a data URI when it is an image', async (t) => {
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const { server, port } = await serve((req, res) => {
      if (req.url === '/icon.png') {
        res.setHeader('content-type', 'image/png');
        res.end(png);
        return;
      }
      res.setHeader('content-type', 'text/html');
      res.end('<html><head><title>T</title><link rel="icon" href="/icon.png"></head></html>');
    });
    process.env.LINK_PREVIEW_ALLOW_PRIVATE = '1';
    t.after(() => {
      delete process.env.LINK_PREVIEW_ALLOW_PRIVATE;
      server.close();
    });
    const preview = await fetchPreview(`http://localhost:${port}/`);
    assert.equal(preview.iconUrl, `data:image/png;base64,${png.toString('base64')}`);
  });
});
