import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  ChevronRight,
  ExternalLink,
  Flag,
  ImagePlus,
  Link2,
  MoreHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import { cn } from 'cn';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MarkdownEditorHandle } from '@/components/ui/markdown-editor';
import { Link, useMatch, useNavigate, useParams } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MarkdownEditor } from '@/components/ui/markdown-editor';
import { FavoriteButton } from '../components/FavoriteButton';
import { Field } from '../components/Field';
import {
  IssueRelations,
  openRelationDialog,
  RELATION_KINDS,
  type RelationKind,
} from '../components/IssueRelations';
import { FuzzyDateField } from '../components/FuzzyDateFields';
import { ISSUE_TARGET_RESOLUTIONS } from '../components/FuzzyDatePicker';
import { IssueActivity } from '../components/IssueActivity';
import { AddImageButton } from '../components/IssueImage';
import { SubscribeControl } from '../components/SubscribeControl';
import { SubIssues } from '../components/SubIssues';
import { InlineMarkdownEditor, SavedInput } from '../components/InlineField';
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
  AssigneePicker,
  PriorityPicker,
  ProjectPicker,
  StatusPicker,
} from '../components/IssuePickers';
import { TimeInput } from '../components/TimeInput';
import { ShortcutKeys } from '../components/ShortcutKeys';
import { TrashedBanner, useTrashActions } from '../components/TrashedBanner';
import { TriageBanner } from '../components/Triage';
import { recordRecentIssue } from '../lib/recentIssues';
import { useTabTitle } from '../lib/tabs';
import { todayISO } from '../lib/dates';
import { isPastDue } from '../lib/issueOrder';
import { isGone } from '../lib/liveQueries';
import { useTRPC, type IssueDetail, type RouterInputs } from '../lib/trpc';
import { useMoveToTeam } from '../lib/useMoveToTeam';
import { isSubmitChord, SHORTCUTS } from '../lib/shortcuts';
import { useIssueShortcuts } from '../lib/useIssueShortcuts';
import { useShortcut } from '../lib/useShortcut';
import { useIsPhone } from '../lib/useViewport';
import { IssuePhoneView } from './IssuePhoneView';

export type IssuePatch = RouterInputs['issue']['update']['patch'];

export function IssueDetailPage() {
  const trpc = useTRPC();
  const { ref = '' } = useParams();
  const { data: issue, isPending, error } = useQuery(trpc.issue.get.queryOptions({ ref }));
  const issueId = issue && !issue.deletedAt ? issue.id : null;
  useEffect(() => {
    if (issueId) recordRecentIssue(issueId);
  }, [issueId]);

  if (isPending) return <Loading className="p-6" />;
  if (!issue || isGone(error)) {
    return (
      <div className="p-6 text-sm">
        <p className="text-destructive">{error?.message}</p>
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
  const relationNext = useRef<RelationKind | null>(null);
  const openLink = useCallback(() => setLinkOpen(true), []);
  useAddLinkHotkey(openLink, !issue.deletedAt && !isPhone);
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
  const pastDue = isPastDue(issue, todayISO());
  const addComment = useMutation(
    trpc.issue.addComment.mutationOptions({
      onSuccess: () => {
        setComment('');
        return refresh();
      },
    }),
  );

  const patch = (p: IssuePatch) => update.mutate({ ref: issue.id, patch: p });
  const saveDescription = (value: string, descriptionBase?: string) =>
    update.mutateAsync({ ref: issue.id, patch: { description: value || null, descriptionBase } });
  const onDelete = () => remove.mutate({ ref: issue.id });

  const move = useMoveToTeam();
  const moveToTeam = (teamId: string) => move(issue, teamId);

  // Issue shortcuts. Desktop only, and none while it is in the trash but Restore (#).
  const keys = !isPhone && !trashed;
  const [picker, setPicker] = useState<
    'status' | 'priority' | 'assignee' | 'labels' | 'project' | 'milestone'
  >();
  const pickerProps = (kind: NonNullable<typeof picker>) => ({
    open: picker === kind,
    onOpenChange: (open: boolean) => setPicker(open ? kind : undefined),
  });
  const titleRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<MarkdownEditorHandle>(null);
  const commentRef = useRef<MarkdownEditorHandle>(null);
  const [uploading, setUploading] = useState(false);
  const dueRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { restore } = useTrashActions();
  // Esc goes back only on the issue's own page; in the inbox's preview it closes the preview.
  const ownPage = !!useMatch('/issue/:ref');
  const on = { enabled: keys };
  useIssueShortcuts(keys ? issue : null, { onPage: true });
  useShortcut(SHORTCUTS.changeStatus, () => setPicker('status'), on);
  useShortcut(SHORTCUTS.changePriority, () => setPicker('priority'), on);
  useShortcut(SHORTCUTS.assign, () => setPicker('assignee'), on);
  useShortcut(SHORTCUTS.changeLabels, () => setPicker('labels'), on);
  useShortcut(SHORTCUTS.addToProject, () => setPicker('project'), on);
  useShortcut(SHORTCUTS.addToMilestone, () => issue.projectId && setPicker('milestone'), on);
  useShortcut(SHORTCUTS.moveToTeam, () => setTeamOpen(true), on);
  useShortcut(SHORTCUTS.rename, () => titleRef.current?.select(), on);
  useShortcut(SHORTCUTS.focusDescription, () => descriptionRef.current?.focus(), on);
  useShortcut(SHORTCUTS.commentOnIssue, () => commentRef.current?.focus(), on);
  useShortcut(
    SHORTCUTS.setDueDate,
    () => {
      const input = dueRef.current;
      if (!input) return;
      input.focus();
      try {
        input.showPicker();
      } catch {
        // Not supported, or not allowed here: the focused field still takes typing.
      }
    },
    on,
  );
  useShortcut(
    SHORTCUTS.openParent,
    () => issue.parent && navigate(`/issue/${issue.parent.identifier}`),
    on,
  );
  useShortcut(
    SHORTCUTS.openSubIssue,
    () => issue.children[0] && navigate(`/issue/${issue.children[0].identifier}`),
    on,
  );
  useShortcut(SHORTCUTS.restoreIssue, () => void restore(issue.id), {
    enabled: !isPhone && trashed,
  });
  useShortcut(
    SHORTCUTS.back,
    // A tab's first page has nowhere to go back to: the list.
    () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/')),
    { enabled: !isPhone && ownPage },
  );
  const sendComment = () => {
    if (comment.trim() && !addComment.isPending && !uploading)
      addComment.mutate({ ref: issue.id, body: comment });
  };

  if (isPhone) {
    return (
      <IssuePhoneView
        issue={issue}
        patch={patch}
        saveDescription={saveDescription}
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
      {!trashed && issue.state.type === 'triage' && (
        <TriageBanner issue={issue} keys={keys && ownPage} className="mb-4" />
      )}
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
            {!trashed && <FavoriteButton kind="issue" id={issue.id} />}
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
                      if (relationNext.current) {
                        e.preventDefault();
                        openRelationDialog(issue, relationNext.current, { announce: false });
                        relationNext.current = null;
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
                    <DropdownMenuItem onSelect={() => descriptionRef.current?.pickImages()}>
                      <ImagePlus /> Add image…
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => (remindNext.current = true)}>
                      <AlarmClock /> {issue.reminder ? 'Reschedule reminder' : 'Remind me…'}
                      <RemindMeShortcut />
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => (teamNext.current = true)}>
                      <Users /> Move to team…
                      <ShortcutKeys shortcut={SHORTCUTS.moveToTeam} />
                    </DropdownMenuItem>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <Flag /> Mark as
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="min-w-48">
                        {RELATION_KINDS.map(({ kind, label, Icon, shortcut }) => (
                          <DropdownMenuItem
                            key={kind}
                            onSelect={() => (relationNext.current = kind)}
                          >
                            <Icon /> {label}
                            <ShortcutKeys shortcut={shortcut} />
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                      <Trash2 /> Delete issue
                      <ShortcutKeys shortcut={SHORTCUTS.deleteIssue} />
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

          <SavedInput
            ref={titleRef}
            value={issue.title}
            onSave={(title) => patch({ title })}
            className="text-xl font-semibold tracking-tight desk:text-xl"
          />

          {issue.parent && (
            <Link
              to={`/issue/${issue.parent.identifier}`}
              className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              Sub-issue of
              <span className="font-mono">{issue.parent.identifier}</span>
              <span className="truncate">{issue.parent.title}</span>
            </Link>
          )}

          <InlineMarkdownEditor
            ref={descriptionRef}
            defaultValue={issue.description ?? ''}
            onSave={saveDescription}
            placeholder="Add a description…"
            images
            rows={10}
            className="mt-3 rounded-md text-sm leading-relaxed focus-within:bg-panel"
          />

          {!trashed && <SubIssues issue={issue} />}

          <IssueResources issue={issue} onAdd={openLink} />
          <LinkDialog issue={issue} open={linkOpen} onOpenChange={setLinkOpen} />

          <div className="mt-6 border-t border-border pt-3">
            <div className="mb-3 flex h-6 items-center justify-between">
              <h2 className="text-xs font-medium text-muted-foreground">Activity</h2>
              {!trashed && <SubscribeControl issue={issue} keys={keys} />}
            </div>
            <IssueActivity issue={issue} />
            {!trashed && (
              <>
                <MarkdownEditor
                  ref={commentRef}
                  value={comment}
                  onChange={setComment}
                  onKeyDown={(e) => {
                    if (!isSubmitChord(e)) return;
                    e.preventDefault();
                    sendComment();
                  }}
                  placeholder="Leave a comment…"
                  mentionPeople
                  images
                  onUploading={setUploading}
                  rows={3}
                />
                <div className="mt-2 flex items-center gap-1">
                  <Button
                    onClick={sendComment}
                    disabled={!comment.trim() || addComment.isPending || uploading}
                  >
                    Comment
                  </Button>
                  <AddImageButton onClick={() => commentRef.current?.pickImages()} />
                </div>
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
              {...pickerProps('status')}
            />
          </Field>

          <Field label="Priority">
            <PriorityPicker
              value={issue.priority}
              onChange={(priority) => patch({ priority })}
              {...pickerProps('priority')}
            />
          </Field>

          <Field label="Assignee">
            <AssigneePicker
              assignee={issue.assignee}
              onChange={(assignee) => patch({ assignee })}
              {...pickerProps('assignee')}
            />
          </Field>

          <Field label="Due date" alert={pastDue && 'Overdue'}>
            {/* The time goes under the date where both don't fit without cutting off the year. */}
            <div className="flex flex-wrap gap-2">
              <Input
                ref={dueRef}
                type="date"
                aria-label={pastDue ? 'Due date (overdue)' : 'Due date'}
                autoComplete="off"
                value={issue.dueDate ?? ''}
                onChange={(e) =>
                  // A time only means something alongside a date.
                  patch(
                    e.target.value ? { dueDate: e.target.value } : { dueDate: null, dueTime: null },
                  )
                }
                // The variable, not `text-destructive`: that is reverse video in one-color Console,
                // which would hide the native calendar button.
                className={cn('min-w-36 flex-1', pastDue && 'text-(--destructive)')}
              />
              {issue.dueDate && (
                <TimeInput
                  value={issue.dueTime ?? ''}
                  onChange={(dueTime) => patch({ dueTime: dueTime || null })}
                  className="min-w-32 flex-1"
                />
              )}
            </div>
          </Field>

          <Field label="Target date">
            <FuzzyDateField
              label="Target date"
              placeholder="Month, quarter, year…"
              target
              resolutions={ISSUE_TARGET_RESOLUTIONS}
              value={issue.targetDate}
              onChange={(targetDate) => patch({ targetDate })}
            />
          </Field>

          <Field label="Project">
            {/* The field opens the picker; the arrow (shown on hover/focus) opens the project. */}
            <div className="group/project flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <ProjectPicker
                  projectId={issue.projectId ?? ''}
                  project={issue.project}
                  onChange={(projectId) => patch({ projectId: projectId || null })}
                  {...pickerProps('project')}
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
                {...pickerProps('milestone')}
              />
            </Field>
          )}

          <Field label="Labels">
            <LabelsField
              scope={{ teamId: issue.teamId }}
              labels={issue.labels}
              onChange={(labels) => patch({ labels })}
              {...pickerProps('labels')}
            />
          </Field>

          <IssueRelations issue={issue} />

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
