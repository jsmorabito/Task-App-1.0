import { cn } from 'cn';
import {
  Bold,
  Code,
  Heading,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTodo,
  type LucideIcon,
  Strikethrough,
  TextQuote,
} from 'lucide-react';
import { Fragment } from 'react';
import { Button } from '@/components/ui/button';
import { type ActiveEditor, useActiveEditor } from '../lib/markdown/activeEditor';
import { activeFormats, commands, type Format, run } from '../lib/markdown/formatting';
import { canAddImages, pickImages } from '../lib/markdown/imageUpload';
import { useVisualViewport } from '../lib/useViewport';

type Action = { command: keyof typeof commands; label: string; icon: LucideIcon };

// Lists first: they are what a phone keyboard makes hardest (no Tab to nest an item).
const GROUPS: Action[][] = [
  [
    { command: 'bullet', label: 'Bulleted list', icon: List },
    { command: 'ordered', label: 'Numbered list', icon: ListOrdered },
    { command: 'task', label: 'Checklist', icon: ListTodo },
    { command: 'outdent', label: 'Outdent', icon: IndentDecrease },
    { command: 'indent', label: 'Indent', icon: IndentIncrease },
  ],
  [
    { command: 'bold', label: 'Bold', icon: Bold },
    { command: 'italic', label: 'Italic', icon: Italic },
    { command: 'strike', label: 'Strikethrough', icon: Strikethrough },
    { command: 'code', label: 'Code', icon: Code },
    { command: 'quote', label: 'Quote', icon: TextQuote },
    { command: 'heading', label: 'Heading', icon: Heading },
    { command: 'link', label: 'Link', icon: Link },
  ],
];

/**
 * Linear iOS-style formatting bar for the focused `MarkdownEditor` (one with a `toolbar`
 * placement). Its buttons cancel `mousedown`, so a tap never takes focus from the editor — the
 * keyboard stays up and the selection stays put.
 */
export function MarkdownToolbar({
  editor,
  className,
}: {
  editor: ActiveEditor;
  className?: string;
}) {
  const { view } = editor;
  const pressed = activeFormats(view.state);
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className={cn(
        'flex items-center gap-0.5 overflow-x-auto rounded-3xl border border-border bg-popover/80 p-1 shadow-lg backdrop-blur-xl backdrop-saturate-150 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {canAddImages(view.state) && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Add image"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => pickImages(view)}
          className="size-10 rounded-full text-muted-foreground [&_svg:not([class*='size-'])]:size-5"
        >
          <ImagePlus />
        </Button>
      )}
      {GROUPS.map((group, i) => (
        <Fragment key={i}>
          {i > 0 && <div aria-hidden className="mx-1 h-6 w-px shrink-0 bg-border" />}
          {group.map(({ command, label, icon: Icon }) => {
            // Indent, outdent and link are actions, not states: no pressed state to show.
            const toggles = command !== 'indent' && command !== 'outdent' && command !== 'link';
            const on = toggles && pressed.has(command as Format);
            return (
              <Button
                key={command}
                type="button"
                variant="ghost"
                size="icon"
                aria-label={label}
                aria-pressed={toggles ? on : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  run(view, commands[command]);
                  view.focus();
                }}
                className={cn(
                  "size-10 rounded-full text-muted-foreground [&_svg:not([class*='size-'])]:size-5",
                  on && 'bg-accent text-foreground',
                )}
              >
                <Icon />
              </Button>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}

/**
 * The app-wide bar for `toolbar="floating"` editors, on phones: it rides just above the on-screen
 * keyboard, positioned against the visual viewport like the issue page's comment composer.
 */
export function FloatingMarkdownToolbar() {
  const editor = useActiveEditor();
  const viewport = useVisualViewport();
  if (editor?.placement !== 'floating') return null;
  const hidden = document.documentElement.clientHeight - viewport.top - viewport.height;
  return (
    <div
      style={{
        bottom: viewport.keyboardOpen
          ? `${hidden + 8}px`
          : 'calc(0.5rem + env(safe-area-inset-bottom))',
      }}
      className="fixed inset-x-4 z-40 mx-auto max-w-[420px] desk:hidden print:hidden"
    >
      <MarkdownToolbar editor={editor} />
    </div>
  );
}
