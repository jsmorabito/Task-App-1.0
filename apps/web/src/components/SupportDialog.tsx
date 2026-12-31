import { newIssueUrl, SUPPORT_MAX } from '@task-app/shared/support';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '../lib/toast';
import { useTRPC } from '../lib/trpc';

/**
 * Contact support: the message becomes a public GitHub issue. A server without a GitHub token can't file it,
 * so there the button opens GitHub with the text filled in, and the dialog stays in case that fails.
 */
export function SupportDialog({ onClose }: { onClose: () => void }) {
  const trpc = useTRPC();
  const { data: info, error: infoError } = useQuery(trpc.support.info.queryOptions());
  const [message, setMessage] = useState('');
  const send = useMutation(
    trpc.support.send.mutationOptions({
      meta: { errorToast: false }, // shown in the form
      onSuccess: ({ url }) => {
        onClose();
        toast.success('Message sent', {
          action: {
            label: 'View on GitHub',
            onClick: () => window.open(url, '_blank', 'noopener'),
          },
        });
      },
    }),
  );
  const error = send.error ?? infoError;

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!message.trim() || !info || send.isPending) return;
    if (info.direct) send.mutate({ message });
    else window.open(newIssueUrl(message, info.version), '_blank', 'noopener');
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="top-[15vh] translate-y-0 sm:max-w-lg">
        <DialogTitle>Contact support</DialogTitle>
        <DialogDescription>
          Ask a question or report a problem. It is posted as an issue on Tasker's GitHub page,
          where anyone can read it, so leave out anything private.
          {info?.direct && " Your name isn't included."}
          {info && !info.direct && ' You need a GitHub account to post it.'}
        </DialogDescription>
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            if (!e.currentTarget.contains(e.target as Node)) return;
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit();
          }}
          className="flex flex-col gap-3"
        >
          <Textarea
            autoFocus
            aria-label="Message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={SUPPORT_MAX}
            placeholder="How do I…"
            className="max-h-[40vh] min-h-32"
          />
          {error && <p className="text-sm text-destructive">{error.message}</p>}
          <div className="flex justify-end">
            <Button type="submit" disabled={!message.trim() || !info || send.isPending}>
              {info && !info.direct ? (
                <>
                  Continue on GitHub <ArrowUpRight />
                </>
              ) : send.isPending ? (
                'Sending…'
              ) : (
                'Send'
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
