import { cn } from 'cn';
import {
  AlarmClock,
  Bell,
  BellOff,
  ArrowUp,
  Box,
  Copy,
  ExternalLink,
  Flag,
  Link2,
  MoreHorizontal,
  ImagePlus,
  Share,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { MarkdownEditor, type MarkdownEditorHandle } from '@/components/ui/markdown-editor';
import { MarkdownToolbar } from '../components/MarkdownToolbar';
import { DateChip, TimeChip } from '../components/Chip';
import { FuzzyDateChip } from '../components/FuzzyDateFields';
import { ISSUE_TARGET_RESOLUTIONS } from '../components/FuzzyDatePicker';
import { StatusIcon } from '../components/Icons';
import { IssueActivity } from '../components/IssueActivity';
import { todayISO } from '../lib/dates';
import { isPastDue } from '../lib/issueOrder';
import { useSubscription } from '../components/SubscribeControl';
import { InlineMarkdownEditor, SavedInput } from '../components/InlineField';
import {
  IssueRelations,
  openRelationDialog,
  RELATION_KINDS,
  type RelationKind,
} from '../components/IssueRelations';
import { IssueResources, LinkDialog } from '../components/IssueResources';
import {
  MilestonePicker,
  MoveToTeamPicker,
  AssigneePicker,
  PriorityPicker,
  ProjectPicker,
  StatusPicker,
} from '../components/IssuePickers';
import { LabelsChip } from '../components/Labels';
import { PhoneHeader, RoundButton } from '../components/PhoneHeader';
import { ReminderChip, ReminderPhoneModal } from '../components/Reminders';
import { TrashedBanner } from '../components/TrashedBanner';
import { TriageBanner } from '../components/Triage';
import { agentPanel } from '../lib/agentPanel';
import { useAgentOffered } from '../lib/sidebar';
import { useActiveEditor } from '../lib/markdown/activeEditor';
import type { IssueDetail } from '../lib/trpc';
import { useFocusedTextField } from '../lib/useFocusedTextField';
import { useVisualViewport } from '../lib/useViewport';
import type { IssuePatch } from './IssueDetailPage';

/**
 * The issue page on a phone: a back button and a "…" menu on top, the
 * identifier and a big title, the properties as chips in one rounded panel, the description, the
 * activity as a timeline, and a floating comment composer in place of the bottom tab bar (which
 * hides itself on this route).
 */
export function IssuePhoneView({
  issue,
  patch,
  saveDescription,
  onDelete,
  onMoveToTeam,
  onComment,
  commenting,
}: {
  issue: IssueDetail;
  patch: (p: IssuePatch) => void;
  saveDescription: (value: string, base?: string) => Promise<unknown>;
  onDelete: () => void;
  onMoveToTeam: (teamId: string) => void;
  onComment: (body: string) => Promise<unknown>;
  commenting: boolean;
}) {
  const trashed = !!issue.deletedAt;
  const [remindOpen, setRemindOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  return (
    <div className="pb-8">
      <PhoneHeader fallback="/">
        <IssueMenu
          issue={issue}
          onRemind={trashed ? undefined : () => setRemindOpen(true)}
          onAddLink={trashed ? undefined : () => setLinkOpen(true)}
          onMoveToTeam={trashed ? undefined : () => setTeamOpen(true)}
          onMarkAs={
            trashed ? undefined : (kind) => openRelationDialog(issue, kind, { announce: false })
          }
          onDelete={trashed ? undefined : onDelete}
        />
      </PhoneHeader>
      <MoveToTeamPicker
        teamId={issue.teamId}
        open={teamOpen}
        onOpenChange={setTeamOpen}
        onChange={onMoveToTeam}
      />
      <DialogPrimitive.Root open={remindOpen} onOpenChange={setRemindOpen}>
        {remindOpen && <ReminderPhoneModal issue={issue} onDone={() => setRemindOpen(false)} />}
      </DialogPrimitive.Root>
      <LinkDialog issue={issue} open={linkOpen} onOpenChange={setLinkOpen} />

      {trashed && <TrashedBanner issue={issue} className="mx-4 mt-2 rounded-2xl" />}
      {!trashed && issue.state.type === 'triage' && (
        <TriageBanner issue={issue} keys={false} className="mx-4 mt-2 rounded-2xl" />
      )}
      {/* In the trash it can be read but not edited (the server would refuse anyway). */}
      <div inert={trashed} className={cn(trashed && 'opacity-60')}>
        <div className="px-4">
          <div className="mt-1 font-mono text-sm text-muted-foreground">{issue.identifier}</div>
          <SavedInput
            value={issue.title}
            onSave={(title) => patch({ title })}
            enterKeyHint="done"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="mt-1 text-2xl font-semibold tracking-tight desk:text-2xl"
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
          <AssigneePicker
            variant="chip"
            assignee={issue.assignee}
            onChange={(assignee) => patch({ assignee })}
          />
          <DateChip
            variant="secondary"
            overdue={isPastDue(issue, todayISO())}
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
          <FuzzyDateChip
            variant="secondary"
            label="Target date"
            resolutions={ISSUE_TARGET_RESOLUTIONS}
            value={issue.targetDate}
            onChange={(targetDate) => patch({ targetDate })}
          />
          <LabelsChip
            scope={{ teamId: issue.teamId }}
            labels={issue.labels}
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
          <ReminderChip issue={issue} onOpen={() => setRemindOpen(true)} />
        </div>

        <div className="px-4">
          <InlineMarkdownEditor
            defaultValue={issue.description ?? ''}
            onSave={saveDescription}
            placeholder="Add description…"
            rows={3}
            images
            toolbar="floating"
            // Grows with its content, like a document, instead of scrolling inside the page.
            autoGrow
            className="mt-4 resize-none text-base leading-relaxed desk:text-base"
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
                  <span className="shrink-0 font-mono text-sm text-muted-foreground">
                    {c.identifier}
                  </span>
                  <span className="min-w-0 truncate">{c.title}</span>
                </Link>
              ))}
            </div>
          )}

          {Object.values(issue.relations).some((g) => g.length > 0) && (
            <div className="mt-5 flex flex-col gap-4">
              <IssueRelations issue={issue} phone />
            </div>
          )}

          <IssueResources issue={issue} onAdd={() => setLinkOpen(true)} phone />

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

/**
 * The "…" menu: share and copy, then the actions, then delete. Items that open
 * a modal (add link, remind me, move to team, mark as) open it once the menu has closed: opened earlier,
 * the menu's focus return would dismiss it at once.
 */
function IssueMenu({
  issue,
  onRemind,
  onAddLink,
  onMoveToTeam,
  onMarkAs,
  onDelete,
}: {
  issue: IssueDetail;
  onRemind?: () => void;
  onAddLink?: () => void;
  onMoveToTeam?: () => void;
  onMarkAs?: (kind: RelationKind) => void;
  onDelete?: () => void;
}) {
  const { subscribed, toggle } = useSubscription(issue);
  const navigate = useNavigate();
  const copy = (text: string) => navigator.clipboard?.writeText(text).catch(() => {});
  const share = () =>
    navigator
      .share({ title: `${issue.identifier} ${issue.title}`, url: window.location.href })
      // Dismissing the share sheet rejects too; there is nothing to report.
      .catch(() => {});
  const next = useRef<(() => void) | undefined>(undefined);
  const later = (open?: () => void) => () => (next.current = open);
  const canShare = typeof navigator.share === 'function';
  const agentOffered = useAgentOffered();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <RoundButton aria-label="More actions">
          <MoreHorizontal />
        </RoundButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-48"
        onCloseAutoFocus={(e) => {
          const open = next.current;
          if (!open) return;
          e.preventDefault();
          next.current = undefined;
          open();
        }}
      >
        {canShare && (
          <DropdownMenuItem onSelect={share}>
            <Share /> Share…
          </DropdownMenuItem>
        )}
        {agentOffered && (
          <DropdownMenuItem onSelect={later(agentPanel.open)}>
            <Sparkles /> Ask agent
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => copy(issue.identifier)}>
          <Copy /> Copy ID
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => copy(window.location.href)}>
          <Link2 /> Copy link
        </DropdownMenuItem>
        {onAddLink && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={later(onAddLink)}>
              <Link2 /> Add link…
            </DropdownMenuItem>
          </>
        )}
        {onRemind && (
          <DropdownMenuItem onSelect={later(onRemind)}>
            <AlarmClock /> {issue.reminder ? 'Reschedule reminder' : 'Remind me…'}
          </DropdownMenuItem>
        )}
        {!issue.deletedAt && (
          <DropdownMenuItem onSelect={toggle}>
            {subscribed ? <BellOff /> : <Bell />} {subscribed ? 'Unsubscribe' : 'Subscribe'}
          </DropdownMenuItem>
        )}
        {onMoveToTeam && (
          <DropdownMenuItem onSelect={later(onMoveToTeam)}>
            <Users /> Move to team…
          </DropdownMenuItem>
        )}
        {onMarkAs && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Flag /> Mark as
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-44">
              {RELATION_KINDS.map(({ kind, label, Icon }) => (
                <DropdownMenuItem key={kind} onSelect={later(() => onMarkAs(kind))}>
                  <Icon /> {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {issue.projectId && (
          <DropdownMenuItem onSelect={() => navigate(`/project/${issue.projectId}`)}>
            <Box /> Open project
          </DropdownMenuItem>
        )}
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

/**
 * Floats at the bottom. Positioned against the visual viewport, so it rides just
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
  const [uploading, setUploading] = useState(false);
  const editorRef = useRef<MarkdownEditorHandle>(null);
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
    if (!body.trim() || pending || uploading) return;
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
        'fixed inset-x-4 z-40 mx-auto flex max-w-[420px] items-end gap-1 rounded-3xl border border-border bg-background/70 p-1.5 shadow-lg backdrop-blur-xl backdrop-saturate-150 transition-[translate,opacity] duration-200 desk:hidden print:hidden',
        away && 'pointer-events-none translate-y-4 opacity-0',
      )}
    >
      {formatting && (
        <MarkdownToolbar editor={formatting} className="absolute inset-x-0 bottom-full mb-2" />
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Add image"
        // Doesn't take focus from the comment, so the image goes to the cursor.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editorRef.current?.pickImages()}
        className="size-10 shrink-0 rounded-full text-muted-foreground [&_svg:not([class*='size-'])]:size-5"
      >
        <ImagePlus />
      </Button>
      <MarkdownEditor
        ref={editorRef}
        mentionPeople
        images
        onUploading={setUploading}
        value={body}
        onChange={setBody}
        placeholder="Comment"
        aria-label="Comment"
        autoGrow
        toolbar="inline"
        className="max-h-40 min-h-10 min-w-0 flex-1 overflow-y-auto border-none bg-transparent px-0 py-2 text-base shadow-none focus-within:ring-0 desk:text-base dark:bg-transparent"
      />
      <Button
        type="submit"
        size="icon"
        disabled={!body.trim() || pending || uploading}
        aria-label={pending ? 'Sending…' : 'Send comment'}
        className="size-10 shrink-0 rounded-full [&_svg:not([class*='size-'])]:size-5"
      >
        <ArrowUp />
      </Button>
    </form>
  );
}
