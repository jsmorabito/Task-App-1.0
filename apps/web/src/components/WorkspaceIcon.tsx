import { cn } from 'cn';

/** A workspace's picture, or its name's first letter on a tile. */
export function WorkspaceIcon({
  name,
  image,
  className = 'size-5 text-[11px]',
}: {
  name: string;
  image: string | null;
  className?: string;
}) {
  if (image) {
    return (
      <img src={image} alt="" className={cn('shrink-0 rounded-[5px] object-contain', className)} />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-[5px] bg-primary font-semibold text-primary-foreground uppercase',
        className,
      )}
    >
      {[...name.trim()][0]}
    </span>
  );
}
