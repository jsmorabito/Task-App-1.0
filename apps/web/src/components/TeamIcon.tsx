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
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useIsPhone } from '../lib/useViewport';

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
  const Icon = icon ? TEAM_ICONS[icon] : undefined;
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
 * A searchable grid of `TEAM_ICONS` in a popover. `children` is the trigger, and must forward its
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

  const pick = (icon: string | null) => {
    onChange(icon);
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 gap-2 p-2"
        // Not on phones: focusing the search would open the keyboard over the grid.
        onOpenAutoFocus={(e) => phone && e.preventDefault()}
      >
        <Input
          autoFocus={!phone}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search icons…"
          aria-label="Search icons"
        />
        <div className="grid max-h-60 grid-cols-8 gap-0.5 overflow-y-auto">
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
                className="text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
              >
                <Icon />
              </Button>
            );
          })}
        </div>
        {names.length === 0 && (
          <p className="px-1 py-2 text-sm text-muted-foreground">No icons match.</p>
        )}
        {value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => pick(null)}>
            Remove icon
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
