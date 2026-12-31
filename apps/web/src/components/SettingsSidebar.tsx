import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { findsSetting } from '../lib/settingsPages';
import { useTRPC } from '../lib/trpc';
import { useSettingsGroups } from '../lib/useSettingsGroups';
import { NavIcon } from './NavIcon';
import { SidebarNavLink } from './SidebarContextMenu';
import { TeamIcon, TeamIndent } from './TeamIcon';

type Row = { to: string; label: string; icon: ReactNode; depth: number };

/** The settings pages and every team's settings, in groups; only what `query` finds, if there is one. */
function useSettingsRows(query: string): { title: string; rows: Row[] }[] {
  const trpc = useTRPC();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const q = query.trim();
  return [
    ...useSettingsGroups().map(({ title, pages }) => ({
      title,
      rows: pages
        .filter((page) => findsSetting(q, page.label, page.keywords))
        .map((page) => ({
          to: `/settings/${page.id}`,
          label: page.label,
          icon: <NavIcon icon={page.icon} pixel={page.pixel} />,
          depth: 0,
        })),
    })),
    {
      title: 'Teams',
      rows: (teams ?? [])
        .filter((team) => findsSetting(q, team.name, `${team.key} team statuses identifier`))
        .map((team) => ({
          to: `/team/${team.key}/settings`,
          label: team.name,
          icon: <TeamIcon icon={team.icon} teamKey={team.key} className="size-3.5 text-[8px]" />,
          // Found rows stand without their parents.
          depth: q ? 0 : team.depth,
        })),
    },
  ].filter((group) => group.rows.length > 0);
}

/**
 * What the sidebar shows while the tab is on a settings page: the way back, a search and the pages.
 * `back` is the page the tab was on before; `actions` is the sidebar's own button.
 */
export function SettingsSidebar({ back, actions }: { back: string; actions: ReactNode }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const groups = useSettingsRows(query);
  return (
    <>
      <div className="flex h-7 items-center justify-between gap-1 pr-2">
        <Button variant="ghost" size="sm" asChild className="px-2 text-muted-foreground">
          <Link to={back}>
            <ChevronLeft /> Back to app
          </Link>
        </Button>
        {actions}
      </div>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('');
            const first = groups[0]?.rows[0];
            if (e.key === 'Enter' && query.trim() && first) navigate(first.to);
          }}
          placeholder="Search settings"
          aria-label="Search settings"
          className="bg-background pl-7.5"
        />
      </div>
      {/* Like the app's sidebar: the sky keeps clear of it, and the current row's cloud isn't cropped. */}
      <div
        data-sky-clear
        className="-mx-2 -my-1.5 flex min-h-0 flex-col gap-3 overflow-x-hidden overflow-y-auto px-2 py-1.5"
      >
        {groups.map(({ title, rows }) => (
          <nav key={title} aria-label={title} className="flex flex-col gap-0.5">
            <h2 className="flex h-7 items-center px-2 text-xs font-medium text-muted-foreground">
              {title}
            </h2>
            {rows.map((row) => (
              <SidebarNavLink key={row.to} to={row.to}>
                <span className="flex min-w-0 items-center gap-2">
                  <TeamIndent depth={row.depth} />
                  {row.icon}
                  <span className="truncate">{row.label}</span>
                </span>
              </SidebarNavLink>
            ))}
          </nav>
        ))}
        {groups.length === 0 && (
          <p className="px-2 text-sm text-muted-foreground">No settings match.</p>
        )}
      </div>
    </>
  );
}

/** `/settings` on a phone, which has no sidebar: the same pages as a list. */
export function SettingsIndex() {
  const groups = useSettingsRows('');
  return (
    <div className="px-4 pt-6 pb-4">
      <h1 className="mb-5 text-2xl font-semibold tracking-tight">Settings</h1>
      <div className="flex flex-col gap-6">
        {groups.map(({ title, rows }) => (
          <nav key={title} aria-label={title}>
            <h2 className="mb-1.5 px-1 text-sm text-muted-foreground">{title}</h2>
            <ul className="divide-y divide-border rounded-lg border border-border bg-panel">
              {rows.map((row) => (
                <li key={row.to}>
                  <Link to={row.to} className="flex h-11 items-center gap-3 px-3 text-base">
                    <TeamIndent depth={row.depth} />
                    {row.icon}
                    <span className="min-w-0 flex-1 truncate">{row.label}</span>
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </div>
  );
}
