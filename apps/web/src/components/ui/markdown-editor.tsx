import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView, placeholder as placeholderExt } from '@codemirror/view';
import { cn } from 'cn';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useImperativeHandle, useRef } from 'react';
import { useNavigate } from 'react-router';
import { createRoot } from 'react-dom/client';
import { MentionChip } from '@/components/MentionChip';
import {
  forgetEditor,
  type ToolbarPlacement,
  trackActiveEditor,
} from '@/lib/markdown/activeEditor';
import { markdownExtensions } from '@/lib/markdown/extensions';
import { imagesAdded, imageUploads, pickImages } from '@/lib/markdown/imageUpload';
import { taskToggled } from '@/lib/markdown/liveDecorations';
import type { MentionItem } from '@/lib/markdown/mentions';
import { uploadImage } from '@/lib/imageUpload';
import { editorText, SharedText, smallestChange } from '@/lib/sharedText';
import { isConflict, toast } from '@/lib/toast';
import { useTRPC } from '@/lib/trpc';
import { appUrl } from '@/lib/workspace';

export type MarkdownEditorHandle = {
  focus: () => void;
  /** Asks for image files to add (needs `images`). */
  pickImages: () => void;
};

export type MarkdownEditorProps = {
  /**
   * Uncontrolled: the saved text. When it changes (a colleague's edit), a field nobody is editing
   * shows the new one.
   */
  defaultValue?: string;
  /**
   * With `defaultValue`: saves an edit, when focus leaves or the field unmounts. `base` is the saved
   * text the edit started from, which the server checks (undefined = save it whatever is there).
   */
  onSave?: (value: string, base: string | undefined) => Promise<unknown>;
  /** Controlled: resynced into the document whenever it changes from outside. */
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  /** Visible height, in line units (like `<textarea rows>`): the minimum when `autoGrow`. */
  rows?: number;
  /** Default on: no height ceiling, grows with content instead of scrolling internally. */
  autoGrow?: boolean;
  disabled?: boolean;
  className?: string;
  /** Native event: there's no real `<textarea>` underneath to produce a synthetic one. */
  onKeyDown?: (e: KeyboardEvent) => void;
  'aria-label'?: string;
  /**
   * Show the formatting toolbar while focused, on phones (see `lib/markdown/activeEditor.ts`).
   * Read once, on mount.
   */
  toolbar?: ToolbarPlacement;
  /** Takes pasted, dropped and picked images. Read once, on mount. Every editor shows them. */
  images?: boolean;
  /** Offers colleagues in the `@` menu: for issue comments, where a mention reaches them. */
  mentionPeople?: boolean;
  /** Whether images are uploading: don't send the text yet, they aren't in it. */
  onUploading?: (busy: boolean) => void;
  ref?: React.Ref<MarkdownEditorHandle>;
};

/**
 * A live-formatting markdown text field backed by CodeMirror 6 (see `lib/markdown/`): the
 * document is always the plain markdown string this returns via `value`/`onChange`/`onBlur` —
 * only the display is decorated (hidden syntax, rendered lists/emphasis/checkboxes), never the
 * stored text. Styled like `ui/textarea.tsx` by default; `InlineMarkdownEditor` in
 * `InlineField.tsx` strips the chrome for the borderless "big field" look.
 */
function issueItem(i: { identifier: string; title: string; state: { type: string } }): MentionItem {
  return {
    kind: 'issue',
    ref: i.identifier,
    label: i.identifier,
    detail: i.title,
    status: i.state.type,
  };
}

/** Puts the saved text in, leaving the cursor where it was; not an edit, so not one to undo. */
function showSaved(view: EditorView, text: string) {
  view.dispatch({
    changes: smallestChange(view.state.doc.toString(), editorText(text)),
    annotations: Transaction.addToHistory.of(false),
  });
}

function MarkdownEditor({
  defaultValue,
  onSave,
  value,
  onChange,
  placeholder,
  rows,
  autoGrow = true,
  disabled,
  className,
  onKeyDown,
  'aria-label': ariaLabel,
  toolbar,
  images,
  onUploading,
  mentionPeople,
  ref,
}: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const conflictId = useRef(useId());
  const ariaLabelCompartment = useRef(new Compartment());
  const placeholderCompartment = useRef(new Compartment());
  const disabledCompartment = useRef(new Compartment());
  const lastEmitted = useRef(value ?? defaultValue ?? '');
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const savedRef = useRef(defaultValue ?? '');
  savedRef.current = defaultValue ?? '';
  const sharedRef = useRef<SharedText | null>(null);
  const onUploadingRef = useRef(onUploading);
  onUploadingRef.current = onUploading;
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // The `@` menu's items: from the query cache (the palette and lists share these keys), fetched
  // when a menu first opens. One in-flight/recent load is shared by every chip in this editor.
  const mentionItems = useRef<{ at: number; load: Promise<MentionItem[]> } | null>(null);
  const loadMentions = useRef((): Promise<MentionItem[]> => {
    const cached = mentionItems.current;
    if (cached && Date.now() - cached.at < 30_000) return cached.load;
    const load = (async (): Promise<MentionItem[]> => {
      const [issues, projects, initiatives, people] = await Promise.all([
        queryClient.fetchQuery({
          ...trpc.issue.list.queryOptions({ limit: 500 }),
          staleTime: 30_000,
        }),
        queryClient.fetchQuery({ ...trpc.project.list.queryOptions(), staleTime: 30_000 }),
        queryClient.fetchQuery({ ...trpc.initiative.list.queryOptions(), staleTime: 30_000 }),
        mentionPeople
          ? queryClient.fetchQuery({ ...trpc.assignee.list.queryOptions(), staleTime: 30_000 })
          : [],
      ]);
      return [
        ...people
          .filter((p) => p.kind === 'person' && !p.isMe)
          .map((p) => ({ kind: 'person' as const, ref: p.id, label: p.name })),
        ...issues.map((i) => issueItem(i)),
        ...projects.map((p) => ({
          kind: 'project' as const,
          ref: p.id,
          label: p.name,
          status: p.status,
        })),
        ...initiatives.map((i) => ({
          kind: 'initiative' as const,
          ref: i.id,
          label: i.name,
          status: i.status,
        })),
      ];
    })();
    mentionItems.current = { at: Date.now(), load };
    // A failed load isn't kept: the next menu or chip tries again.
    load.catch(() => {
      if (mentionItems.current?.load === load) mentionItems.current = null;
    });
    return load;
  });
  onChangeRef.current = onChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const shared = new SharedText(
      savedRef.current,
      async (text, base) => onSaveRef.current?.(text, base),
      (error, text) => {
        if (!isConflict(error)) return; // the failed mutation says so itself
        const save = onSaveRef.current;
        // Fetch theirs first, so "Use theirs" has it.
        void queryClient.invalidateQueries().finally(() => {
          toast.warning((error as Error).message, {
            id: conflictId.current,
            description: 'Your version isn’t saved yet. Keep yours, or use theirs?',
            duration: Infinity,
            action: {
              label: 'Keep mine',
              onClick: () =>
                void save?.(text, undefined).then(
                  () => shared.settle(text),
                  () => {},
                ),
            },
            cancel: {
              label: 'Use theirs',
              onClick: () => {
                shared.settle(savedRef.current);
                if (viewRef.current) showSaved(viewRef.current, savedRef.current);
              },
            },
          });
        });
      },
      (saved) => {
        const view = viewRef.current;
        const next = view && shared.incoming(saved, view.state.doc.toString());
        if (view && next != null) showSaved(view, next);
      },
    );
    sharedRef.current = shared;
    const commit = (text: string) => {
      if (onSaveRef.current) void shared.commit(text);
    };
    const state = EditorState.create({
      doc: lastEmitted.current,
      extensions: [
        markdownExtensions({
          load: loadMentions.current,
          navigate: (path) => navigateRef.current(path),
          openNewTab: (path) => window.open(appUrl(path), '_blank'),
          renderChip: (el, kind, ref, label) => {
            const root = createRoot(el);
            const draw = (item?: MentionItem) =>
              root.render(<MentionChip item={item} fallback={label} />);
            draw();
            let live = true;
            void (async () => {
              let item: MentionItem | undefined;
              try {
                item = (await loadMentions.current()).find((i) => i.kind === kind && i.ref === ref);
                // An issue past the list's 500, or not in it: ask for that one.
                if (!item && kind === 'issue') {
                  item = issueItem(
                    await queryClient.fetchQuery({
                      ...trpc.issue.get.queryOptions({ ref }),
                      staleTime: 30_000,
                    }),
                  );
                }
              } catch {
                // Not found (trashed) or offline: the plain label stays.
              }
              if (live && item) draw(item);
            })();
            return () => {
              live = false;
              // Unmounting during a CodeMirror update would be a nested React render.
              queueMicrotask(() => root.unmount());
            };
          },
        }),
        toolbar ? trackActiveEditor(toolbar) : [],
        images
          ? imageUploads({
              upload: uploadImage,
              onError: (description) => toast.error("Couldn't add the image", { description }),
              onUploading: (busy) => onUploadingRef.current?.(busy),
            })
          : [],
        // Keep the line being typed clear of the floating toolbar when it scrolls into view.
        toolbar === 'floating' ? EditorView.scrollMargins.of(() => ({ bottom: 72 })) : [],
        disabledCompartment.current.of(EditorView.editable.of(!disabled)),
        ariaLabelCompartment.current.of(
          EditorView.contentAttributes.of(ariaLabel ? { 'aria-label': ariaLabel } : {}),
        ),
        placeholderCompartment.current.of(placeholder ? placeholderExt(placeholder) : []),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) {
            const text = u.state.doc.toString();
            lastEmitted.current = text;
            onChangeRef.current?.(text);
            // A checkbox tap doesn't focus the editor, and an upload may end after it lost focus: no
            // blur will come to save those.
            const saves = u.transactions.some(
              (t) => t.annotation(taskToggled) || t.annotation(imagesAdded),
            );
            if (!u.view.hasFocus && saves) {
              commit(text);
            }
          }
        }),
        EditorView.domEventHandlers({
          blur: (_event, view) => commit(view.state.doc.toString()),
        }),
      ],
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    return () => {
      // `blur` only fires if the view still has focus when it's removed, and CodeMirror's own
      // listener for it is torn down by `destroy()` before that's guaranteed to happen (e.g. an
      // SPA route change that unmounts this component without the user clicking away first) — so
      // an uncontrolled field's save-on-blur must also be flushed unconditionally here.
      commit(view.state.doc.toString());
      forgetEditor(view);
      onUploadingRef.current?.(false);
      view.destroy();
      viewRef.current = null;
    };
    // The view is created once from `defaultValue`/the initial `value`; later changes of either are
    // taken in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The saved text changed: shown if nobody is editing here.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || value !== undefined) return;
    const next = sharedRef.current?.incoming(defaultValue ?? '', view.state.doc.toString());
    if (next != null) showSaved(view, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultValue]);

  // Controlled resync: only when `value` changes from something other than what this editor
  // itself just emitted, so typing doesn't fight the cursor position on every keystroke.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || value === undefined || value === lastEmitted.current) return;
    lastEmitted.current = value;
    // No explicit `selection` would leave the cursor wherever CodeMirror's default mapping lands
    // for a fully-replaced document (its start) — put it at the end of the new text instead, so
    // e.g. "Fill with AI" replacing an empty description leaves the cursor ready to keep typing.
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      selection: { anchor: value.length },
    });
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: disabledCompartment.current.reconfigure(EditorView.editable.of(!disabled)),
    });
  }, [disabled]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: ariaLabelCompartment.current.reconfigure(
        EditorView.contentAttributes.of(ariaLabel ? { 'aria-label': ariaLabel } : {}),
      ),
    });
  }, [ariaLabel]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: placeholderCompartment.current.reconfigure(
        placeholder ? placeholderExt(placeholder) : [],
      ),
    });
  }, [placeholder]);

  // Registered on the wrapper (not via CodeMirror's own `domEventHandlers`) so it observes the
  // native event bubbling up *after* CodeMirror's own keymap has run, exactly like a keydown
  // handler on a real `<textarea>` bubbling to an ancestor would.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !onKeyDown) return;
    const handler = (e: KeyboardEvent) => onKeyDown(e);
    host.addEventListener('keydown', handler);
    return () => host.removeEventListener('keydown', handler);
  }, [onKeyDown]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => viewRef.current?.focus(),
      pickImages: () => viewRef.current && pickImages(viewRef.current),
    }),
    [],
  );

  return (
    <div
      ref={hostRef}
      data-slot="markdown-editor"
      className={cn(
        'w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 desk:text-sm',
        disabled && 'cursor-not-allowed opacity-50',
        className,
      )}
      style={{
        height: !autoGrow && rows ? `calc(${rows} * 1.6em)` : undefined,
        minHeight: autoGrow && rows ? `calc(${rows} * 1.6em)` : undefined,
        overflow: autoGrow ? undefined : 'auto',
      }}
    />
  );
}

export { MarkdownEditor };
