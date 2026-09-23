import { cn } from 'cn';
import {
  Baby,
  Bell,
  Bike,
  BookOpen,
  Bookmark,
  Box,
  Brain,
  Briefcase,
  Bug,
  Building2,
  Calendar,
  Camera,
  Car,
  ChartLine,
  Cloud,
  Code,
  Coffee,
  Compass,
  Cpu,
  Database,
  Dog,
  Droplet,
  Dumbbell,
  Film,
  Flag,
  FlaskConical,
  Flame,
  Gamepad2,
  Gift,
  Globe,
  GraduationCap,
  Hammer,
  Heart,
  House,
  Inbox,
  Layers,
  Leaf,
  Lightbulb,
  Lock,
  Mail,
  Map as MapIcon,
  Megaphone,
  MessageCircle,
  Moon,
  Mountain,
  Music,
  Newspaper,
  Package,
  Palette,
  PawPrint,
  PenTool,
  Phone,
  PiggyBank,
  Plane,
  Rocket,
  Server,
  Shield,
  ShoppingCart,
  Sparkles,
  Sprout,
  Star,
  Stethoscope,
  Sun,
  Target,
  Terminal,
  Trees,
  Trophy,
  User,
  Users,
  Utensils,
  Wallet,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useIsPhone } from '../lib/useViewport';
import { PhoneModal, PhoneModalSearch } from './Picker';

/**
 * The icons a team can pick, by lucide name (what `teams.icon` stores). A curated set rather than
 * all of lucide, which would put ~1,500 icons in the bundle. An unknown name (removed from this
 * list later) falls back to the letter tile.
 */
export const TEAM_ICONS: Record<string, LucideIcon> = {
  leaf: Leaf,
  house: House,
  plane: Plane,
  'flask-conical': FlaskConical,
  package: Package,
  megaphone: Megaphone,
  'pen-tool': PenTool,
  terminal: Terminal,
  code: Code,
  rocket: Rocket,
  zap: Zap,
  star: Star,
  heart: Heart,
  flag: Flag,
  target: Target,
  briefcase: Briefcase,
  'building-2': Building2,
  users: Users,
  user: User,
  'book-open': BookOpen,
  'graduation-cap': GraduationCap,
  lightbulb: Lightbulb,
  brain: Brain,
  palette: Palette,
  camera: Camera,
  music: Music,
  film: Film,
  'gamepad-2': Gamepad2,
  dumbbell: Dumbbell,
  bike: Bike,
  car: Car,
  globe: Globe,
  map: MapIcon,
  compass: Compass,
  mountain: Mountain,
  trees: Trees,
  sprout: Sprout,
  sun: Sun,
  moon: Moon,
  cloud: Cloud,
  flame: Flame,
  droplet: Droplet,
  coffee: Coffee,
  utensils: Utensils,
  'shopping-cart': ShoppingCart,
  wallet: Wallet,
  'piggy-bank': PiggyBank,
  'chart-line': ChartLine,
  calendar: Calendar,
  mail: Mail,
  'message-circle': MessageCircle,
  phone: Phone,
  bell: Bell,
  inbox: Inbox,
  newspaper: Newspaper,
  bookmark: Bookmark,
  shield: Shield,
  lock: Lock,
  wrench: Wrench,
  hammer: Hammer,
  cpu: Cpu,
  server: Server,
  database: Database,
  bug: Bug,
  box: Box,
  layers: Layers,
  stethoscope: Stethoscope,
  baby: Baby,
  dog: Dog,
  'paw-print': PawPrint,
  gift: Gift,
  trophy: Trophy,
  sparkles: Sparkles,
};

/**
 * The component for a stored icon name, or undefined for none or an unknown one. Own keys only:
 * a plain lookup would also find inherited properties (`constructor` → `Object`), which the
 * server's shape check lets through and React can't render.
 */
export function teamIconFor(name: string | null | undefined): LucideIcon | undefined {
  return name && Object.hasOwn(TEAM_ICONS, name) ? TEAM_ICONS[name] : undefined;
}

/**
 * A team's icon: its lucide icon, or (none chosen) its key's first letter on a quiet tile. Size it
 * with a `size-*` class; the letter scales with a `text-*` class.
 */
export function TeamIcon({
  icon,
  teamKey,
  className,
}: {
  icon: string | null | undefined;
  teamKey: string;
  className?: string;
}) {
  const Icon = teamIconFor(icon);
  if (Icon) return <Icon aria-hidden className={cn('shrink-0 text-muted-foreground', className)} />;
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md bg-muted font-semibold text-muted-foreground',
        className,
      )}
    >
      {teamKey[0]}
    </span>
  );
}

/**
 * A searchable grid of `TEAM_ICONS`: a popover on desktop, a `PhoneModal` (heading, close button,
 * search field) on phones, like the issue pickers. `children` is the trigger, and must forward its
 * props and ref to a DOM node (a `Button` does), like `Picker`'s. `null` = no icon (letter tile).
 */
export function TeamIconPicker({
  value,
  onChange,
  children,
}: {
  value: string | null;
  onChange: (icon: string | null) => void;
  children: ReactNode;
}) {
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const names = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/\s+/g, '-');
    return Object.keys(TEAM_ICONS).filter((name) => name.includes(q));
  }, [search]);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) setSearch('');
  };
  const pick = (icon: string | null) => {
    onChange(icon);
    changeOpen(false);
  };

  const grid = (
    <div
      className={cn(
        'grid min-h-0 overflow-y-auto',
        phone ? 'grid-cols-6 gap-1 px-3 pt-2 pb-1' : 'max-h-60 grid-cols-8 gap-0.5',
      )}
    >
      {names.map((name) => {
        const Icon = TEAM_ICONS[name]!;
        return (
          <Button
            key={name}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={name.replace(/-/g, ' ')}
            aria-pressed={value === name}
            onClick={() => pick(name)}
            className={cn(
              'text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground',
              phone && "aspect-square size-auto rounded-xl [&_svg:not([class*='size-'])]:size-6",
            )}
          >
            <Icon />
          </Button>
        );
      })}
    </div>
  );
  const empty = names.length === 0 && (
    <p className={cn('text-muted-foreground', phone ? 'px-5 py-3 text-lg' : 'px-1 py-2 text-sm')}>
      No icons match.
    </p>
  );
  const remove = value && (
    <Button
      type="button"
      variant="ghost"
      size={phone ? 'lg' : 'sm'}
      onClick={() => pick(null)}
      className={cn(phone && 'mx-3 mb-3 h-12 shrink-0 rounded-xl text-lg font-normal')}
    >
      Remove icon
    </Button>
  );

  if (phone) {
    return (
      <DialogPrimitive.Root open={open} onOpenChange={changeOpen}>
        <DialogPrimitive.Trigger asChild>{children}</DialogPrimitive.Trigger>
        {open && (
          <PhoneModal title="Team icon" anchor="top">
            <PhoneModalSearch
              value={search}
              onChange={setSearch}
              placeholder="Search icons…"
              onEnter={() => names[0] && pick(names[0])}
            />
            {grid}
            {empty}
            {remove}
          </PhoneModal>
        )}
      </DialogPrimitive.Root>
    );
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-2 p-2">
        <Input
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search icons…"
          aria-label="Search icons"
        />
        {grid}
        {empty}
        {remove}
      </PopoverContent>
    </Popover>
  );
}
