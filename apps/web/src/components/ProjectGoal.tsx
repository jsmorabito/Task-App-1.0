import { cn } from 'cn';
import { InlineInput } from './InlineField';

/**
 * A project's goal (one line, the desired outcome), edited in place: saved on blur or Enter, Escape
 * reverts. Uncontrolled and keyed by the saved value, so a save from elsewhere resets the field
 * instead of leaving stale text that a blur would write back. `onSave` gets the trimmed value, or
 * null for an emptied goal.
 */
export function ProjectGoal({
  goal,
  onSave,
  className,
  placeholder = 'Add a goal…',
}: {
  goal: string | null;
  onSave: (goal: string | null) => void;
  className?: string;
  placeholder?: string;
}) {
  return (
    <InlineInput
      key={goal ?? ''}
      defaultValue={goal ?? ''}
      maxLength={200}
      placeholder={placeholder}
      aria-label="Goal"
      enterKeyHint="done"
      onBlur={(e) => {
        const next = e.target.value.trim();
        if (next !== (goal ?? '')) onSave(next || null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.currentTarget.value = goal ?? '';
          e.currentTarget.blur();
        }
      }}
      className={cn('placeholder:text-muted-foreground/70', className)}
    />
  );
}
