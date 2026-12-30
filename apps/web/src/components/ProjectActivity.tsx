import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { MarkdownEditorHandle } from '@/components/ui/markdown-editor';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { actorName, type ActorInfo } from '../lib/actor';
import { useRole, useSession } from '../lib/auth';
import { formatMonthDay, targetState, toISODate } from '../lib/dates';
import { healthMeta, type ProjectHealth } from '../lib/meta';
import { isSubmitChord } from '../lib/shortcuts';
import { useTRPC, type ProjectActivityEntry, type ProjectDetail } from '../lib/trpc';
import { HealthIcon } from './Icons';
import { InlineMarkdownEditor } from './InlineField';
import { ProjectHealthPicker } from './IssuePickers';
import { Actor, When } from './IssueActivity';

type Mode = 'comment' | 'update';

/**
 * The project's Activity tab, after Linear's: a composer with Comment / Update modes above the
 * feed of both, newest first, grouped by month (the current month has no heading).
 */
export function ProjectActivity({ project, phone }: { project: ProjectDetail; phone: boolean }) {
  const trpc = useTRPC();
  const { data: feed } = useQuery(
    trpc.projectActivity.list.queryOptions({ projectId: project.id }),
  );

  return (
    <div className={cn('flex flex-col gap-4', phone ? 'px-4 pt-4 text-base' : 'pt-4 text-sm')}>
      <Composer project={project} phone={phone} />
      {feed?.length === 0 && (
        <p className="px-1 text-muted-foreground">No activity yet. Post a comment or an update.</p>
      )}
      {feed && <Feed feed={feed} phone={phone} />}
    </div>
  );
}

function Composer({ project, phone }: { project: ProjectDetail; phone: boolean }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>('comment');
  const editorRef = useRef<MarkdownEditorHandle>(null);
  // ⌘⇧U ("Write new project update") lands here with `{ compose: 'update' }`; each press is a new
  // history entry, so it works again after posting. Consumed on arrival (the state is dropped from
  // the entry), so coming Back to it later doesn't reopen the composer.
  const location = useLocation();
  const navigate = useNavigate();
  const compose = (location.state as { compose?: Mode } | null)?.compose;
  useEffect(() => {
    if (!compose) return;
    setMode(compose);
    if (compose === 'update') void refetchContext();
    editorRef.current?.focus();
    navigate(location.pathname, { replace: true, state: null });
    // Once per arrival (`location.key`), not on every refetch.
  }, [compose, location.key]);
  const [health, setHealth] = useState<ProjectHealth>('on_track');
  const [body, setBody] = useState('');
  // Never cached: issues change elsewhere (Claude over MCP), and the preview must match what
  // posting will record.
  const { data: context, refetch: refetchContext } = useQuery(
    trpc.projectActivity.composer.queryOptions({ projectId: project.id }, { staleTime: 0 }),
  );

  // Clears the box only if it still holds what was sent, so text typed while the post was in
  // flight is kept.
  const done = (sent: string) => {
    setBody((current) => (current === sent ? '' : current));
    return queryClient.invalidateQueries(trpc.projectActivity.pathFilter());
  };
  const addComment = useMutation(
    trpc.projectActivity.addComment.mutationOptions({
      meta: { errorToast: false }, // shown in the composer
      onSuccess: (_, v) => done(v.body),
    }),
  );
  const postUpdate = useMutation(
    trpc.projectActivity.postUpdate.mutationOptions({
      meta: { errorToast: false }, // shown in the composer
      onSuccess: (_, v) => done(v.body ?? ''),
    }),
  );
  const pending = addComment.isPending || postUpdate.isPending;
  const error = (mode === 'comment' ? addComment : postUpdate).error;

  // An update can be empty (health and progress alone); a comment can't.
  const canPost = !pending && (mode === 'update' || body.trim() !== '');
  const post = () => {
    if (!canPost) return;
    if (mode === 'comment') addComment.mutate({ projectId: project.id, body });
    else postUpdate.mutate({ projectId: project.id, health, body });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (isSubmitChord(e)) {
      e.preventDefault();
      post();
    }
  };

  // A finished project isn't "overdue" any more.
  const finished = project.status === 'completed' || project.status === 'canceled';
  const due = finished ? null : targetState(project.targetDate);
  const last = context?.lastUpdate;

  return (
    <div
      className={cn(
        'border border-border bg-background',
        phone ? 'rounded-2xl p-3' : 'rounded-lg p-3',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          value={mode}
          onValueChange={(v) => {
            setMode(v as Mode);
            if (v === 'update') void refetchContext();
          }}
        >
          <TabsList className={phone ? 'h-9' : undefined}>
            <TabsTrigger value="comment" className={phone ? 'px-3 text-base' : undefined}>
              Comment
            </TabsTrigger>
            <TabsTrigger value="update" className={phone ? 'px-3 text-base' : undefined}>
              Update
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {mode === 'update' && (
          <div className={phone ? undefined : 'w-32'}>
            <ProjectHealthPicker
              variant={phone ? 'chip' : 'field'}
              value={health}
              onChange={setHealth}
            />
          </div>
        )}
        {mode === 'update' && due && (
          <span
            className={cn(
              'ml-auto shrink-0 text-xs',
              phone && 'text-sm',
              due.overdue
                ? 'text-destructive'
                : due.days === 0
                  ? 'text-started'
                  : 'text-muted-foreground',
            )}
          >
            {due.label}
          </span>
        )}
      </div>

      <InlineMarkdownEditor
        ref={editorRef}
        value={body}
        onChange={setBody}
        onKeyDown={onKeyDown}
        aria-label={mode === 'comment' ? 'Comment' : 'Project update'}
        placeholder={mode === 'comment' ? 'Leave a comment…' : 'Write a project update…'}
        rows={3}
        toolbar="floating"
        className="mt-2 resize-none text-base desk:text-sm"
      />

      {mode === 'update' && context && (
        <div className="mt-1 border-l-2 border-border pl-3 text-muted-foreground">
          {last ? (
            <>
              Progress since {formatMonthDay(toISODate(last.createdAt))}{' '}
              <span className="ml-1 text-foreground tabular-nums">
                {last.progress}% → {context.progress}%
              </span>
            </>
          ) : (
            <>
              Progress{' '}
              <span className="ml-1 text-foreground tabular-nums">{context.progress}%</span>
            </>
          )}
        </div>
      )}

      <div className="mt-2 flex items-center justify-end gap-3">
        {error && <span className="mr-auto text-destructive">{error.message}</span>}
        <Button
          size={phone ? 'default' : 'sm'}
          className={phone ? 'h-9 px-4 text-base' : undefined}
          disabled={!canPost}
          onClick={post}
        >
          {mode === 'comment' ? 'Comment' : 'Post update'}
        </Button>
      </div>
    </div>
  );
}

const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' });
const monthYear = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

/** "August" for this year, "August 2025" for another; `null` for the current month (no heading). */
function monthHeading(at: Date, now = new Date()): string | null {
  if (at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth()) return null;
  return at.getFullYear() === now.getFullYear() ? monthName.format(at) : monthYear.format(at);
}

function Feed({ feed, phone }: { feed: ProjectActivityEntry[]; phone: boolean }) {
  // Consecutive entries in the same month share a heading; the list is already newest first.
  const groups: { heading: string | null; entries: ProjectActivityEntry[] }[] = [];
  for (const entry of feed) {
    const heading = monthHeading(entry.at);
    const group = groups.at(-1);
    if (group && group.heading === heading) group.entries.push(entry);
    else groups.push({ heading, entries: [entry] });
  }
  return (
    <>
      {groups.map(({ heading, entries }) => (
        <section key={heading ?? 'now'} className="flex flex-col gap-3">
          {heading && (
            <h2 className={cn('mt-3 px-1 font-medium', phone ? 'text-lg' : 'text-base')}>
              {heading}
            </h2>
          )}
          {entries.map((entry) => (
            <Entry key={`${entry.kind}-${entry.id}`} entry={entry} phone={phone} />
          ))}
        </section>
      ))}
    </>
  );
}

function Entry({ entry, phone }: { entry: ProjectActivityEntry; phone: boolean }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries(trpc.projectActivity.pathFilter());
  const removeComment = useMutation(
    trpc.projectActivity.deleteComment.mutationOptions({ onSuccess: refresh }),
  );
  const removeUpdate = useMutation(
    trpc.projectActivity.deleteUpdate.mutationOptions({ onSuccess: refresh }),
  );
  const remove = () => {
    if (!confirm(`Delete this ${entry.kind}?`)) return;
    if (entry.kind === 'comment') removeComment.mutate({ id: entry.id });
    else removeUpdate.mutate({ id: entry.id });
  };

  const { by, body } = entry.row;
  const { isAdmin } = useRole();
  const myId = useSession()?.user?.id;
  const mayDelete = isAdmin || (!!by && by.id === myId);
  return (
    <article
      className={cn(
        'group border border-border bg-background p-3',
        phone ? 'rounded-2xl' : 'rounded-lg',
        (removeComment.isPending || removeUpdate.isPending) && 'opacity-50',
      )}
    >
      <header className="flex items-center gap-2">
        {entry.kind === 'update' && (
          <span
            className={cn(
              'flex items-center gap-1.5 font-medium',
              healthMeta(entry.row.health).text,
            )}
          >
            <HealthIcon health={entry.row.health} />
            {healthMeta(entry.row.health).label}
          </span>
        )}
        <Avatar actor={entry.row} />
        <span className="min-w-0 truncate">
          <Actor actor={entry.row} /> <When at={entry.at} />
        </span>
        {mayDelete && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="More actions"
                className={cn(
                  'ml-auto text-muted-foreground',
                  phone
                    ? 'size-8'
                    : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100',
                )}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuItem variant="destructive" onSelect={remove}>
                <Trash2 /> Delete {entry.kind}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      {body && <p className="mt-2 break-words whitespace-pre-wrap">{body}</p>}

      {entry.kind === 'update' && (
        <div className="mt-3 border-l-2 border-border pl-3 text-muted-foreground">
          {entry.row.previousAt && entry.row.previousProgress !== null ? (
            <>
              Progress since {formatMonthDay(toISODate(entry.row.previousAt))}{' '}
              <span className="ml-1 text-foreground tabular-nums">
                {entry.row.previousProgress}% → {entry.row.progress}%
              </span>
            </>
          ) : (
            <>
              Progress{' '}
              <span className="ml-1 text-foreground tabular-nums">{entry.row.progress}%</span>
            </>
          )}
        </div>
      )}
    </article>
  );
}

/** The author's initial on a tile: "S"am, "C"laude. */
function Avatar({ actor }: { actor: ActorInfo }) {
  const name = actorName(actor, useSession()?.user?.id);
  return (
    <span
      aria-hidden
      className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-medium text-secondary-foreground uppercase"
    >
      {name.charAt(0)}
    </span>
  );
}
