import { useMutation } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
import { suggestTeamKey } from '../components/CreateTeamDialog';
import { LabeledInput } from '../components/LoginPage';
import { useSession } from '../lib/auth';
import { useTRPC } from '../lib/trpc';
import { openWorkspace } from '../lib/workspace';
import { suggestSlug, validSlug } from '../lib/workspacePath';

/** A page that stands alone, without the app's sidebar: a centered column under a slim top row. */
export function StandalonePage({
  title,
  hint,
  back,
  children,
}: {
  title: string;
  hint: ReactNode;
  back?: ReactNode;
  children: ReactNode;
}) {
  const email = useSession()?.email;
  // There are no app tabs here to name the browser's own.
  useEffect(() => {
    document.title = `${title} · Tasker`;
    return () => {
      document.title = 'Tasker';
    };
  }, [title]);
  return (
    <div className="flex h-full flex-col overflow-y-auto bg-background">
      <header className="flex shrink-0 items-start justify-between gap-4 px-4 pt-[calc(1rem+env(safe-area-inset-top))]">
        <div>{back}</div>
        {email && (
          <p className="min-w-0 text-right text-xs text-muted-foreground">
            Signed in as
            <span className="block truncate text-sm text-foreground">{email}</span>
          </p>
        )}
      </header>
      <main className="m-auto w-full max-w-sm px-4 py-8">
        <h1 className="mb-1 text-center text-xl font-semibold tracking-tight">{title}</h1>
        <p className="mb-6 text-center text-sm text-muted-foreground">{hint}</p>
        {children}
      </main>
    </div>
  );
}

/** The first team's identifier, made from the name; it can be changed in the team's settings. */
const teamKeyFor = (name: string, slug: string) =>
  suggestTeamKey(name) || suggestTeamKey(slug) || 'TSK';

/**
 * `/new-workspace`, inside a workspace (so the person keeps the name and picture they have there) or
 * outside any (for someone who is in none). Creating opens the new one at its invite step.
 */
export function CreateWorkspacePage() {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const session = useSession();
  const slugId = useId();
  const [name, setName] = useState('');
  // null = follow the name; set once edited by hand.
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const slug = customSlug ?? suggestSlug(name);

  const create = useMutation(
    trpc.workspace.create.mutationOptions({
      meta: { errorToast: false, refreshFavorites: false }, // shown in the form
      // Without sign-in there is nobody to invite.
      onSuccess: (workspace) =>
        openWorkspace(workspace.slug, { path: session?.authEnabled ? '/invite' : '/' }),
    }),
  );
  // Until the new workspace has loaded over this page.
  const busy = create.isPending || create.isSuccess;
  const valid = !!name.trim() && validSlug(slug);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !busy) create.mutate({ name, slug, teamKey: teamKeyFor(name, slug) });
  };

  return (
    <StandalonePage
      title="Create a workspace"
      hint="It has its own teams, issues and people."
      back={
        <Button
          variant="ghost"
          className="-ml-2 text-muted-foreground"
          disabled={busy}
          onClick={() => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/'))}
        >
          <ChevronLeft /> Back to Tasker
        </Button>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <LabeledInput
          id="workspace-name"
          label="Name"
          autoFocus
          autoComplete="organization"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            create.reset(); // an error was about the old address
          }}
          placeholder="e.g. Acme"
          maxLength={60}
        />
        <div>
          <label htmlFor={slugId} className="mb-1 block text-xs font-medium text-muted-foreground">
            Address
          </label>
          <InputGroup className="h-7 overflow-hidden rounded-md">
            <InputGroupAddon className="max-w-[60%] self-stretch border-r border-input bg-muted px-2 font-normal">
              <InputGroupText className="block truncate">{window.location.host}/w/</InputGroupText>
            </InputGroupAddon>
            <InputGroupInput
              id={slugId}
              value={slug}
              onChange={(e) => {
                setCustomSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                create.reset();
              }}
              placeholder="acme"
              maxLength={40}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby={`${slugId}-hint`}
              className="px-2"
            />
          </InputGroup>
          <p id={`${slugId}-hint`} className="mt-1 text-xs text-muted-foreground">
            This can't be changed later.
          </p>
        </div>
        {create.error && (
          <p role="alert" className="text-sm text-destructive">
            {create.error.message}
          </p>
        )}
        <Button type="submit" disabled={!valid || busy} className="mt-2 w-full">
          {busy ? 'Creating…' : 'Create workspace'}
        </Button>
      </form>
    </StandalonePage>
  );
}
