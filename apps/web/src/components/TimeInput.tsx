import { cn } from 'cn';
import { X } from 'lucide-react';
import { formatTime } from '../lib/dates';

/**
 * A due-time field for the desktop layouts (the quick issue creator, the issue detail page).
 * Safari renders an *empty*, unfocused `<input type="time">` with the current wall-clock time as a
 * light-gray hint that looks exactly like a real value (unlike Chrome's `--:-- --`), which made a
 * freshly revealed time field look pre-set even though nothing had been chosen. So the native input
 * stays transparent — like `TimeChip` on the phone sheet — only while resting with no value; a
 * `<span>` driven by `value` shows "Time" instead in that state. Once focused (mid-edit, so any
 * native hint reads as exactly that) or once a real value is set (so the native rendering is
 * trustworthy again), the native input takes over so typing/segment-editing stays visible. A set
 * time also gets an explicit × to clear it.
 */
export function TimeInput({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        // w-32: wide enough for "12:30 PM" plus the native clock icon and our own × button.
        'relative flex h-7 w-32 items-center rounded-lg border border-input bg-transparent text-base desk:text-sm',
        className,
      )}
    >
      <input
        type="time"
        aria-label="Due time"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          // The native clear glyph is redundant with (and crowds out) our own × below.
          'peer absolute inset-0 size-full cursor-pointer bg-transparent px-2.5 opacity-0 outline-none [&::-webkit-clear-button]:hidden focus:opacity-100',
          value && 'opacity-100 pr-6',
        )}
      />
      <span
        className={cn(
          'pointer-events-none flex-1 truncate px-2.5 peer-focus:opacity-0',
          value ? 'opacity-0' : 'text-muted-foreground',
        )}
      >
        {value ? formatTime(value) : 'Time'}
      </span>
      {value && (
        <button
          type="button"
          aria-label="Clear due time"
          onClick={() => onChange('')}
          className="absolute inset-y-0 right-1 z-10 flex items-center text-muted-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
