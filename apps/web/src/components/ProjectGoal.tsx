import { cn } from 'cn';
import { SavedInput } from './InlineField';

/**
 * A project's goal (one line, the desired outcome), edited in place: saved on blur or Enter, Escape
 * reverts. `onSave` gets the trimmed value, or null for an emptied goal.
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
    <SavedInput
      value={goal ?? ''}
      optional
      onSave={(next) => onSave(next || null)}
      maxLength={200}
      placeholder={placeholder}
      aria-label="Goal"
      enterKeyHint="done"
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
