// The record the agent chat is "looking at": the issue, project or initiative page in view (the
// inbox's issue preview counts). Only `{ kind, id }` is sent; the server reads the record itself.
import { useQuery } from '@tanstack/react-query';
import { matchPath, useLocation } from 'react-router';
import { useTRPC } from './trpc';

export type AgentContext = { kind: 'issue' | 'project' | 'initiative'; id: string; label: string };

export function routeContext(pathname: string): Omit<AgentContext, 'label'> | null {
  const issue = matchPath('/issue/:ref', pathname) ?? matchPath('/inbox/:ref', pathname);
  if (issue?.params.ref) return { kind: 'issue', id: issue.params.ref };
  const project = matchPath('/project/:id/*', pathname) ?? matchPath('/project/:id', pathname);
  if (project?.params.id) return { kind: 'project', id: project.params.id };
  const initiative = matchPath('/initiative/:id', pathname);
  if (initiative?.params.id) return { kind: 'initiative', id: initiative.params.id };
  return null;
}

/** The current page's context with a display label (from the page's own, already cached, query). */
export function useAgentContext(): AgentContext | null {
  const { pathname } = useLocation();
  const trpc = useTRPC();
  const ctx = routeContext(pathname);
  const issue = useQuery({
    ...trpc.issue.get.queryOptions({ ref: ctx?.id ?? '' }),
    enabled: ctx?.kind === 'issue',
  });
  const project = useQuery({
    ...trpc.project.get.queryOptions({ id: ctx?.id ?? '' }),
    enabled: ctx?.kind === 'project',
  });
  const initiative = useQuery({
    ...trpc.initiative.get.queryOptions({ id: ctx?.id ?? '' }),
    enabled: ctx?.kind === 'initiative',
  });
  if (!ctx) return null;
  const label =
    ctx.kind === 'issue'
      ? issue.data
        ? `${issue.data.identifier} ${issue.data.title}`
        : ctx.id
      : ctx.kind === 'project'
        ? (project.data?.name ?? 'This project')
        : (initiative.data?.name ?? 'This initiative');
  return { ...ctx, label };
}
