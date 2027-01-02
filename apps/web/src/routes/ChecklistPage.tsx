import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { X } from 'lucide-react';
import { useState, type ClipboardEvent, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Loading } from '../components/Loading';
import { useTabTitle } from '../lib/tabs';
import { useTRPC } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';

type Item = { id: string; text: string; done: boolean; createdAt: Date };

/** Quick checkbox items: type, press Enter, keep typing. A pasted list adds one per line. */
export function ChecklistPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const phone = useIsPhone();
  const [draft, setDraft] = useState('');
  // Items also arrive over MCP (Claude, the chat app's floating window), so keep looking.
  const {
    data: items,
    isPending,
    error,
  } = useQuery({
    ...trpc.checklist.list.queryOptions(),
    refetchInterval: 15_000,
    refetchOnWindowFocus: 'always',
  });
  useTabTitle('Checklist');

  const { queryKey } = trpc.checklist.list.queryOptions();
  // Every change shows at once. One scope makes the writes run in the order they were made (so an
  // item can't be checked before it has been added), and a refetch once they are all done puts
  // right anything that failed.
  const optimistic = <T,>(change: (items: Item[], input: T) => Item[]) => ({
    scope: { id: 'checklist' },
    meta: { errorToast: "Couldn't update the checklist" },
    onMutate: async (input: T) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, (old) => old && change(old, input));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
  const add = useMutation(
    trpc.checklist.add.mutationOptions(
      optimistic<{ id?: string; text: string }>((old, { id, text }) => [
        ...old,
        { id: id!, text, done: false, createdAt: new Date() },
      ]),
    ),
  );
  const setDone = useMutation(
    trpc.checklist.setDone.mutationOptions(
      optimistic<{ id: string; done: boolean }>((old, { id, done }) =>
        old.map((item) => (item.id === id ? { ...item, done } : item)),
      ),
    ),
  );
  const remove = useMutation(
    trpc.checklist.remove.mutationOptions(
      optimistic<{ ids: string[] }>((old, { ids }) => old.filter((item) => !ids.includes(item.id))),
    ),
  );

  const addLines = (lines: string[]) => {
    for (const line of lines) {
      // Drop list markers, so a pasted Markdown list reads cleanly.
      const text = line.replace(/^\s*(?:[-*+]\s+)?(?:\[[ xX]?\]\s*)?/, '').trim();
      if (text) add.mutate({ id: crypto.randomUUID(), text: text.slice(0, 500) });
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    addLines([draft]);
    setDraft('');
  };
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const lines = e.clipboardData.getData('text').trim().split(/\r?\n/);
    if (lines.length < 2) return;
    e.preventDefault();
    addLines(lines);
  };

  const open = items?.filter((item) => !item.done) ?? [];
  const done = items?.filter((item) => item.done) ?? [];

  const row = (item: Item) => (
    <li
      key={item.id}
      className={cn(
        'group flex items-center gap-3 border-b border-border/60 px-4',
        phone ? 'min-h-12 text-base' : 'min-h-9 hover:bg-accent',
      )}
    >
      <Checkbox
        id={`check-${item.id}`}
        checked={item.done}
        onCheckedChange={(checked) => setDone.mutate({ id: item.id, done: checked === true })}
      />
      <label
        htmlFor={`check-${item.id}`}
        className={cn(
          'min-w-0 flex-1 cursor-pointer py-2 wrap-break-word',
          item.done && 'text-muted-foreground line-through',
        )}
      >
        {item.text}
      </label>
      <Button
        variant="ghost"
        size={phone ? 'icon' : 'icon-xs'}
        aria-label={`Delete ${item.text}`}
        className={cn(!phone && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}
        onClick={() => remove.mutate({ ids: [item.id] })}
      >
        <X />
      </Button>
    </li>
  );

  return (
    <div>
      {phone ? (
        <header className="px-4 pt-3 pb-2">
          <h1 className="text-3xl font-bold tracking-tight">Checklist</h1>
        </header>
      ) : (
        <header className="sticky top-0 z-10 flex h-10 items-center border-b border-border bg-background/90 px-4 backdrop-blur">
          <h1 className="text-title font-semibold">Checklist</h1>
        </header>
      )}

      <form onSubmit={submit} className="flex gap-2 px-4 py-3">
        <Input
          autoFocus={!phone}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={paste}
          placeholder="Add an item and press Enter"
          aria-label="New checklist item"
          enterKeyHint="enter"
          maxLength={500}
          disabled={!items}
        />
        {phone && (
          // Keeps the field focused, so the keyboard stays up for the next item.
          <Button type="submit" disabled={!draft.trim()} onPointerDown={(e) => e.preventDefault()}>
            Add
          </Button>
        )}
      </form>

      {error && (
        <p className="px-4 text-sm text-destructive">
          Couldn't load the checklist: {error.message}
        </p>
      )}
      {isPending && <Loading />}
      {items?.length === 0 && (
        <p className="px-4 text-sm text-muted-foreground">Nothing on the list yet.</p>
      )}

      <ul aria-label="To do">{open.map(row)}</ul>
      {done.length > 0 && (
        <>
          <div className="flex h-8 items-center gap-2 bg-panel px-4 text-sm font-medium">
            Done <span className="text-muted-foreground">{done.length}</span>
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto"
              onClick={() => remove.mutate({ ids: done.map((item) => item.id) })}
            >
              Clear done
            </Button>
          </div>
          <ul aria-label="Done">{done.map(row)}</ul>
        </>
      )}
    </div>
  );
}
