import { NavLink, useLocation } from 'react-router';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

/**
 * List / Week toggle shown in the header of both issue views, scoped to the current team.
 * Radix Tabs normally owns its own `value`; here the route is the source of truth, so `value` is
 * derived from the current path and each trigger wraps a `NavLink` via `asChild` instead of
 * `Tabs` navigating on `onValueChange` — that keeps browser back/forward and right-click-to-open
 * working, which a plain `onValueChange` handler calling `navigate()` would break.
 */
export function ViewSwitch({ teamKey }: { teamKey?: string }) {
  const base = teamKey ? `/team/${teamKey}` : '';
  const { pathname } = useLocation();
  const value = pathname.endsWith('/week') ? 'week' : 'list';

  return (
    <Tabs value={value}>
      <TabsList>
        <TabsTrigger value="list" asChild>
          <NavLink to={base || '/'} end>
            List
          </NavLink>
        </TabsTrigger>
        <TabsTrigger value="week" asChild>
          <NavLink to={`${base}/week`} end>
            Week
          </NavLink>
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
