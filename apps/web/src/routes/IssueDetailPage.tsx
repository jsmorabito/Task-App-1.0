import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  ChevronRight,
  ExternalLink,
  Link2,
  MoreHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import { cn } from 'cn';
import { useCallback, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MarkdownEditor } from '@/components/ui/markdown-editor';
import { StatusIcon } from '../components/Icons';
import { Field } from '../components/Field';
import { IssueActivity } from '../components/IssueActivity';
import { InlineInput, InlineMarkdownEditor } from '../components/InlineField';
import {
  AddLinkShortcut,
  IssueResources,
  LinkDialog,
  useAddLinkHotkey,
} from '../components/IssueResources';
import { LabelsField } from '../components/Labels';
import { Loading } from '../components/Loading';
import { ReminderControl, RemindMeShortcut } from '../components/Reminders';
import {
  MilestonePicker,
  MoveToTeamPicker,
  PriorityPicker,
  ProjectPicker,
  StatusPicker,
} from '../components/IssuePickers';
import { TimeInput } from '../components/TimeInput';
import { TrashedBanner } from '../components/TrashedBanner';
import { useTabTitle } from '../lib/tabs';
import { toast } from '../lib/toast';
import { useTRPC, type IssueDetail, type RouterInputs } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';
import { IssuePhoneView } from './IssuePhoneView';

export type IssuePatch = RouterInputs['issue']['update']['patch'];

export function IssueDetailPage() {
  const trpc = useTRPC();
  const { ref = '' } = useParams();
  const { data: issue, isPending, error } = useQuery(trpc.issue.get.queryOptions({ ref }));

  if (isPending) return <Loading className="p-6" />;
  if (error) {
    return (
      <div className="p-6 text-sm">
        <p className="text-destructive">{error.message}</p>
        <Link to="/" className="text-primary hover:underline">
          Back to all issues
        </Link>
      </div>
    );
  }
  // Keyed by id so switching issues resets the uncontrolled title/description fields.
  return <IssueView key={issue.id} issue={issue} />;
}

function IssueView({ issue }: { issue: IssueDetail }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const isPhone = useIsPhone();
  const [comment, setComment] = useState('');
  const [remindOpen, setRemindOpen] = useState(false);
  // "Remind me…" opens its popover once the "…" menu has closed (see `ReminderControl`).
  const remindNext = useRef(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const linkNext = useRef(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const teamNext = useRef(false);
  const openLink = useCallback(() => setLinkOpen(true), []);
  useAddLinkHotkey(openLink, !issue.deletedAt);
  useTabTitle(`${issue.identifier} ${issue.title}`);

  // Milestone progress counts issues, so any issue change can move it.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
    ]);
  const update = useMutation(trpc.issue.update.mutationOptions({ onSuccess: refresh }));
  // Deleting moves the issue to the trash and stays here: the page turns into the trashed view,
  // whose Restore is the undo. So no confirmation.
  const remove = useMutation(
    trpc.issue.delete.mutationOptions({
      onSuccess: () =>
        Promise.all([refresh(), queryClient.invalidateQueries(trpc.inbox.pathFilter())]),
    }),
  );
  const trashed = !!issue.deletedAt;
  const addComment = useMutation(
    trpc.issue.addComment.mutationOptions({
      onSuccess: () => {
        setComment('');
        return refresh();
      },
    }),
  );

  const patch = (p: IssuePatch) => update.mutate({ ref: issue.id, patch: p });
  const onDelete = () => remove.mutate({ ref: issue.id });

  // A move gives the issue a new identifier. The old one still resolves, but the address bar (and
  // a copied link) should show the new one, so a URL naming the old one is replaced.
  const { ref = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const moveToTeam = (teamId: string) =>
    update.mutate(
      { ref: issue.id, patch: { teamId } },
      {
        onSuccess: (moved) => {
          toast.success(`Moved to ${moved.team.name}`, { description: `Now ${moved.identifier}` });
          // The inbox rows show identifiers, and its split view finds the previewed row by one.
          void queryClient.invalidateQueries(trpc.inbox.pathFilter());
          if (ref.toUpperCase() !== issue.identifier) return;
          queryClient.setQueryData(trpc.issue.get.queryKey({ ref: moved.identifier }), moved);
          navigate(location.pathname.replace(ref, moved.identifier), { replace: true });
        },
      },
    );

  if (isPhone) {
    return (
      <IssuePhoneView
        issue={issue}
        patch={patch}
        onDelete={onDelete}
        onMoveToTeam={moveToTeam}
        onComment={(body) => addComment.mutateAsync({ ref: issue.id, body })}
        commenting={addComment.isPending}
      />
    );
  }

  return (
    // A container, so the properties drop below the content when the page is narrow (the inbox's
    // preview pane) rather than squeezing it.
    <div className="@container mx-auto max-w-5xl px-6 py-5">
      {trashed && <TrashedBanner issue={issue} className="mb-4" />}
      {/* In the trash it can be read but not edited (the server would refuse anyway). */}
      <div
        inert={trashed}
        className={cn('grid grid-cols-1 gap-8 @2xl:grid-cols-[1fr_15rem]', trashed && 'opacity-60')}
      >
        <div className="min-w-0">
          <div className="mb-2 flex h-6 items-center gap-2 text-xs text-muted-foreground">
            <Link to="/" className="hover:text-foreground">
              Issues
            </Link>
            <span>/</span>
            <span className="font-mono">{issue.identifier}</span>
            {!trashed && (
              <div className="relative ml-auto flex items-center gap-1">
                <ReminderControl issue={issue} open={remindOpen} onOpenChange={setRemindOpen} />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="Issue actions">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="min-w-48"
                    onCloseAutoFocus={(e) => {
                      if (linkNext.current) {
                        e.preventDefault();
                        linkNext.current = false;
                        setLinkOpen(true);
                      }
                      if (teamNext.current) {
                        e.preventDefault();
                        teamNext.current = false;
                        setTeamOpen(true);
                      }
                      if (!remindNext.current) return;
                      e.preventDefault();
                      remindNext.current = false;
                      setRemindOpen(true);
                    }}
                  >
                    <DropdownMenuItem onSelect={() => (linkNext.current = true)}>
                      <Link2 /> Add link…
                      <AddLinkShortcut />
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => (remindNext.current = true)}>
                      <AlarmClock /> {issue.reminder ? 'Reschedule reminder' : 'Remind me…'}
                      <RemindMeShortcut />
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => (teamNext.current = true)}>
                      <Users /> Move to team…
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                      <Trash2 /> Delete issue
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <MoveToTeamPicker
                  teamId={issue.teamId}
                  open={teamOpen}
                  onOpenChange={setTeamOpen}
                  onChange={moveToTeam}
                />
              </div>
            )}
          </div>

          <InlineInput
            defaultValue={issue.title}
            onBlur={(e) => {
              const title = e.target.value.trim();
              if (title && title !== issue.title) patch({ title });
            }}
            className="text-xl font-semibold tracking-tight md:text-xl"
          />

          <InlineMarkdownEditor
            defaultValue={issue.description ?? ''}
            onBlur={(value) =>
              value !== (issue.description ?? '') && patch({ description: value || null })
            }
            placeholder="Add a description…"
            rows={10}
            className="mt-3 rounded-md text-sm leading-relaxed focus-within:bg-panel"
          />

          {issue.children.length > 0 && (
            <div className="mt-5">
              <h2 className="mb-1.5 text-xs font-medium text-muted-foreground">Sub-issues</h2>
              {issue.children.map((c) => (
                <Link
                  key={c.id}
                  to={`/issue/${c.identifier}`}
                  className="flex h-8 items-center gap-2 rounded-md px-2 hover:bg-accent"
                >
                  <StatusIcon type={c.state.type} />
                  <span className="font-mono text-xs text-muted-foreground">{c.identifier}</span>
                  {c.title}
                </Link>
              ))}
            </div>
          )}

          <IssueResources issue={issue} onAdd={openLink} />
          <LinkDialog issue={issue} open={linkOpen} onOpenChange={setLinkOpen} />

          <div className="mt-6 border-t border-border pt-3">
            <h2 className="mb-3 text-xs font-medium text-muted-foreground">Activity</h2>
            <IssueActivity issue={issue} />
            {!trashed && (
              <>
                <MarkdownEditor
                  value={comment}
                  onChange={setComment}
                  placeholder="Leave a comment…"
                  rows={3}
                />
                <Button
                  onClick={() => addComment.mutate({ ref: issue.id, body: comment })}
                  disabled={!comment.trim() || addComment.isPending}
                  className="mt-2"
                >
                  Comment
                </Button>
              </>
            )}
          </div>
        </div>

        <aside data-properties className="flex flex-col gap-3 self-start text-sm">
          <Field label="Status">
            <StatusPicker
              teamId={issue.teamId}
              stateId={issue.stateId}
              state={issue.state}
              onChange={(stateId) => patch({ stateId })}
            />
          </Field>

          <Field label="Priority">
            <PriorityPicker value={issue.priority} onChange={(priority) => patch({ priority })} />
          </Field>

          <Field label="Due date">
            <div className="flex gap-2">
              <Input
                type="date"
                autoComplete="off"
                value={issue.dueDate ?? ''}
                onChange={(e) =>
                  // A time only means something alongside a date.
                  patch(
                    e.target.value ? { dueDate: e.target.value } : { dueDate: null, dueTime: null },
                  )
                }
                className="min-w-0 flex-1"
              />
              {issue.dueDate && (
                <TimeInput
                  value={issue.dueTime ?? ''}
                  onChange={(dueTime) => patch({ dueTime: dueTime || null })}
                  className="shrink-0"
                />
              )}
            </div>
          </Field>

          <Field label="Project">
            {/* The field opens the picker; the arrow (shown on hover/focus) opens the project. */}
            <div className="group/project flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <ProjectPicker
                  projectId={issue.projectId ?? ''}
                  project={issue.project}
                  onChange={(projectId) => patch({ projectId: projectId || null })}
                />
              </div>
              {issue.projectId && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      asChild
                      variant="ghost"
                      size="icon-sm"
                      className="shrink-0 opacity-0 transition-opacity group-hover/project:opacity-100 group-focus-within/project:opacity-100 focus-visible:opacity-100"
                    >
                      <Link to={`/project/${issue.projectId}`} aria-label="Open project">
                        <ChevronRight />
                      </Link>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Open project</TooltipContent>
                </Tooltip>
              )}
            </div>
          </Field>

          {issue.projectId && (
            <Field label="Milestone">
              <MilestonePicker
                // Keyed so moving the issue to another project drops the old project's list.
                key={issue.projectId}
                projectId={issue.projectId}
                milestoneId={issue.milestoneId ?? ''}
                milestone={issue.milestone}
                onChange={(milestoneId) => patch({ milestoneId: milestoneId || null })}
              />
            </Field>
          )}

          <Field label="Labels">
            <LabelsField
              scope={{ teamId: issue.teamId }}
              labels={issue.labels}
              onChange={(labels) => patch({ labels })}
            />
          </Field>

          {issue.links.length > 0 && (
            <Field label="Linked from">
              {issue.links.map((l) => (
                <div key={l.id} className="flex items-center gap-1.5 text-xs">
                  <Badge variant="outline" className="rounded-sm border-none bg-raised font-mono">
                    {l.source.split(':')[0]}
                  </Badge>
                  {l.url && (
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-w-0 items-center gap-1 text-primary hover:underline"
                    >
                      <span className="truncate">{l.url}</span>
                      <ExternalLink size={11} className="shrink-0" />
                    </a>
                  )}
                </div>
              ))}
            </Field>
          )}

          {!trashed && (
            <Button
              variant="destructive"
              onClick={onDelete}
              disabled={remove.isPending}
              className="mt-4"
            >
              <Trash2 /> Delete issue
            </Button>
          )}
        </aside>
      </div>
    </div>
  );
}
