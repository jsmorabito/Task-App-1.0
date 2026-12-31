import {
  autocompletion,
  closeCompletion,
  completionStatus,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { Facet, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { MentionKind } from '@task-app/shared/mentions';

/** What the `@` menu offers: a colleague to call in (comments), or an issue, project or initiative. */
export type MentionItem = {
  kind: MentionKind;
  /** The path segment after `/issue/`, `/project/`, … (an identifier or an id; a person's assignee id). */
  ref: string;
  /** What the link reads as: `TSK-12` for an issue, the name otherwise. */
  label: string;
  /** Shown beside the label in the menu (an issue's title). */
  detail?: string;
  /** What the chip's icon is drawn from: an issue's state type, a project's or initiative's status. */
  status?: string;
};

/** Draws a mention's chip into `el` (a React root, in the app); returns how to remove it. */
export type RenderChip = (
  el: HTMLElement,
  kind: MentionItem['kind'],
  ref: string,
  label: string,
) => () => void;

/** How a rendered mention is drawn; set per editor by `mentionExtension`. */
export const mentionChipRenderer = Facet.define<RenderChip, RenderChip | undefined>({
  combine: (v) => v[0],
});

const SECTIONS = [
  { kind: 'person', name: 'People', rank: -1 },
  { kind: 'issue', name: 'Issues', rank: 0 },
  { kind: 'project', name: 'Projects', rank: 1 },
  { kind: 'initiative', name: 'Initiatives', rank: 2 },
] as const;

const PER_SECTION = 5;

export function mentionPath(item: Pick<MentionItem, 'kind' | 'ref'>): string {
  return `/${item.kind}/${encodeURIComponent(item.ref)}`;
}

/** The markdown a mention is stored as; an ordinary link, so it survives in Obsidian too. */
export function mentionMarkdown(item: MentionItem): string {
  const label = item.label.replace(/([[\]\\])/g, '\\$1');
  return `[${item.kind === 'person' ? '@' : ''}${label}](${mentionPath(item)})`;
}

/** A link target this app owns (`/issue/TSK-1`), as opposed to a web address. */
export function isInternalPath(url: string): boolean {
  return /^\/(issue|project|initiative)\/[^\s)]+$/.test(url);
}

/** Any mention: a page of the app, or a person (who has no page). */
export const isMentionPath = (url: string) =>
  isInternalPath(url) || /^\/person\/[^\s)]+$/.test(url);

/** Pure: the items matching `query`, grouped people → issues → projects → initiatives, best first. */
export function matchMentions(items: readonly MentionItem[], query: string): MentionItem[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const score = (item: MentionItem): number => {
    if (!words.length) return 1;
    const label = item.label.toLowerCase();
    const text = `${label} ${item.detail?.toLowerCase() ?? ''}`;
    if (label === q) return 4;
    if (label.startsWith(q)) return 3;
    if (item.detail?.toLowerCase().startsWith(q)) return 2.5;
    return words.every((w) => text.includes(w)) ? 1 : 0;
  };
  const out: MentionItem[] = [];
  for (const { kind } of SECTIONS) {
    out.push(
      ...items
        .filter((i) => i.kind === kind)
        .map((item, index) => ({ item, index, s: score(item) }))
        .filter((m) => m.s > 0)
        .sort((a, b) => b.s - a.s || a.index - b.index)
        .slice(0, PER_SECTION)
        .map((m) => m.item),
    );
  }
  return out;
}

/**
 * The `@` menu, and a click on a rendered mention (`.cm-md-mention`) goes to it — in `mousedown`,
 * since that same press would otherwise move the cursor and turn the chip back into raw markdown.
 * `load` is called when a menu opens and may serve from a cache.
 */
export function mentionExtension(
  load: () => Promise<MentionItem[]>,
  navigate: (path: string) => void,
  openNewTab: (path: string) => void,
  renderChip?: RenderChip,
): Extension {
  async function source(context: CompletionContext): Promise<CompletionResult | null> {
    // An `@` that starts a word (so an email address doesn't open it), then what's typed so far.
    const match = context.matchBefore(/(?<!\S)@[^\n@]{0,60}/);
    if (!match) return null;
    const query = match.text.slice(1);
    // `@ ` is just an at sign, and a trailing double space means the search was abandoned.
    if (/^\s/.test(query) || /\s{2}$/.test(query)) return null;
    const items = await load();
    const matches = matchMentions(items, query);
    if (!matches.length) return null;
    const options: Completion[] = matches.map((item, i) => {
      const section = SECTIONS.find((s) => s.kind === item.kind)!;
      return {
        label: `@${item.label} ${item.detail ?? ''}`.trim(),
        displayLabel: item.label,
        detail: item.detail,
        section: { name: section.name, rank: section.rank },
        // Keeps our own ordering (best first within a section).
        boost: -i,
        apply: (view, _completion, from, to) => {
          const text = mentionMarkdown(item);
          view.dispatch({
            changes: { from, to, insert: `${text} ` },
            selection: { anchor: from + text.length + 1 },
            userEvent: 'input.complete',
          });
        },
      };
    });
    return { from: match.from, options, filter: false };
  }

  return [
    renderChip ? mentionChipRenderer.of(renderChip) : [],
    autocompletion({
      override: [source],
      icons: false,
      defaultKeymap: true,
      closeOnBlur: true,
      // `.cm-mention-menu` is also styled per theme in index.css (Humongous's ink outline). The
      // tooltip is `position: fixed`, so a scrolling dialog or field doesn't clip it.
      tooltipClass: () => 'cm-mention-menu',
    }),
    EditorView.domEventHandlers({
      mousedown: (event) => {
        const chip = (event.target as HTMLElement).closest<HTMLElement>('.cm-md-mention');
        const href = chip?.dataset.href;
        if (!href || event.button !== 0) return false;
        event.preventDefault();
        if (!isInternalPath(href)) return true;
        if (event.metaKey || event.ctrlKey) openNewTab(href);
        else navigate(href);
        return true;
      },
    }),
    closeMenuOnEscape,
    mentionTheme,
  ];
}

/**
 * Esc closes the open `@` menu and nothing else. Radix dismisses a dialog or popover from a
 * capture-phase `keydown` on the document, ahead of CodeMirror's keymap, so this listens on the
 * window (earlier still) and stops that Esc there.
 */
const closeMenuOnEscape = ViewPlugin.define((view) => {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !view.dom.contains(e.target as Node)) return;
    if (completionStatus(view.state) === null) return;
    e.stopPropagation();
    closeCompletion(view);
  };
  window.addEventListener('keydown', onKeyDown, true);
  return { destroy: () => window.removeEventListener('keydown', onKeyDown, true) };
});

const mentionTheme = EditorView.theme({
  '.cm-md-mention': {
    cursor: 'pointer',
    backgroundColor: 'var(--muted)',
    border: '1px solid var(--border)',
    borderRadius: '0.4em',
    padding: '0 0.4em',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35em',
    verticalAlign: 'bottom',
    maxWidth: '100%',
  },
  '.cm-md-mention > *': { minWidth: '0' },
  '.cm-md-mention:hover': { backgroundColor: 'var(--accent)' },
  '.cm-tooltip.cm-tooltip-autocomplete': {
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg, 0.5rem)',
    backgroundColor: 'var(--popover)',
    color: 'var(--popover-foreground)',
    boxShadow: '0 8px 24px color-mix(in srgb, var(--foreground) 16%, transparent)',
    padding: '4px',
    overflow: 'hidden',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    fontFamily: 'inherit',
    fontSize: '13px',
    maxHeight: '320px',
    minWidth: '280px',
    maxWidth: '420px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > completion-section': {
    display: 'block',
    padding: '6px 8px 2px',
    fontSize: '12px',
    color: 'var(--muted-foreground)',
    borderBottom: 'none',
    opacity: '1',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    display: 'flex',
    alignItems: 'baseline',
    gap: '8px',
    padding: '0 8px',
    height: '28px',
    lineHeight: '28px',
    borderRadius: 'calc(var(--radius-lg, 0.5rem) - 2px)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--accent)',
    color: 'var(--accent-foreground)',
  },
  '.cm-completionLabel': { flexShrink: '0', fontWeight: '500' },
  '.cm-completionDetail': {
    marginLeft: '0',
    fontStyle: 'normal',
    color: 'var(--muted-foreground)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    minWidth: '0',
  },
});
