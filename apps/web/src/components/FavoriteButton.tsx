import { Star } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useFavoriteToggle } from '../lib/favorites';
import type { RouterInputs } from '../lib/trpc';

/** Linear's star beside a page's title: adds the issue/project/initiative/team to Favorites. */
export function FavoriteButton({
  kind,
  id,
  className,
}: {
  kind: RouterInputs['favorite']['add']['kind'];
  id: string | undefined;
  className?: string;
}) {
  const { favorited, label, toggle } = useFavoriteToggle(kind, id);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          aria-pressed={favorited}
          disabled={!id}
          onClick={toggle}
          className={cn(
            favorited ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            className,
          )}
        >
          <Star className={cn(favorited && 'fill-current')} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
