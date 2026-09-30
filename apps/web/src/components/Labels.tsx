import { Tag, X } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Chip } from './Chip';

// Label editors by name: the server creates a name it hasn't seen (issue labels per team, initiative
// labels app-wide), so these only edit a list of strings.

/** "3 labels" (or the one label's name); tap for a popover to remove or add them. */
export function LabelsChip({
  labels,
  onChange,
}: {
  labels: string[];
  onChange: (labels: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const name = draft.trim();
    if (name && !labels.includes(name)) onChange([...labels, name]);
    setDraft('');
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Chip variant="secondary" empty={!labels.length} className="max-w-full">
          <Tag />
          <span className="truncate">
            {labels.length === 0
              ? 'Labels'
              : labels.length === 1
                ? labels[0]
                : `${labels.length} labels`}
          </span>
        </Chip>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-1 p-1.5">
        {labels.map((name) => (
          <div key={name} className="flex h-9 items-center gap-2 pl-2 text-base">
            <Tag size={14} className="shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${name}`}
              onClick={() => onChange(labels.filter((n) => n !== name))}
              className="size-8 text-muted-foreground"
            >
              <X />
            </Button>
          </div>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add label…"
            enterKeyHint="done"
          />
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** Desktop: the labels as badges with a remove button, and an "Add label…" field (Enter adds). */
export function LabelsField({
  labels,
  onChange,
}: {
  labels: string[];
  onChange: (labels: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  return (
    <>
      {labels.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {labels.map((name) => (
            <Badge key={name} variant="outline">
              {name}
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => onChange(labels.filter((n) => n !== name))}
                className="size-3.5 text-muted-foreground hover:text-foreground"
                aria-label={`Remove ${name}`}
              >
                <X size={11} />
              </Button>
            </Badge>
          ))}
        </div>
      )}
      <Input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          const name = draft.trim();
          if (e.key !== 'Enter' || !name) return;
          const known = labels.some((n) => n.toLowerCase() === name.toLowerCase());
          if (!known) onChange([...labels, name]);
          setDraft('');
        }}
        placeholder="Add label…"
      />
    </>
  );
}
