/**
 * What an issue's resource row shows for a URL, read from the page itself like Linear does: its
 * title, its description and its icon. Best effort — a page that is slow, private or not HTML just
 * gets no preview, and the row falls back to the URL. `parsePreview` is pure (tested).
 */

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
  const withScheme = /^([a-z][a-z0-9+.-]*:\/\/|mailto:|obsidian:)/i.test(text)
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
    return url.hostname.includes('.') || url.hostname === 'localhost' ? url.href : null;
  }
  return url.protocol === 'obsidian:' || url.protocol === 'mailto:' ? url.href : null;
}

export async function fetchPreview(url: string): Promise<LinkPreview> {
  if (!/^https?:/.test(url)) return EMPTY;
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': 'TaskApp link preview' },
    });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !res.body || !type.includes('html')) {
      await res.body?.cancel();
      return { ...EMPTY, iconUrl: defaultIcon(res.url || url) };
    }
    return parsePreview(await readHead(res.body), res.url || url);
  } catch {
    return EMPTY;
  }
}

async function readHead(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let html = '';
  let bytes = 0;
  while (bytes < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    html += decoder.decode(value, { stream: true });
    if (/<\/head>|<body[\s>]/i.test(html)) break;
  }
  await reader.cancel().catch(() => {});
  return html;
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
