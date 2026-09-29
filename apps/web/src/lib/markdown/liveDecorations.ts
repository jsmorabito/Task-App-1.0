import { syntaxTree } from '@codemirror/language';
import type { Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { toggleTaskMarker } from './taskToggle';

/** Renders a hidden bullet/ordered marker as a plain glyph. Ordered numbers show the literal
 * digits the user typed (not a recomputed position) — the widget only ever changes how the
 * existing text is displayed, never what it means. */
class BulletWidget extends WidgetType {
  constructor(private readonly text: string) {
    super();
  }
  override eq(other: BulletWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-md-bullet';
    span.textContent = /\d/.test(this.text) ? this.text : '•';
    return span;
  }
}

/** Renders a hidden `[ ]`/`[x]` task marker as a real checkbox that toggles the raw text. */
class CheckboxWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly from: number,
    private readonly to: number,
  ) {
    super();
  }
  override eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.from === this.from && other.to === this.to;
  }
  toDOM(view: EditorView) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = this.checked;
    input.className = 'cm-md-task-checkbox cursor-pointer';
    // Keep focus/selection in the editor instead of letting the browser focus the checkbox.
    input.onmousedown = (e) => e.preventDefault();
    input.onchange = () => {
      const line = view.state.doc.lineAt(this.from);
      const updated = toggleTaskMarker(line.text);
      if (updated != null) {
        view.dispatch({
          changes: { from: line.from, to: line.to, insert: updated },
          // Without this, the model selection stays wherever it last was (often the document
          // start, if the editor was never focused before) — moving it onto the toggled line
          // keeps `view.focus()` below from making some unrelated, stale line "active" instead.
          selection: { anchor: line.from + updated.length },
        });
      }
      // The mousedown above stops the browser from focusing the checkbox itself, but the editor
      // needs real focus for this edit to actually get saved — the uncontrolled call sites only
      // persist on blur, which never fires if the editor was never focused to begin with.
      view.focus();
    };
    return input;
  }
  override ignoreEvent() {
    return false;
  }
}

const HEADING_LEVEL = /^ATXHeading([1-6])$/;

function activeLines(view: EditorView): Set<number> {
  const lines = new Set<number>();
  // CodeMirror keeps its last selection even after the editor loses DOM focus, so without this
  // check the line the cursor was last on would stay "active" (raw syntax shown) forever once
  // you click away — it should decorate like every other line once nothing is actually focused.
  if (!view.hasFocus) return lines;
  for (const range of view.state.selection.ranges) {
    const from = view.state.doc.lineAt(range.from).number;
    const to = view.state.doc.lineAt(range.to).number;
    for (let n = from; n <= to; n++) lines.add(n);
  }
  return lines;
}

function build(view: EditorView): DecorationSet {
  const doc = view.state.doc;
  const active = activeLines(view);
  const decorations: Range<Decoration>[] = [];
  const listMarks = new Map<number, { from: number; to: number; text: string }>();
  const taskMarks = new Map<number, { from: number; to: number; checked: boolean }>();

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(node) {
        const lineNo = doc.lineAt(node.from).number;
        const isActive = active.has(lineNo);
        const level = HEADING_LEVEL.exec(node.type.name);

        if (level) {
          decorations.push(
            Decoration.line({ attributes: { class: `cm-md-h${level[1]}` } }).range(
              doc.lineAt(node.from).from,
            ),
          );
          const mark = node.node.firstChild;
          if (mark?.type.name === 'HeaderMark' && !isActive) {
            const end = doc.sliceString(mark.to, mark.to + 1) === ' ' ? mark.to + 1 : mark.to;
            decorations.push(Decoration.replace({}).range(mark.from, end));
          }
          return;
        }

        if (node.type.name === 'StrongEmphasis' || node.type.name === 'Emphasis') {
          const cls = node.type.name === 'StrongEmphasis' ? 'cm-md-strong' : 'cm-md-em';
          decorations.push(Decoration.mark({ class: cls }).range(node.from, node.to));
          if (!isActive) {
            for (let child = node.node.firstChild; child; child = child.nextSibling) {
              if (child.type.name === 'EmphasisMark')
                decorations.push(Decoration.replace({}).range(child.from, child.to));
            }
          }
          return;
        }

        if (node.type.name === 'InlineCode') {
          decorations.push(Decoration.mark({ class: 'cm-md-code' }).range(node.from, node.to));
          if (!isActive) {
            for (let child = node.node.firstChild; child; child = child.nextSibling) {
              if (child.type.name === 'CodeMark')
                decorations.push(Decoration.replace({}).range(child.from, child.to));
            }
          }
          return;
        }

        if (node.type.name === 'ListMark') {
          listMarks.set(lineNo, {
            from: node.from,
            to: node.to,
            text: doc.sliceString(node.from, node.to),
          });
          return;
        }

        if (node.type.name === 'TaskMarker') {
          const text = doc.sliceString(node.from, node.to);
          taskMarks.set(lineNo, { from: node.from, to: node.to, checked: /x/i.test(text) });
        }
      },
    });
  }

  for (const [lineNo, mark] of listMarks) {
    if (active.has(lineNo)) continue;
    const task = taskMarks.get(lineNo);
    if (task) {
      decorations.push(
        Decoration.replace({ widget: new CheckboxWidget(task.checked, task.from, task.to) }).range(
          mark.from,
          task.to,
        ),
      );
    } else {
      decorations.push(
        Decoration.replace({ widget: new BulletWidget(mark.text) }).range(mark.from, mark.to),
      );
    }
  }

  return Decoration.set(decorations, true);
}

export const markdownLiveDecorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    hasFocus: boolean;
    constructor(view: EditorView) {
      this.hasFocus = view.hasFocus;
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      const hasFocus = u.view.hasFocus;
      const focusChanged = hasFocus !== this.hasFocus;
      this.hasFocus = hasFocus;
      if (u.docChanged || u.selectionSet || u.viewportChanged || focusChanged) {
        this.decorations = build(u.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
    // Focus/blur alone doesn't produce a transaction, so force one to make `update()` above run
    // and pick up the `hasFocus` change (see the comment in `activeLines`).
    eventHandlers: {
      focus: (_event, view) => view.dispatch({}),
      blur: (_event, view) => view.dispatch({}),
    },
  },
);
