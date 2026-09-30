import { ensureSyntaxTree } from '@codemirror/language';
import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type Line,
  type TransactionSpec,
} from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/**
 * The formatting commands behind the toolbar (`components/MarkdownToolbar.tsx`) and the editor's
 * keyboard shortcuts. Each is `(state) => TransactionSpec | null`, so they're testable against a
 * bare `EditorState` (see `formatting.test.ts`); `run()` applies one to a view. They only ever
 * insert or remove markdown characters — the document stays the plain string Obsidian syncs.
 */

export type InlineFormat = 'bold' | 'italic' | 'strike' | 'code';
export type BlockFormat = 'heading' | 'bullet' | 'ordered' | 'task' | 'quote';
export type Format = InlineFormat | BlockFormat;

const INLINE: Record<InlineFormat, { mark: string; node: string }> = {
  bold: { mark: '**', node: 'StrongEmphasis' },
  // `_`, not `*`: a lone `*` next to a `**` pair is ambiguous to read back.
  italic: { mark: '_', node: 'Emphasis' },
  strike: { mark: '~~', node: 'Strikethrough' },
  code: { mark: '`', node: 'InlineCode' },
};

const MARK_NODES = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark']);

function tree(state: EditorState) {
  return ensureSyntaxTree(state, state.doc.length, 200);
}

/** The innermost `name` node that contains `from`..`to`, if any. */
function enclosing(state: EditorState, name: string, from: number, to: number) {
  const t = tree(state);
  if (!t) return null;
  // Look on both sides of a cursor: `**bold**|` should still count as inside the bold run.
  for (const side of [-1, 1] as const) {
    for (let n = t.resolveInner(from, side) as typeof t.topNode | null; n; n = n.parent) {
      if (n.name === name && n.from <= from && n.to >= to) return n;
    }
  }
  return null;
}

/** Wraps the selection in the format's markers, or unwraps it if it's already inside them. */
export function toggleInline(state: EditorState, format: InlineFormat): TransactionSpec {
  const { mark, node: nodeName } = INLINE[format];
  return state.changeByRange((range) => {
    const node = enclosing(state, nodeName, range.from, range.to);
    if (node) {
      const open = node.firstChild;
      const close = node.lastChild;
      if (open && close && open !== close && MARK_NODES.has(open.name)) {
        const changes = [
          { from: open.from, to: open.to },
          { from: close.from, to: close.to },
        ];
        const cs = state.changes(changes);
        return {
          changes,
          range: EditorSelection.range(cs.mapPos(range.anchor, 1), cs.mapPos(range.head, -1)),
        };
      }
    }

    // An empty pair from a previous tap (`**|**`): take it back out.
    const before = state.sliceDoc(range.from - mark.length, range.from);
    const after = state.sliceDoc(range.to, range.to + mark.length);
    if (range.empty && before === mark && after === mark) {
      return {
        changes: { from: range.from - mark.length, to: range.to + mark.length },
        range: EditorSelection.cursor(range.from - mark.length),
      };
    }

    // `**word **` doesn't parse, and a double-tap on a phone often grabs the trailing space.
    const text = state.sliceDoc(range.from, range.to);
    let from = range.from + (text.length - text.trimStart().length);
    // Nor does wrapping a list marker or heading `#`s: start after them (a whole selected line).
    const p = parse(state.doc.lineAt(from));
    const contentStart = p.markerFrom + p.marker.length;
    if (from < contentStart && range.to > contentStart) from = contentStart;
    const to = Math.max(from, range.to - (text.length - text.trimEnd().length));
    return {
      changes: [
        { from, insert: mark },
        { from: to, insert: mark },
      ],
      range: EditorSelection.range(from + mark.length, to + mark.length),
    };
  });
}

// indent, optional `> `, then an optional block marker: a heading, or a list item (and task box).
const LINE = /^(\s*)(>\s?)?(?:(#{1,6}\s+)|([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?)?/;

type ParsedLine = {
  line: Line;
  indent: string;
  quote: string;
  /** Position and text of the block marker (heading or list), after indent and quote. */
  markerFrom: number;
  marker: string;
  kind: 'heading' | 'bullet' | 'ordered' | 'task' | null;
};

function parse(line: Line): ParsedLine {
  const m = LINE.exec(line.text)!;
  const [, indent = '', quote = '', heading, bullet, gap = '', task] = m;
  const markerFrom = line.from + indent.length + quote.length;
  const kind = heading
    ? 'heading'
    : task
      ? 'task'
      : bullet
        ? /\d/.test(bullet)
          ? 'ordered'
          : 'bullet'
        : null;
  const marker = heading ?? (bullet ? bullet + gap + (task ?? '') : '');
  return { line, indent, quote, markerFrom, marker, kind };
}

function selectedLines(state: EditorState): Line[] {
  const lines = new Map<number, Line>();
  for (const r of state.selection.ranges) {
    const last = state.doc.lineAt(r.to);
    for (let n = state.doc.lineAt(r.from).number; n <= last.number; n++) {
      lines.set(n, state.doc.line(n));
    }
  }
  return [...lines.values()];
}

/** Which block format the line under the cursor has, for the toolbar's pressed state. */
export function activeFormats(state: EditorState): Set<Format> {
  const active = new Set<Format>();
  const { from, to } = state.selection.main;
  const p = parse(state.doc.lineAt(from));
  if (p.kind) active.add(p.kind);
  if (p.quote) active.add('quote');
  for (const f of Object.keys(INLINE) as InlineFormat[]) {
    if (enclosing(state, INLINE[f].node, from, to)) active.add(f);
  }
  return active;
}

/**
 * Turns the selected lines into (or, if they all already are, out of) a heading, list, checklist
 * or quote. Blank lines inside a multi-line selection are left alone; list numbering continues
 * from an ordered item just above.
 */
export function toggleBlock(state: EditorState, format: BlockFormat): TransactionSpec {
  const all = selectedLines(state).map(parse);
  const lines = all.length > 1 ? all.filter((p) => p.line.text.trim()) : all;
  if (lines.length === 0) return {};
  const changes: ChangeSpec[] = [];

  if (format === 'quote') {
    const remove = lines.every((p) => p.quote);
    for (const p of lines) {
      const at = p.line.from + p.indent.length;
      if (remove) changes.push({ from: at, to: at + p.quote.length });
      else if (!p.quote) changes.push({ from: at, insert: '> ' });
    }
  } else {
    const remove = lines.every((p) => p.kind === format);
    let number = 1;
    if (format === 'ordered' && !remove) {
      const first = lines[0].line;
      if (first.number > 1) {
        const prev = parse(state.doc.line(first.number - 1));
        if (prev.kind === 'ordered') number = parseInt(prev.marker, 10) + 1;
      }
    }
    for (const p of lines) {
      const to = p.markerFrom + p.marker.length;
      if (remove) {
        changes.push({ from: p.markerFrom, to });
        continue;
      }
      const insert =
        format === 'heading'
          ? '## '
          : format === 'bullet'
            ? '- '
            : format === 'task'
              ? '- [ ] '
              : `${number++}. `;
      // A heading's line loses its list marker and vice versa; so does a list's other kind.
      changes.push({ from: p.markerFrom, to, insert });
    }
  }

  const cs = state.changes(changes);
  return { changes: cs, selection: state.selection.map(cs, 1) };
}

/**
 * Indents (or outdents) the selected list items one nesting level. The width follows CommonMark:
 * a child sits at its parent's content column (2 spaces under `- `, 3 under `1. `), which is what
 * makes `1. Bathroom` + `   - dimmer` render as a nested list. Returns null off a list, so Tab
 * falls through to the browser there.
 */
export function indentList(state: EditorState, dir: 1 | -1): TransactionSpec | null {
  const lines = selectedLines(state).map(parse);
  if (!lines.some((p) => p.kind && p.kind !== 'heading')) return null;
  const changes: ChangeSpec[] = [];
  for (const p of lines) {
    if (!p.kind || p.kind === 'heading') continue;
    const current = p.indent.length;
    // The nearest item above that could be this one's parent (indent) or grandparent (outdent).
    // Only an item with a sibling above it can nest (under that sibling); without one, extra
    // spaces would do nothing, or at 4+ turn the line into a code block.
    let target = dir === 1 ? current : 0;
    for (let n = p.line.number - 1; n >= 1; n--) {
      const above = parse(state.doc.line(n));
      if (!above.line.text.trim()) continue;
      if (!above.kind || above.kind === 'heading') break;
      const aIndent = above.indent.length;
      if (dir === 1 && aIndent <= current) {
        // A task's children align with its text after `- `, not after the box.
        if (aIndent === current)
          target = aIndent + above.marker.length - (above.kind === 'task' ? 4 : 0);
        break;
      }
      if (dir === -1 && aIndent < current) {
        target = aIndent;
        break;
      }
    }
    if (dir === 1 && target <= current) continue;
    if (dir === -1 && current === 0) continue;
    changes.push({
      from: p.line.from,
      to: p.line.from + current,
      insert: ' '.repeat(target),
    });
  }
  if (changes.length === 0) return {};
  const cs = state.changes(changes);
  return { changes: cs, selection: state.selection.map(cs, 1) };
}

/** `[text](|)` around the selection, or `[|]()` with none. */
export function insertLink(state: EditorState): TransactionSpec {
  return state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    const insert = `[${text}]()`;
    const cursor = range.empty ? range.from + 1 : range.from + insert.length - 1;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.cursor(cursor),
    };
  });
}

export type Command = (state: EditorState) => TransactionSpec | null;

export const commands: Record<Format | 'link' | 'indent' | 'outdent', Command> = {
  bold: (s) => toggleInline(s, 'bold'),
  italic: (s) => toggleInline(s, 'italic'),
  strike: (s) => toggleInline(s, 'strike'),
  code: (s) => toggleInline(s, 'code'),
  heading: (s) => toggleBlock(s, 'heading'),
  bullet: (s) => toggleBlock(s, 'bullet'),
  ordered: (s) => toggleBlock(s, 'ordered'),
  task: (s) => toggleBlock(s, 'task'),
  quote: (s) => toggleBlock(s, 'quote'),
  link: insertLink,
  indent: (s) => indentList(s, 1),
  outdent: (s) => indentList(s, -1),
};

/** Applies a command to a view, as one undo step. False if it didn't apply (for keymaps). */
export function run(view: EditorView, command: Command): boolean {
  const spec = command(view.state);
  if (!spec) return false;
  view.dispatch({ ...spec, scrollIntoView: true, userEvent: 'input.format' });
  return true;
}
