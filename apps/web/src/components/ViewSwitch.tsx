import { NavLink } from 'react-router';

const tabCls = ({ isActive }: { isActive: boolean }) =>
  `flex h-5 items-center rounded px-2 text-xs ${isActive ? 'bg-raised text-foreground' : 'text-muted-foreground hover:text-foreground'}`;

/** List / Week toggle shown in the header of both issue views, scoped to the current team. */
export function ViewSwitch({ teamKey }: { teamKey?: string }) {
  const base = teamKey ? `/team/${teamKey}` : '';
  return (
    <nav className="flex items-center gap-0.5 rounded-md border border-border p-0.5">
      <NavLink to={base || '/'} end className={tabCls}>
        List
      </NavLink>
      <NavLink to={`${base}/week`} end className={tabCls}>
        Week
      </NavLink>
    </nav>
  );
}
