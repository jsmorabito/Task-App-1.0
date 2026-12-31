import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Split } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { SETTINGS_TITLE } from '../lib/settingsPages';
import { useTRPC } from '../lib/trpc';
import { StatusIcon } from './Icons';
import { PickerField } from './Picker';
import { TriageRules } from './TriageRules';

/** Invalidates what turning a triage queue on or off changes. */
function useRefresh() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.triage.pathFilter()),
      queryClient.invalidateQueries(trpc.triageRule.pathFilter()),
      queryClient.invalidateQueries(trpc.state.pathFilter()),
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
    ]);
}

/**
 * Team settings' Triage switch. On: the team gets a Triage status, and issues from outside (Claude,
 * webhooks, connectors) wait there. Off with issues waiting: asks where they go first.
 */
export function TeamTriageSwitch({ teamId, teamKey }: { teamId: string; teamKey: string }) {
  const trpc = useTRPC();
  const refresh = useRefresh();
  const { data: states } = useQuery(trpc.state.list.queryOptions({ teamId }));
  const { data: counts } = useQuery(trpc.state.issueCounts.queryOptions({ teamId }));
  const triage = states?.find((s) => s.type === 'triage');
  const waiting = triage ? (counts?.[triage.id] ?? 0) : 0;
  const [asking, setAsking] = useState(false);
  const others = (states ?? []).filter((s) => s.type !== 'triage');
  const [replacement, setReplacement] = useState('');
  const enable = useMutation(
    trpc.triage.enable.mutationOptions({
      meta: { errorToast: "Couldn't turn triage on" },
      onSuccess: refresh,
    }),
  );
  const disable = useMutation(
    trpc.triage.disable.mutationOptions({
      meta: { errorToast: "Couldn't turn triage off" },
      onSuccess: () => {
        setAsking(false);
        return refresh();
      },
    }),
  );
  const pending = enable.isPending || disable.isPending;
  return (
    <>
      <div className="flex items-center gap-3">
        {triage && (
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/team/${teamKey}/triage`}>Open{waiting ? ` (${waiting})` : ''}</Link>
          </Button>
        )}
        <Switch
          checked={!!triage}
          disabled={!states || pending}
          aria-label="Triage"
          onCheckedChange={(on) => {
            if (on) enable.mutate({ teamId });
            else if (waiting > 0) {
              setReplacement(others.find((s) => s.type === 'backlog')?.id ?? others[0]?.id ?? '');
              setAsking(true);
            } else disable.mutate({ teamId });
          }}
        />
      </div>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Turn triage off</DialogTitle>
            <DialogDescription>
              {waiting} issue{waiting === 1 ? ' is' : 's are'} waiting in triage. Move{' '}
              {waiting === 1 ? 'it' : 'them'} to:
            </DialogDescription>
          </DialogHeader>
          <PickerField
            value={replacement}
            label="Status"
            options={others.map((s) => ({
              value: s.id,
              label: s.name,
              icon: <StatusIcon type={s.type} />,
            }))}
            onChange={setReplacement}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button
              disabled={!replacement || pending}
              onClick={() => disable.mutate({ teamId, replacementStateId: replacement })}
            >
              Move and turn off
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const KEY = /^[A-Z][A-Z0-9]{0,4}$/;

/**
 * Settings → Workspace triage: one queue above the teams for issues that arrive without a team.
 * The first time it asks for the identifier its issues get (IN-1); later it reuses it.
 */
export function WorkspaceTriageSection() {
  const trpc = useTRPC();
  const refresh = useRefresh();
  const { data } = useQuery(trpc.triage.workspace.get.queryOptions());
  const [asking, setAsking] = useState(false);
  const [key, setKey] = useState('IN');
  const enable = useMutation(
    trpc.triage.workspace.enable.mutationOptions({
      meta: { errorToast: false },
      onSuccess: () => {
        setAsking(false);
        return refresh();
      },
    }),
  );
  const disable = useMutation(
    trpc.triage.workspace.disable.mutationOptions({
      meta: { errorToast: "Couldn't turn workspace triage off" },
      onSuccess: refresh,
    }),
  );
  const normalized = key.trim().toUpperCase();
  return (
    <section className="mt-10">
      <h1 className={SETTINGS_TITLE}>Workspace triage</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        One queue above the teams' triage for issues that arrive without a team (a webhook, Claude,
        a connector). Route each one to a team from{' '}
        <Link to="/triage" className="text-primary hover:underline">
          Triage
        </Link>
        .
      </p>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-panel px-4 py-3">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <Split className="size-3.5 shrink-0 text-muted-foreground" />
          {data?.enabled ? (
            <span>
              On · unrouted issues are <span className="font-mono">{data.team?.key}-…</span>
            </span>
          ) : (
            <span className="text-muted-foreground">
              Off · issues without a team go to the first team
            </span>
          )}
        </div>
        <Switch
          checked={!!data?.enabled}
          disabled={!data || enable.isPending || disable.isPending}
          aria-label="Workspace triage"
          onCheckedChange={(on) => {
            if (!on) disable.mutate();
            else if (data?.team) enable.mutate({});
            else setAsking(true);
          }}
        />
      </div>
      {data?.enabled && data.team && (
        <div className="mt-3">
          <TriageRules teamId={data.team.id} workspace />
        </div>
      )}
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-md">
          <form
            className="contents"
            onSubmit={(e) => {
              e.preventDefault();
              if (KEY.test(normalized)) enable.mutate({ key: normalized });
            }}
          >
            <DialogHeader>
              <DialogTitle>Turn on workspace triage</DialogTitle>
              <DialogDescription>
                Unrouted issues get their own identifiers until they are routed to a team (the old
                one keeps working after).
              </DialogDescription>
            </DialogHeader>
            <label className="grid gap-1 text-sm">
              Identifier
              <Input
                autoFocus
                value={key}
                maxLength={5}
                onChange={(e) => setKey(e.target.value)}
                className="font-mono uppercase"
              />
              <span className="text-xs text-muted-foreground">
                {KEY.test(normalized)
                  ? `Like ${normalized}-1. 1-5 letters or digits.`
                  : '1-5 letters or digits, starting with a letter.'}
              </span>
            </label>
            {enable.error && <p className="text-sm text-destructive">{enable.error.message}</p>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!KEY.test(normalized) || enable.isPending}>
                Turn on
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
