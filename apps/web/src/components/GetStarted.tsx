import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUp, Box, Check, Plug, UserPlus, UserRound, X, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useRole, useSession } from '../lib/auth';
import { getStarted } from '../lib/getStarted';
import { useTRPC } from '../lib/trpc';
import { workspaceSlug } from '../lib/workspace';
import { CreateProjectDialog } from './CreateProjectDialog';

/** A workspace with nothing in it yet, after Linear's: type the first issue, or pick a first step. */
export function Welcome() {
  const name = useSession()?.workspaces.find((w) => w.slug === workspaceSlug)?.name;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-8 px-4 pt-[14vh] pb-10">
      <h2 className="text-center text-2xl font-semibold tracking-tight">
        Welcome to {name ?? 'Tasker'}
      </h2>
      <FirstIssue />
      <GetStarted />
    </div>
  );
}

function FirstIssue() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  // Named, or the workspace's triage would take it if that is on, and this page wouldn't show it.
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const [title, setTitle] = useState('');
  const create = useMutation(
    trpc.issue.create.mutationOptions({
      meta: { errorToast: "Couldn't create the issue" },
      onSuccess: () => {
        // The list takes this page's place; the first steps stay above it.
        getStarted.keep();
        setTitle('');
        return queryClient.invalidateQueries(trpc.issue.pathFilter());
      },
    }),
  );
  const ready = !!teams && !!title.trim() && !create.isPending;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) create.mutate({ title, teamKey: teams[0]?.key });
  };
  return (
    <form
      onSubmit={submit}
      className="flex items-center gap-2 rounded-lg border border-input p-2 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50"
    >
      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="What needs doing first?"
        aria-label="First issue"
        enterKeyHint="send"
        className="border-none bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <Button type="submit" size="icon" aria-label="Create issue" disabled={!ready}>
        <ArrowUp />
      </Button>
    </form>
  );
}

/** The first steps, until dismissed. A step that is done says so. */
export function GetStarted({ onDismiss }: { onDismiss?: () => void }) {
  const trpc = useTRPC();
  const { isAdmin } = useRole();
  const session = useSession();
  const { data: projects } = useQuery(trpc.project.list.queryOptions());
  const { data: assignees } = useQuery(trpc.assignee.list.queryOptions());
  const [creatingProject, setCreatingProject] = useState(false);
  const people = assignees?.filter((a) => a.kind === 'person').length ?? 0;

  return (
    <section aria-labelledby="get-started" className="@container">
      <div className="mb-2 flex h-6 items-center justify-between">
        <h3 id="get-started" className="text-sm text-muted-foreground">
          Get started
        </h3>
        {onDismiss && (
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={onDismiss}>
            <X />
          </Button>
        )}
      </div>
      <div className="grid gap-2 @lg:grid-cols-3">
        <Step
          icon={Box}
          title="Create a project"
          done={!!projects?.length}
          onClick={() => setCreatingProject(true)}
        >
          Group issues that lead to one result
        </Step>
        {isAdmin && session?.authEnabled ? (
          <Step icon={UserPlus} title="Invite your team" done={people > 1} to="/settings/workspace">
            Send each person a link to join
          </Step>
        ) : (
          <Step icon={UserRound} title="Set up your profile" to="/settings">
            Add your name and a picture
          </Step>
        )}
        <Step icon={Plug} title="Connect your apps" to="/settings/connections">
          Let Claude and your calendar see your issues
        </Step>
      </div>
      {creatingProject && <CreateProjectDialog onClose={() => setCreatingProject(false)} />}
    </section>
  );
}

function Step({
  icon: Icon,
  title,
  done,
  children,
  to,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  done?: boolean;
  children: ReactNode;
} & ({ to: string; onClick?: never } | { to?: never; onClick: () => void })) {
  const content = (
    <>
      <span className="mt-[3px] @lg:mt-0">
        {done ? <Check aria-label="Done" /> : <Icon aria-hidden />}
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="font-normal text-muted-foreground">{children}</span>
      </span>
    </>
  );
  const className =
    'h-auto w-full items-start justify-start gap-3 p-3 text-left whitespace-normal @lg:flex-col @lg:gap-5';
  return to !== undefined ? (
    <Button variant="outline" className={className} asChild>
      <Link to={to}>{content}</Link>
    </Button>
  ) : (
    <Button variant="outline" className={className} onClick={onClick}>
      {content}
    </Button>
  );
}
