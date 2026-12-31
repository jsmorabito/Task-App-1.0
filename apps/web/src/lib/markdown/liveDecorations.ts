import { syntaxTree } from '@codemirror/language';
import { Annotation, type Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { openLightbox } from '../lightbox';
import { isImagePath, unescapeAlt } from './images';
import { isMentionPath, mentionChipRenderer } from './mentions';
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

/** A mention link drawn as a chip (status icon, identifier, title) by the app's renderer. */
class MentionWidget extends WidgetType {
  private cleanup?: () => void;
  constructor(
    private readonly href: string,
    private readonly label: string,
  ) {
    super();
  }
  override eq(other: MentionWidget) {
    return other.href === this.href && other.label === this.label;
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span');
    el.className = 'cm-md-mention';
    el.dataset.href = this.href;
    const [, kind, ref] = /^\/(issue|project|initiative|person)\/(.+)$/.exec(this.href)!;
    const render = view.state.facet(mentionChipRenderer);
    if (render) this.cleanup = render(el, kind as 'issue', decodeURIComponent(ref!), this.label);
    else el.textContent = this.label;
    return el;
  }
  override destroy() {
    this.cleanup?.();
  }
  override ignoreEvent() {
    return false;
  }
}

/** An uploaded image, drawn where its reference is; a click opens it larger. */
class ImageWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly below: boolean,
  ) {
    super();
  }
  override eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt && other.below === this.below;
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span');
    el.className = this.below ? 'cm-md-image cm-md-image-below' : 'cm-md-image';
    const img = document.createElement('img');
    img.className = 'cursor-pointer';
    img.alt = this.alt;
    // The line grows once the size is known.
    img.onload = () => view.requestMeasure();
    img.onerror = () => {
      el.classList.add('cm-md-image-missing');
      el.textContent = `Image not available: ${this.alt || 'image'}`;
      view.requestMeasure();
    };
    // Looking at an image is not editing: no focus, so no keyboard on a phone.
    img.onmousedown = (e) => e.preventDefault();
    img.onclick = () => openLightbox({ src: this.src, alt: this.alt });
    img.src = this.src;
    el.append(img);
    return el;
  }
}

/** Marks a transaction that flipped a task checkbox, so the editor can persist it without focus. */
export const taskToggled = Annotation.define<boolean>();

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
      // Only the marker's character changes, and the editor is not focused: tapping a checkbox
      // must not open the keyboard or reveal the line's raw markdown. The editor saves this edit
      // itself (`taskToggled`), since an unfocused editor never gets a blur to save on.
      if (updated != null) {
        view.dispatch({
          changes: { from: this.from + 1, to: this.from + 2, insert: this.checked ? ' ' : 'x' },
          annotations: taskToggled.of(true),
        });
      }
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

        if (node.type.name === 'Image') {
          const url = node.node.getChild('URL');
          const src = url ? doc.sliceString(url.from, url.to) : '';
          if (!url || !isImagePath(src)) return;
          const [open, close] = node.node.getChildren('LinkMark');
          const alt = open && close ? unescapeAlt(doc.sliceString(open.to, close.from)) : '';
          const widget = new ImageWidget(src, alt, isActive);
          // With the cursor on its line the reference shows too, to edit or delete; the image stays,
          // so the text below doesn't jump.
          decorations.push(
            isActive
              ? Decoration.widget({ widget, side: 1 }).range(node.to)
              : Decoration.replace({ widget }).range(node.from, node.to),
          );
          return false;
        }

        if (node.type.name === 'Link') {
          const url = node.node.getChild('URL');
          if (!url || !isMentionPath(doc.sliceString(url.from, url.to))) return;
          // A mention (an issue, project, initiative or person): a chip showing only its label, until the
          // cursor is on the line (then the raw `[TSK-1](/issue/TSK-1)` can be edited).
          const open = node.node.firstChild;
          const close = node.node.getChild('URL')?.prevSibling?.prevSibling;
          if (isActive || !open || !close) {
            decorations.push(
              Decoration.mark({ class: 'cm-md-mention-raw' }).range(node.from, node.to),
            );
            return;
          }
          const href = doc.sliceString(url.from, url.to);
          decorations.push(
            Decoration.replace({
              widget: new MentionWidget(
                href,
                doc.sliceString(open.to, close.from).replace(/\\([[\]\\])/g, '$1'),
              ),
            }).range(node.from, node.to),
          );
          return false;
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
