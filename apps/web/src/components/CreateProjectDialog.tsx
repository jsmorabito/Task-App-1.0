import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { ProjectStatus } from '../lib/meta';
import { useTRPC } from '../lib/trpc';
import { InlineInput, InlineTextarea } from './InlineField';
import { ProjectStatusPicker } from './IssuePickers';

export function CreateProjectDialog({ onClose }: { onClose: () => void }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('planned');
  const [targetDate, setTargetDate] = useState('');

  const create = useMutation(
    trpc.project.create.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries(trpc.project.pathFilter());
        onClose();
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
      targetDate: targetDate || undefined,
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-[15vh] translate-y-0 gap-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Create project</DialogTitle>
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            if (!e.currentTarget.contains(e.target as Node)) return;
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit();
          }}
        >
          <InlineInput
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project name"
            className="text-base"
          />
          <InlineTextarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (Markdown)"
            rows={4}
            className="mt-2 resize-none text-sm"
          />

          <div className="mt-3 grid grid-cols-2 gap-2">
            <ProjectStatusPicker value={status} onChange={setStatus} />
            <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </div>

          {create.error && <p className="mt-3 text-sm text-destructive">{create.error.message}</p>}

          <div className="mt-4 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              {create.isPending ? 'Creating…' : 'Create project'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
