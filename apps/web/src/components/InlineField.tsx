import { useLayoutEffect, useRef } from 'react';
import { cn } from 'cn';
import { Input } from '@/components/ui/input';
import { MarkdownEditor, type MarkdownEditorProps } from '@/components/ui/markdown-editor';
import { Textarea } from '@/components/ui/textarea';

/**
 * The same `Input`/`Textarea` used everywhere else, with the chrome (border, height, focus ring,
 * background) stripped for an inline, borderless editable-heading look — the big title and
 * description fields on the issue/project detail and create pages. shadcn's base classes still
 * supply disabled and aria-invalid styling.
 */
const inlineCls =
  'h-auto min-h-0 rounded-none border-none bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent';

export function InlineInput({ className, ...props }: React.ComponentProps<typeof Input>) {
  return <Input className={cn(inlineCls, className)} {...props} />;
}

export function InlineTextarea({
  className,
  style,
  ...props
}: React.ComponentProps<typeof Textarea>) {
  return (
    <Textarea
      className={cn(inlineCls, 'resize-y', className)}
      // The base Textarea auto-grows to fit its content (`field-sizing-content`), which also
      // overrides `rows` as the *initial* size: an empty field collapses to ~1 line instead of
      // opening at `rows`. These fields want the classic behavior — `rows` sets the starting
      // height, the user drags to resize — so sizing is pinned back to `fixed`. A Tailwind
      // arbitrary-property class here loses the cascade to the base class's named utility
      // (`field-sizing-content` compiles after it regardless of class-string order); an inline
      // style always wins, so that's used instead.
      style={{ fieldSizing: 'fixed', ...style }}
      {...props}
    />
  );
}

/**
 * A single-line title that wraps instead of scrolling sideways, like Linear's create modal: a
 * one-row textarea that grows with its text. Newlines are never kept (a paste's become spaces), and
 * Enter calls `onEnter` — by default it submits the enclosing form, as Enter in an `<input>` would.
 * Height is set from `scrollHeight` rather than `field-sizing: content`, which Safari lacks.
 */
export function InlineTitle({
  className,
  style,
  value,
  onChange,
  onKeyDown,
  onEnter,
  ...props
}: Omit<React.ComponentProps<typeof Textarea>, 'value' | 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <Textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\r?\n/g, ' '))}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented || e.key !== 'Enter' || e.nativeEvent.isComposing) return;
        e.preventDefault();
        // ⌘/Ctrl+Enter is left to the form's own submit chord.
        if (e.metaKey || e.ctrlKey) return;
        if (onEnter) onEnter();
        else e.currentTarget.form?.requestSubmit();
      }}
      className={cn(inlineCls, 'resize-none overflow-hidden break-words', className)}
      style={{ fieldSizing: 'fixed', ...style }}
      {...props}
    />
  );
}

/**
 * Same chrome-stripped treatment as `InlineTextarea`, over `MarkdownEditor` instead. Its focus
 * ring is `focus-within` rather than `focus-visible` (the focusable node is a nested CodeMirror
 * `contenteditable`, not the element the classes are on), so it needs its own cancellation on top
 * of `inlineCls`'s `focus-visible:ring-0`.
 */
export function InlineMarkdownEditor({ className, ...props }: MarkdownEditorProps) {
  return (
    <MarkdownEditor
      className={cn(inlineCls, 'focus-within:ring-0', 'resize-y', className)}
      {...props}
    />
  );
}
