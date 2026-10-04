import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { ProjectStatus } from '../lib/meta';
import { isSubmitChord } from '../lib/shortcuts';
import { toast } from '../lib/toast';
import { useTRPC } from '../lib/trpc';
import { FuzzyDateField } from './FuzzyDateFields';
import { InlineInput, InlineMarkdownEditor } from './InlineField';
import { ProjectStatusPicker } from './IssuePickers';

export function CreateProjectDialog({ onClose }: { onClose: () => void }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('planned');
  const [startDate, setStartDate] = useState<string | null>(null);
  const [targetDate, setTargetDate] = useState<string | null>(null);

  const create = useMutation(
    trpc.project.create.mutationOptions({
      meta: { errorToast: false }, // shown in the form
      onSuccess: async (project) => {
        await queryClient.invalidateQueries(trpc.project.pathFilter());
        onClose();
        // Like Linear: stay where you were, with a way there.
        toast.success('Project created', {
          description: project.name,
          action: { label: 'View project', onClick: () => navigate(`/project/${project.id}`) },
        });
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
      startDate: startDate ?? undefined,
      targetDate: targetDate ?? undefined,
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-[15vh] max-h-[80vh] translate-y-0 gap-0 overflow-y-auto sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Create project</DialogTitle>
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
            placeholder="Project name"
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
            <ProjectStatusPicker value={status} onChange={setStatus} />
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
