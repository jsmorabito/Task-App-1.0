/**
 * What an issue's resource row shows for a URL, read from the page itself like Linear does: its
 * title, its description and its icon. Best effort — a page that is slow, private or not HTML just
 * gets no preview, and the row falls back to the URL. `parsePreview` is pure (tested).
 */

import dns, { type LookupAddress } from 'node:dns';
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { BadRequestError } from './errors';

export type LinkPreview = {
  title: string | null;
  description: string | null;
  iconUrl: string | null;
};

const EMPTY: LinkPreview = { title: null, description: null, iconUrl: null };
const TIMEOUT_MS = 4000;
// The <head> is all we read; stop there rather than downloading a whole page.
const MAX_BYTES = 512 * 1024;

/**
 * An address as typed, made absolute: "example.com/x" gets https://. Only web, Obsidian and mail
 * links are accepted, so a stored link can never be a `javascript:` URL. Returns null otherwise.
 */
export function normalizeUrl(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  // "host:8080/x" is not a scheme; only "scheme://…" and the schemes we take without slashes are.
  const typedScheme = /^([a-z][a-z0-9+.-]*:\/\/|mailto:|obsidian:)/i.test(text);
  const withScheme = typedScheme
    ? text
    : /^(localhost|127\.0\.0\.1)([:/]|$)/i.test(text)
      ? `http://${text}`
      : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    // A bare word ("word") isn't an address; one with a typed scheme may be a dotless host
    // (`http://macbook:4100`, a Tailscale name).
    if (typedScheme) return url.hostname ? url.href : null;
    return url.hostname.includes('.') || url.hostname === 'localhost' ? url.href : null;
  }
  return url.protocol === 'obsidian:' || url.protocol === 'mailto:' ? url.href : null;
}

/**
 * The preview is fetched by the server, and a link can come from Claude (whose input may be an
 * email or a webhook), so it must not become a way to read internal pages (SSRF): loopback,
 * private, link-local, CGNAT (Tailscale) and other non-public addresses are refused — checked on
 * the address actually connected to (so DNS rebinding can't slip past) and again on every
 * redirect. `LINK_PREVIEW_ALLOW_PRIVATE=1` lifts this, for a local server that should preview
 * pages on its own network. The link is saved either way; it just gets no preview.
 */
const BLOCKED = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  BLOCKED.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96], // NAT64
  ['100::', 64],
  ['2001:db8::', 32],
  ['2002::', 16], // 6to4
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  BLOCKED.addSubnet(net, prefix, 'ipv6');
}

/** Whether an IP address is on the public internet (not loopback, private, link-local, …). */
export function isPublicAddress(ip: string): boolean {
  const address = ip.replace(/^\[|\]$/g, '');
  const version = isIP(address);
  if (version === 4) return !BLOCKED.check(address, 'ipv4');
  if (version === 6) {
    // IPv4-mapped (`::ffff:127.0.0.1` or `::ffff:7f00:1`): judged as the IPv4 address. (Not a
    // `::ffff:0:0/96` subnet: BlockList matches every IPv4 address against that.)
    const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (dotted) return isPublicAddress(dotted[1]!);
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
    if (hex) {
      const [hi, lo] = [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16)];
      return isPublicAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return !BLOCKED.check(address, 'ipv6');
  }
  return false;
}

const allowPrivate = () => process.env.LINK_PREVIEW_ALLOW_PRIVATE === '1';

/** `dns.lookup` that fails for a non-public address, used as the socket's resolver. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
      return callback(new Error(`${hostname} is not a public address`), '', 0);
    }
    if (options.all) return (callback as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

const MAX_REDIRECTS = 5;

/** The answer at `url` after its redirects, every hop through the same guard. Throws if there is none. */
async function follow(url: string, signal: AbortSignal, accept?: string) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!/^https?:/.test(current)) throw new Error('Not a web address');
    const res = await get(new URL(current), signal, accept);
    const status = res.statusCode ?? 0;
    const location = res.headers.location;
    if (status >= 300 && status < 400 && location) {
      res.resume();
      current = new URL(location, current).href;
      continue;
    }
    return { res, url: current, ok: status >= 200 && status < 300 };
  }
  throw new Error('Too many redirects');
}

/** A whole body, or null (and no more reading) once it is over `max` bytes. */
async function readUpTo(res: IncomingMessage, max: number) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of res as AsyncIterable<Buffer>) {
    bytes += chunk.byteLength;
    if (bytes > max) {
      res.destroy();
      return null;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function fetchPreview(url: string): Promise<LinkPreview> {
  if (!/^https?:/.test(url)) return EMPTY;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const page = await follow(url, signal);
    if (!page.ok || !(page.res.headers['content-type'] ?? '').includes('html')) {
      page.res.destroy();
      return { ...EMPTY, iconUrl: defaultIcon(page.url) };
    }
    const preview = parsePreview(await readHead(page.res), page.url);
    return { ...preview, iconUrl: await inlineIcon(preview.iconUrl, signal) };
  } catch {
    return EMPTY;
  }
}

const FILE_TIMEOUT_MS = 15_000;

/**
 * A file from the public internet, through the same guard as a preview. The address can come from
 * text Claude read, so what is fetched must be checked before it is kept (`createImage` does), and
 * the error says no more than that it failed: not what answered at an address.
 */
export async function fetchPublicFile(url: string, max: number, accept: string): Promise<Buffer> {
  let file: Buffer | null;
  try {
    const { res, ok } = await follow(url, AbortSignal.timeout(FILE_TIMEOUT_MS), accept);
    if (!ok) {
      res.destroy();
      throw new Error('Not found');
    }
    file = await readUpTo(res, max);
  } catch {
    throw new BadRequestError(
      "Couldn't read that address. It must be public and open without signing in.",
    );
  }
  if (!file) throw new BadRequestError(`That file is over ${Math.floor(max / 1024 / 1024)} MB`);
  return file;
}

/** One GET, no redirects followed, only to a public address (unless allowed otherwise). */
function get(url: URL, signal: AbortSignal, accept = 'text/html,application/xhtml+xml') {
  const open = !allowPrivate();
  // Node doesn't resolve an IP literal, so the lookup below would never see it.
  if (open && isIP(url.hostname.replace(/^\[|\]$/g, '')) && !isPublicAddress(url.hostname)) {
    return Promise.reject(new Error(`${url.hostname} is not a public address`));
  }
  return new Promise<IncomingMessage>((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).get(
      url,
      {
        signal,
        lookup: open ? publicLookup : undefined,
        headers: {
          accept,
          'user-agent': 'TaskApp link preview',
        },
      },
      resolve,
    );
    req.on('error', reject);
  });
}

async function readHead(body: AsyncIterable<Buffer>) {
  const decoder = new TextDecoder();
  let html = '';
  let bytes = 0;
  for await (const chunk of body) {
    bytes += chunk.byteLength;
    html += decoder.decode(chunk, { stream: true });
    if (bytes >= MAX_BYTES || /<\/head>|<body[\s>]/i.test(html)) break;
  }
  return html;
}

const MAX_ICON_BYTES = 64 * 1024;

/**
 * The icon's bytes as a `data:` URI, read here through the same public-address guard. Hotlinking it
 * from the browser fails for sites that block foreign referrers or serve `.ico` oddly; a stored
 * copy always renders. Falls back to the plain URL when it can't be read.
 */
async function inlineIcon(iconUrl: string | null, signal: AbortSignal): Promise<string | null> {
  if (!iconUrl || !/^https?:/.test(iconUrl)) return iconUrl;
  try {
    const { res, url, ok } = await follow(iconUrl, signal, 'image/*');
    const type = (res.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    const guessed = type.startsWith('image/')
      ? type
      : !type && /\.ico(\?|$)/i.test(url)
        ? 'image/x-icon'
        : '';
    if (!ok || !guessed) {
      res.destroy();
      return iconUrl;
    }
    const icon = await readUpTo(res, MAX_ICON_BYTES);
    return icon ? `data:${guessed};base64,${icon.toString('base64')}` : iconUrl;
  } catch {
    return iconUrl; // keep the URL
  }
}

const defaultIcon = (pageUrl: string) => {
  try {
    return new URL('/favicon.ico', pageUrl).href;
  } catch {
    return null;
  }
};

/** The attributes of each `<tag …>` in `html`, lower-cased names. */
function tags(html: string, tag: string) {
  const out: Record<string, string>[] = [];
  for (const [, attrs] of html.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'gi'))) {
    const map: Record<string, string> = {};
    for (const m of attrs!.matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      map[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
    }
    out.push(map);
  }
  return out;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decode(text: string) {
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      return ENTITIES[e.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

const clip = (text: string | undefined, max: number) => {
  const t = text ? decode(text) : '';
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

export function parsePreview(html: string, pageUrl: string): LinkPreview {
  const metas = tags(html, 'meta');
  const meta = (...names: string[]) =>
    metas.find((m) => names.includes((m.property ?? m.name ?? '').toLowerCase()))?.content;
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];

  const icons = tags(html, 'link').filter((l) =>
    (l.rel ?? '').toLowerCase().split(/\s+/).includes('icon'),
  );
  // Prefer a vector or the largest listed size; most sites list one.
  const size = (l: Record<string, string>) =>
    /svg/.test(l.type ?? '') || /any/i.test(l.sizes ?? '') ? 1e6 : parseInt(l.sizes ?? '0') || 0;
  const icon = icons.filter((l) => l.href).toSorted((a, b) => size(b) - size(a))[0]?.href;
  let iconUrl: string | null;
  try {
    iconUrl = icon ? new URL(decode(icon), pageUrl).href : defaultIcon(pageUrl);
  } catch {
    iconUrl = defaultIcon(pageUrl);
  }
  if (iconUrl && !/^(https?:|data:image\/)/.test(iconUrl)) iconUrl = null;

  return {
    title: clip(meta('og:title', 'twitter:title') ?? titleTag, 200),
    description: clip(meta('og:description', 'description', 'twitter:description'), 300),
    iconUrl,
  };
}
