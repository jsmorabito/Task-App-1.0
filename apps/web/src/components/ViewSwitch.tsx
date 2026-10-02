import { NavLink, useLocation } from 'react-router';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

type View = { value: string; label: string; to: string };

/**
 * A page's view toggle in its header (List / Week, …). Radix Tabs normally owns its own `value`;
 * here the route is the source of truth, so `value` is derived from the current path and each
 * trigger wraps a `NavLink` via `asChild` instead of `Tabs` navigating on `onValueChange` — that
 * keeps browser back/forward and right-click-to-open working, which a plain `onValueChange`
 * handler calling `navigate()` would break.
 */
function ViewTabs({ views }: { views: View[] }) {
  const { pathname } = useLocation();
  const value = views.find((v) => v.to === pathname)?.value ?? views[0]!.value;

  return (
    <Tabs value={value}>
      <TabsList>
        {views.map((view) => (
          <TabsTrigger key={view.value} value={view.value} asChild>
            <NavLink to={view.to} end>
              {view.label}
            </NavLink>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** List / Week, in the header of both issue views, scoped to the current team. */
export function ViewSwitch({ teamKey }: { teamKey?: string }) {
  const base = teamKey ? `/team/${teamKey}` : '';
  return (
    <ViewTabs
      views={[
        { value: 'list', label: 'List', to: base || '/' },
        { value: 'week', label: 'Week', to: `${base}/week` },
      ]}
    />
  );
}

/** Upcoming's List / Week / Month. */
export function UpcomingSwitch() {
  return (
    <ViewTabs
      views={[
        { value: 'list', label: 'List', to: '/upcoming' },
        { value: 'week', label: 'Week', to: '/upcoming/week' },
        { value: 'month', label: 'Month', to: '/upcoming/month' },
      ]}
    />
  );
}

/** Projects' List / Next actions. */
export function ProjectsSwitch() {
  return (
    <ViewTabs
      views={[
        { value: 'list', label: 'List', to: '/projects' },
        { value: 'next', label: 'Next actions', to: '/projects/next' },
      ]}
    />
  );
}
