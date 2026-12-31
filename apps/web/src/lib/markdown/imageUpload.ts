import {
  Annotation,
  type EditorState,
  type Extension,
  Facet,
  StateEffect,
  StateField,
  type TransactionSpec,
} from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';

/**
 * Adding images to an editor: pasted, dropped or picked. While files upload, the place they will go is
 * a decoration that moves with edits, never text: text would be saved on blur or sent with a comment.
 */
export type ImageUploads = {
  /** Stores one file; resolves to its Markdown reference. */
  upload: (file: File) => Promise<string>;
  onError: (message: string) => void;
  onUploading: (busy: boolean) => void;
};

export const IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif';

/** `replaces`: the text selected when the images were pasted, which they take the place of once they
 * are in. Until then it stays, because an upload can fail. */
type Pending = { id: number; from: number; to: number; replaces: string; count: number };

const uploads = Facet.define<ImageUploads, ImageUploads | null>({ combine: (v) => v[0] ?? null });
const started = StateEffect.define<Pending>();
const ended = StateEffect.define<number>();

/** Marks the transaction that adds images, so the editor can save it without focus (no blur will come). */
export const imagesAdded = Annotation.define<boolean>();

class UploadingWidget extends WidgetType {
  constructor(private readonly count: number) {
    super();
  }
  override eq(other: UploadingWidget) {
    return other.count === this.count;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-md-uploading';
    el.setAttribute('role', 'status');
    el.textContent = this.count > 1 ? `Uploading ${this.count} images…` : 'Uploading image…';
    return el;
  }
}

export const pendingUploads = StateField.define<Pending[]>({
  create: () => [],
  update(value, tr) {
    let next = tr.docChanged
      ? value.map((p) => {
          const from = tr.changes.mapPos(p.from, 1);
          // What is typed right after replaced text isn't part of it.
          const to = p.replaces ? Math.max(from, tr.changes.mapPos(p.to, -1)) : from;
          return { ...p, from, to };
        })
      : value;
    for (const effect of tr.effects) {
      if (effect.is(started)) next = [...next, effect.value];
      if (effect.is(ended)) next = next.filter((p) => p.id !== effect.value);
    }
    return next;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (pending) =>
      Decoration.set(
        pending.map((p) =>
          Decoration.widget({ widget: new UploadingWidget(p.count), side: 1 }).range(p.to),
        ),
        true,
      ),
    ),
});

/** Puts `references` in place of `from`–`to` (often empty), each on a line of its own, and a cursor
 * that was at its end after them. */
export function insertReferences(
  state: EditorState,
  from: number,
  to: number,
  references: string[],
): TransactionSpec {
  const line = state.doc.lineAt(to);
  const before = state.sliceDoc(state.doc.lineAt(from).from, from).trim() ? '\n' : '';
  const lineEndsHere = !state.sliceDoc(to, line.to).trim() && line.number < state.doc.lines;
  const insert = before + references.join('\n') + (lineEndsHere ? '' : '\n');
  const { main } = state.selection;
  const changes = { from, to, insert };
  if (!main.empty || main.head !== to) return { changes };
  const end = from + insert.length;
  const anchor = lineEndsHere ? end + (line.to - to) + 1 : end;
  return { changes, selection: { anchor }, scrollIntoView: true };
}

let lastId = 0;

export async function addImages(view: EditorView, files: File[], at: number, until = at) {
  const config = view.state.facet(uploads);
  if (!config || files.length === 0) return;
  const id = ++lastId;
  const from = Math.min(at, view.state.doc.length);
  const to = Math.min(until, view.state.doc.length);
  const replaces = view.state.sliceDoc(from, to);
  view.dispatch({
    effects: started.of({ id, from, to, replaces, count: files.length }),
    // Typing on doesn't type over what was selected.
    selection: replaces ? { anchor: to } : undefined,
  });

  const results = await Promise.allSettled(files.map((file) => config.upload(file)));
  const failed = results.filter((r) => r.status === 'rejected');
  // The same reason once, however many files it was true of.
  const reasons = failed.map(({ reason }) =>
    reason instanceof Error ? reason.message : String(reason),
  );
  for (const message of new Set(reasons)) config.onError(message);
  const references = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));

  // The page was left, or the dialog closed, in the meantime.
  if (!view.dom.isConnected) {
    if (references.length) config.onError('The editor was closed before the upload finished.');
    return;
  }
  const place = view.state.field(pendingUploads).find((p) => p.id === id);
  if (!references.length || !place) return view.dispatch({ effects: ended.of(id) });
  // Edited in the meantime: the images go after it instead.
  const unchanged = view.state.sliceDoc(place.from, place.to) === place.replaces;
  view.dispatch({
    ...insertReferences(view.state, unchanged ? place.from : place.to, place.to, references),
    effects: ended.of(id),
    annotations: imagesAdded.of(true),
    userEvent: 'input.paste',
  });
}

const imageFiles = (data: DataTransfer | null) =>
  [...(data?.files ?? [])].filter((f) => f.type.startsWith('image/'));

export const canAddImages = (state: EditorState) =>
  state.facet(uploads) !== null && state.facet(EditorView.editable);

/** Asks for files (a phone offers its photos and camera). They go to the cursor, else to the end. */
export function pickImages(view: EditorView) {
  if (!canAddImages(view.state)) return;
  const at = view.hasFocus ? view.state.selection.main.to : view.state.doc.length;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = IMAGE_TYPES;
  input.multiple = true;
  input.hidden = true;
  // In the page until it is answered: iOS drops the answer to one that isn't.
  document.body.append(input);
  input.oncancel = () => input.remove();
  input.onchange = () => {
    input.remove();
    void addImages(view, [...(input.files ?? [])], at);
  };
  input.click();
}

export function imageUploads(config: ImageUploads): Extension {
  return [
    uploads.of(config),
    pendingUploads,
    EditorView.updateListener.of((u) => {
      const busy = u.state.field(pendingUploads).length > 0;
      if (busy !== u.startState.field(pendingUploads).length > 0) config.onUploading(busy);
    }),
    EditorView.domEventHandlers({
      paste(event, view) {
        const files = imageFiles(event.clipboardData);
        if (!files.length || !canAddImages(view.state)) return false;
        // Word and Excel put a picture of the copied text beside it: the text is what was meant.
        const has = (type: string) => !!event.clipboardData?.getData(type);
        if (has('text/plain') && has('text/html')) return false;
        event.preventDefault();
        const { from, to } = view.state.selection.main;
        void addImages(view, files, from, to);
        return true;
      },
      drop(event, view) {
        const files = imageFiles(event.dataTransfer);
        if (!files.length || !canAddImages(view.state)) return false;
        event.preventDefault();
        const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
        void addImages(view, files, at);
        return true;
      },
    }),
  ];
}
