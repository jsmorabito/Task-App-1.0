import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useTRPC } from '../lib/trpc';
import { ParentTeamField } from './ParentTeamPicker';
import { TeamIcon, TeamIconPicker } from './TeamIcon';

/**
 * A key suggested from the team name, like Linear's: the initials of a multi-word name
 * ("Discourse Graphs Team" → DGT), else the first three letters ("Growth" → GRO). The server
 * enforces the rule: 1-5 letters/digits, starting with a letter.
 */
export function suggestTeamKey(name: string) {
  const words = name.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  const raw = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? '').slice(0, 3);
  return raw.replace(/^[0-9]+/, '').slice(0, 5);
}

export function CreateTeamDialog({
  onClose,
  defaultParentId,
}: {
  onClose: () => void;
  /** Open it as "New sub-team" of this team. */
  defaultParentId?: string;
}) {
  const trpc = useTRPC();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const [parentId, setParentId] = useState(defaultParentId ?? '');
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  // null = follow the name; set once the user edits the key themselves.
  const [customKey, setCustomKey] = useState<string | null>(null);
  const key = customKey ?? suggestTeamKey(name);
  const [icon, setIcon] = useState<string | null>(null);

  const create = useMutation(
    trpc.team.create.mutationOptions({
      meta: { errorToast: false }, // shown in the form
      onSuccess: async (team) => {
        await queryClient.invalidateQueries(trpc.team.pathFilter());
        onClose();
        navigate(`/team/${team.key}`);
      },
    }),
  );

  const valid = !!name.trim() && /^[A-Z][A-Z0-9]{0,4}$/.test(key);
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || create.isPending) return;
    create.mutate({ name, key, icon, parentId: parentId || null });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="top-[15vh] translate-y-0 sm:max-w-md">
        <DialogTitle>Create team</DialogTitle>
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            if (!e.currentTarget.contains(e.target as Node)) return;
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit();
          }}
          className="flex flex-col gap-3"
        >
          {/* Not a wrapping <label>: it would forward clicks on its text to the icon button. */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="team-name" className="text-xs text-muted-foreground">
              Team name
            </label>
            <div className="flex gap-2">
              <TeamIconPicker value={icon} onChange={setIcon}>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Team icon"
                  className="size-7"
                >
                  <TeamIcon icon={icon} teamKey={key || '?'} className="size-4 text-xs" />
                </Button>
              </TeamIconPicker>
              <Input
                id="team-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Engineering"
              />
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Identifier</span>
            <Input
              value={key}
              onChange={(e) =>
                setCustomKey(
                  e.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, '')
                    .slice(0, 5),
                )
              }
              placeholder="ENG"
              className="font-mono uppercase"
            />
            <span className="text-xs text-muted-foreground">
              Used in issue IDs{key ? `, like ${key}-1` : ''}. 1-5 letters or digits.
            </span>
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Parent team</span>
            <ParentTeamField teams={teams ?? []} value={parentId} onChange={setParentId} />
            <span className="text-xs text-muted-foreground">
              Optional. A parent team's views include its sub-teams' issues, and sub-teams can use
              its labels.
            </span>
          </div>

          {create.error && <p className="text-sm text-destructive">{create.error.message}</p>}

          <div className="mt-1 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending ? 'Creating…' : 'Create team'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
