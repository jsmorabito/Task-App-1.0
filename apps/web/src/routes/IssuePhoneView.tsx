import { cn } from 'cn';
import {
  ArrowUp,
  Copy,
  ExternalLink,
  Link2,
  MoreHorizontal,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MarkdownEditor } from '@/components/ui/markdown-editor';
import { MarkdownToolbar } from '../components/MarkdownToolbar';
import { Chip, DateChip, TimeChip } from '../components/Chip';
import { StatusIcon } from '../components/Icons';
import { IssueActivity } from '../components/IssueActivity';
import { InlineInput, InlineMarkdownEditor } from '../components/InlineField';
import {
  MilestonePicker,
  PriorityPicker,
  ProjectPicker,
  StatusPicker,
} from '../components/IssuePickers';
import { PhoneHeader, RoundButton } from '../components/PhoneHeader';
import { TrashedBanner } from '../components/TrashedBanner';
import { useActiveEditor } from '../lib/markdown/activeEditor';
import type { IssueDetail } from '../lib/trpc';
import { useFocusedTextField } from '../lib/useFocusedTextField';
import { useVisualViewport } from '../lib/useViewport';
import type { IssuePatch } from './IssueDetailPage';

/**
 * The issue page on a phone, after Linear's iOS app: a back button and a "…" menu on top, the
 * identifier and a big title, the properties as chips in one rounded panel, the description, the
 * activity as a timeline, and a floating comment composer in place of the bottom tab bar (which
 * hides itself on this route).
 */
export function IssuePhoneView({
  issue,
  patch,
  onDelete,
  onComment,
  commenting,
}: {
  issue: IssueDetail;
  patch: (p: IssuePatch) => void;
  onDelete: () => void;
  onComment: (body: string) => Promise<unknown>;
  commenting: boolean;
}) {
  const trashed = !!issue.deletedAt;
  return (
    <div className="pb-8">
      <PhoneHeader fallback="/">
        <IssueMenu issue={issue} onDelete={trashed ? undefined : onDelete} />
      </PhoneHeader>

      {trashed && <TrashedBanner issue={issue} className="mx-4 mt-2 rounded-2xl" />}
      {/* In the trash it can be read but not edited (the server would refuse anyway). */}
      <div inert={trashed} className={cn(trashed && 'opacity-60')}>
        <div className="px-4">
          <div className="mt-1 font-mono text-sm text-muted-foreground">{issue.identifier}</div>
          <InlineInput
            defaultValue={issue.title}
            onBlur={(e) => {
              const title = e.target.value.trim();
              if (title && title !== issue.title) patch({ title });
            }}
            enterKeyHint="done"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="mt-1 text-2xl font-semibold tracking-tight md:text-2xl"
          />
        </div>

        <div className="mx-2 mt-3 flex flex-wrap gap-2 rounded-3xl bg-panel p-2">
          <StatusPicker
            variant="chip"
            teamId={issue.teamId}
            stateId={issue.stateId}
            state={issue.state}
            onChange={(stateId) => patch({ stateId })}
          />
          <PriorityPicker
            variant="chip"
            value={issue.priority}
            onChange={(priority) => patch({ priority })}
          />
          <DateChip
            variant="secondary"
            value={issue.dueDate ?? ''}
            onChange={(dueDate) => patch({ dueDate: dueDate || null })}
          />
          {issue.dueDate && (
            <TimeChip
              variant="secondary"
              value={issue.dueTime ?? ''}
              onChange={(dueTime) => patch({ dueTime: dueTime || null })}
            />
          )}
          <LabelsChip
            labels={issue.labels.map((l) => l.name)}
            onChange={(labels) => patch({ labels })}
          />
          <ProjectPicker
            variant="chip"
            projectId={issue.projectId ?? ''}
            project={issue.project}
            onChange={(projectId) => patch({ projectId: projectId || null })}
          />
          {issue.projectId && (
            <MilestonePicker
              variant="chip"
              // Keyed so moving the issue to another project drops the old project's list.
              key={issue.projectId}
              projectId={issue.projectId}
              milestoneId={issue.milestoneId ?? ''}
              milestone={issue.milestone}
              onChange={(milestoneId) => patch({ milestoneId: milestoneId || null })}
            />
          )}
        </div>

        <div className="px-4">
          <InlineMarkdownEditor
            defaultValue={issue.description ?? ''}
            onBlur={(value) =>
              value !== (issue.description ?? '') && patch({ description: value || null })
            }
            placeholder="Add description…"
            rows={3}
            toolbar="floating"
            // Grows with its content, like a document, instead of scrolling inside the page.
            autoGrow
            className="mt-4 resize-none text-base leading-relaxed md:text-base"
          />

          {issue.children.length > 0 && (
            <div className="mt-5">
              <h2 className="mb-1 text-sm font-medium text-muted-foreground">Sub-issues</h2>
              {issue.children.map((c) => (
                <Link
                  key={c.id}
                  to={`/issue/${c.identifier}`}
                  className="flex h-11 items-center gap-2.5 text-base active:bg-accent"
                >
                  <StatusIcon type={c.state.type} />
                  <span className="font-mono text-sm text-muted-foreground">{c.identifier}</span>
                  <span className="min-w-0 truncate">{c.title}</span>
                </Link>
              ))}
            </div>
          )}

          {issue.links.length > 0 && (
            <div className="mt-5">
              <h2 className="mb-1 text-sm font-medium text-muted-foreground">Linked from</h2>
              {issue.links.map((l) => (
                <div key={l.id} className="flex h-10 items-center gap-2 text-base">
                  <span className="shrink-0 font-mono text-sm text-muted-foreground">
                    {l.source.split(':')[0]}
                  </span>
                  {l.url && (
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-w-0 items-center gap-1 text-primary"
                    >
                      <span className="truncate">{l.url}</span>
                      <ExternalLink size={14} className="shrink-0" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <section className="mt-8 border-t border-border px-4 pt-5">
          <h2 className="mb-4 text-lg font-medium">Activity</h2>
          <IssueActivity issue={issue} />
        </section>
      </div>

      {!trashed && <CommentComposer onSubmit={onComment} pending={commenting} />}
    </div>
  );
}

function IssueMenu({ issue, onDelete }: { issue: IssueDetail; onDelete?: () => void }) {
  const copy = (text: string) => navigator.clipboard?.writeText(text).catch(() => {});
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <RoundButton aria-label="More actions">
          <MoreHorizontal />
        </RoundButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuItem onSelect={() => copy(issue.identifier)}>
          <Copy /> Copy ID
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => copy(window.location.href)}>
          <Link2 /> Copy link
        </DropdownMenuItem>
        {onDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2 /> Delete issue
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "3 labels" (or the one label's name); tap for a popover to remove or add them. */
function LabelsChip({
  labels,
  onChange,
}: {
  labels: string[];
  onChange: (labels: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const name = draft.trim();
    if (name && !labels.includes(name)) onChange([...labels, name]);
    setDraft('');
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Chip variant="secondary" empty={!labels.length} className="max-w-full">
          <Tag />
          <span className="truncate">
            {labels.length === 0
              ? 'Labels'
              : labels.length === 1
                ? labels[0]
                : `${labels.length} labels`}
          </span>
        </Chip>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-1 p-1.5">
        {labels.map((name) => (
          <div key={name} className="flex h-9 items-center gap-2 pl-2 text-base">
            <Tag size={14} className="shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${name}`}
              onClick={() => onChange(labels.filter((n) => n !== name))}
              className="size-8 text-muted-foreground"
            >
              <X />
            </Button>
          </div>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add label…"
            enterKeyHint="done"
          />
        </form>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Floats at the bottom like Linear's. Positioned against the visual viewport, so it rides just
 * above the on-screen keyboard (iOS leaves `bottom: 0` of the layout viewport behind it).
 */
function CommentComposer({
  onSubmit,
  pending,
}: {
  onSubmit: (body: string) => Promise<unknown>;
  pending: boolean;
}) {
  const [body, setBody] = useState('');
  const viewport = useVisualViewport();
  const formRef = useRef<HTMLFormElement>(null);
  // Out of the way while the title, description or a label is being typed: it would float right
  // above the keyboard, over what is being edited.
  const focused = useFocusedTextField();
  const away = focused !== null && !formRef.current?.contains(focused);
  const editor = useActiveEditor();
  const formatting = editor && formRef.current?.contains(editor.view.dom) ? editor : null;
  const hidden = document.documentElement.clientHeight - viewport.top - viewport.height;
  const submit = () => {
    if (!body.trim() || pending) return;
    onSubmit(body).then(
      () => setBody(''),
      () => {},
    );
  };

  return (
    <form
      ref={formRef}
      inert={away}
      aria-hidden={away || undefined}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      style={{
        bottom: viewport.keyboardOpen
          ? `${hidden + 8}px`
          : 'calc(0.5rem + env(safe-area-inset-bottom))',
      }}
      className={cn(
        'fixed inset-x-4 z-40 mx-auto flex max-w-[420px] items-end gap-1 rounded-3xl border border-border bg-background/70 p-1.5 shadow-lg backdrop-blur-xl backdrop-saturate-150 transition-[translate,opacity] duration-200 md:hidden print:hidden',
        away && 'pointer-events-none translate-y-4 opacity-0',
      )}
    >
      {formatting && (
        <MarkdownToolbar editor={formatting} className="absolute inset-x-0 bottom-full mb-2" />
      )}
      <Plus aria-hidden className="m-2.5 size-5 shrink-0 text-muted-foreground" />
      <MarkdownEditor
        value={body}
        onChange={setBody}
        placeholder="Comment"
        aria-label="Comment"
        autoGrow
        toolbar="inline"
        className="max-h-40 min-h-10 flex-1 overflow-y-auto border-none bg-transparent px-0 py-2 text-base shadow-none focus-within:ring-0 md:text-base dark:bg-transparent"
      />
      <Button
        type="submit"
        size="icon"
        disabled={!body.trim() || pending}
        aria-label={pending ? 'Sending…' : 'Send comment'}
        className="size-10 shrink-0 rounded-full [&_svg:not([class*='size-'])]:size-5"
      >
        <ArrowUp />
      </Button>
    </form>
  );
}
