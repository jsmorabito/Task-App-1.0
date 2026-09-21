import { NavLink } from 'react-router';

const tabCls = ({ isActive }: { isActive: boolean }) =>
  `rounded px-2 py-0.5 text-xs ${isActive ? 'bg-raised text-fg' : 'text-muted hover:text-fg'}`;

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
