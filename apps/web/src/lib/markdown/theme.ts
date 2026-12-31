import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

/**
 * Every color is a `var(--token)` reference (never a literal), so switching `data-theme` /
 * `data-skin` / `data-crt` on `<html>` (see CLAUDE.md's Theming section) repaints this
 * automatically — no JS-side theme-switching or `Compartment` reconfiguration needed.
 */
export const markdownEditorTheme = EditorView.theme({
  '&': {
    color: 'var(--foreground)',
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 'inherit',
  },
  '.cm-content': {
    padding: 0,
    fontFamily: 'inherit',
    fontSize: 'inherit',
    caretColor: 'var(--foreground)',
  },
  '.cm-scroller': {
    fontFamily: 'inherit',
    lineHeight: 'inherit',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--foreground)',
  },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--selection-bg) !important',
  },
  '.cm-placeholder': {
    color: 'var(--muted-foreground)',
    fontFamily: 'inherit',
  },
  '.cm-line': {
    padding: 0,
  },
  // Live-preview styling applied by liveDecorations.ts, independent of whether the raw marker
  // is currently hidden or shown.
  '.cm-md-h1, .cm-md-h2, .cm-md-h3, .cm-md-h4, .cm-md-h5, .cm-md-h6': {
    fontWeight: '600',
    lineHeight: '1.3',
  },
  '.cm-md-h1': { fontSize: '1.4em' },
  '.cm-md-h2': { fontSize: '1.25em' },
  '.cm-md-h3': { fontSize: '1.1em' },
  '.cm-md-strong': { fontWeight: '600' },
  '.cm-md-em': { fontStyle: 'italic' },
  '.cm-md-code': {
    fontFamily: 'var(--font-mono)',
    fontSize: '0.9em',
    backgroundColor: 'var(--muted)',
    borderRadius: '0.25em',
    padding: '0.05em 0.3em',
  },
  '.cm-md-task-checkbox': {
    marginRight: '0.4em',
    verticalAlign: 'middle',
    accentColor: 'var(--primary)',
  },
  '.cm-md-bullet': {
    color: 'var(--muted-foreground)',
  },
  // Not `block`: CodeMirror's cursor helpers beside it would each become an empty line.
  '.cm-md-image': {
    display: 'inline-block',
    maxWidth: '100%',
    verticalAlign: 'top',
    padding: '0.25em 0',
  },
  // Under its reference while that is being edited.
  '.cm-md-image-below': { display: 'block' },
  '.cm-md-image img': {
    display: 'block',
    maxWidth: '100%',
    maxHeight: 'min(24rem, 60vh)',
    borderRadius: '0.375rem',
    border: '1px solid var(--border)',
  },
  '.cm-md-image-missing, .cm-md-uploading': { color: 'var(--muted-foreground)' },
});

/** Dims raw markdown punctuation (the `#`/`**`/backtick characters) while it's shown. */
export const markdownEditorHighlightStyle = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.processingInstruction, color: 'var(--muted-foreground)' },
    { tag: tags.meta, color: 'var(--muted-foreground)' },
    { tag: tags.link, color: 'var(--primary)', textDecoration: 'underline' },
    { tag: tags.url, color: 'var(--primary)' },
    { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--muted-foreground)' },
  ]),
);
