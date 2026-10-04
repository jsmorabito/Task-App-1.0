import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { InitiativeStatus } from '../lib/meta';
import { isSubmitChord } from '../lib/shortcuts';
import { useTRPC } from '../lib/trpc';
import { FuzzyDateField } from './FuzzyDateFields';
import { InlineInput, InlineMarkdownEditor } from './InlineField';
import { InitiativeStatusPicker, PriorityPicker, TeamPicker } from './IssuePickers';

/** Opens the new initiative's page on create (projects and labels are added there). */
export function CreateInitiativeDialog({ onClose }: { onClose: () => void }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<InitiativeStatus>('planned');
  const [priority, setPriority] = useState(0);
  const [startDate, setStartDate] = useState<string | null>(null);
  const [targetDate, setTargetDate] = useState<string | null>(null);
  const [teamId, setTeamId] = useState('');

  const create = useMutation(
    trpc.initiative.create.mutationOptions({
      meta: { errorToast: false }, // shown in the form
      onSuccess: async (initiative) => {
        await queryClient.invalidateQueries(trpc.initiative.pathFilter());
        onClose();
        navigate(`/initiative/${initiative.id}`);
      },
    }),
  );

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!name.trim() || create.isPending) return;
    create.mutate({
      name,
      description: description || undefined,
      status,
      priority,
      startDate: startDate ?? undefined,
      targetDate: targetDate ?? undefined,
      teamId: teamId || undefined,
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-[15vh] max-h-[80vh] translate-y-0 gap-0 overflow-y-auto sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Create initiative</DialogTitle>
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            if (!e.currentTarget.contains(e.target as Node)) return;
            if (isSubmitChord(e)) submit();
          }}
        >
          <InlineInput
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Initiative name"
            className="text-base"
          />
          <InlineMarkdownEditor
            value={description}
            onChange={setDescription}
            placeholder="Description"
            rows={4}
            className="mt-2 resize-none text-sm"
          />

          <div className="mt-3 grid grid-cols-2 gap-2">
            <InitiativeStatusPicker value={status} onChange={setStatus} />
            <PriorityPicker value={priority} onChange={setPriority} />
            <FuzzyDateField
              label="Start date"
              placeholder="Start date"
              value={startDate}
              onChange={setStartDate}
            />
            <FuzzyDateField
              label="Target date"
              placeholder="Target date"
              value={targetDate}
              onChange={setTargetDate}
            />
            <TeamPicker teamId={teamId} team={null} onChange={setTeamId} />
          </div>

          {create.error && <p className="mt-3 text-sm text-destructive">{create.error.message}</p>}

          <div className="mt-4 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              {create.isPending ? 'Creating…' : 'Create initiative'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
