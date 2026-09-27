import { cn } from 'cn';
import { X } from 'lucide-react';
import { formatTime } from '../lib/dates';

/**
 * A due-time field for the desktop layouts (the quick issue creator, the issue detail page).
 * Safari renders an *empty* `<input type="time">` with the current wall-clock time as a light-gray
 * hint that looks exactly like a real value (unlike Chrome's `--:-- --`), which made a freshly
 * revealed time field look pre-set even though nothing had been chosen. So — like `TimeChip` does
 * for the phone sheet — the native input is fully transparent and a `<span>` driven by `value`
 * shows the real state instead; a set time also gets an explicit × to clear it.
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
        'relative flex h-7 items-center rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm',
        !value && 'text-muted-foreground',
        className,
      )}
    >
      <span className="pointer-events-none flex-1 truncate">{value ? formatTime(value) : 'Time'}</span>
      <input
        type="time"
        aria-label="Due time"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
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
