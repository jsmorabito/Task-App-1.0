import { Box } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { formatRange } from '@task-app/shared/fuzzy-date';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { ProjectStatusIcon } from '../components/Icons';
import { CreateProjectDialog } from '../components/CreateProjectDialog';
import { EmptyState } from '../components/EmptyState';
import { Loading } from '../components/Loading';
import { ProjectsSwitch } from '../components/ViewSwitch';
import { todayISO } from '../lib/dates';
import { PROJECT_STATUSES, type ProjectStatus } from '../lib/meta';
import { useTRPC, type ProjectListItem } from '../lib/trpc';

// Display order of status groups, mirroring STATE_TYPE_ORDER for issues.
const STATUS_ORDER: ProjectStatus[] = ['started', 'paused', 'planned', 'completed', 'canceled'];
const STATUS_LABEL = new Map(PROJECT_STATUSES.map((s) => [s.value, s.label]));

export function ProjectListPage() {
  const trpc = useTRPC();
  const { data: projects, isPending, error } = useQuery(trpc.project.list.queryOptions());
  const [creating, setCreating] = useState(false);

  const groups = useMemo(() => {
    const byStatus = new Map<ProjectStatus, ProjectListItem[]>();
    for (const project of projects ?? []) {
      const items = byStatus.get(project.status) ?? [];
      items.push(project);
      byStatus.set(project.status, items);
    }
    return STATUS_ORDER.filter((s) => byStatus.has(s)).map((status) => ({
      status,
      items: byStatus.get(status)!,
    }));
  }, [projects]);

  return (
    <div>
      <header className="sticky top-0 z-10 flex h-10 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur">
        <h1 className="text-title font-semibold">Projects</h1>
        <ProjectsSwitch />
        <div className="flex-1" />
        <Button size="xs" onClick={() => setCreating(true)}>
          New project
        </Button>
      </header>

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load projects: {error.message}</p>
      )}
      {isPending && <Loading />}
      {projects?.length === 0 && (
        <EmptyState
          icon={Box}
          title="No projects yet"
          actions={<Button onClick={() => setCreating(true)}>New project</Button>}
        >
          A project gathers the issues that lead to one result, with milestones, dates and progress.
        </EmptyState>
      )}

      {groups.map((group) => (
        <section key={group.status}>
          <div className="flex h-8 items-center gap-2 bg-panel px-4 text-sm font-medium">
            <ProjectStatusIcon status={group.status} />
            {STATUS_LABEL.get(group.status)}
            <span className="text-muted-foreground">{group.items.length}</span>
          </div>
          {group.items.map((project) => (
            <Link
              key={project.id}
              to={`/project/${project.id}`}
              className="flex h-9 phone:h-11 items-center gap-3 border-b border-border/60 px-4 hover:bg-accent"
            >
              <ProjectStatusIcon status={project.status} />
              <span className="min-w-0 flex-1 truncate">{project.name}</span>
              {(project.startDate || project.targetDate) && (
                <span
                  className="shrink-0 text-xs tabular-nums text-muted-foreground"
                  title={[project.startDate, project.targetDate].filter(Boolean).join(' → ')}
                >
                  {formatRange(project.startDate, project.targetDate, todayISO())}
                </span>
              )}
            </Link>
          ))}
        </section>
      ))}

      {creating && <CreateProjectDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
