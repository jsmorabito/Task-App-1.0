import type { MentionItem } from '../lib/markdown/mentions';
import { InitiativeStatusIcon, ProjectStatusIcon, StatusIcon } from './Icons';

/** An issue / project / initiative mention inside markdown text: status icon, identifier, title. */
export function MentionChip({ item, fallback }: { item?: MentionItem; fallback: string }) {
  if (!item) return <span className="truncate">{fallback}</span>;
  if (item.kind === 'person') return <span className="truncate">@{item.label}</span>;
  const status = item.status;
  return (
    <>
      {status && (
        <span className="flex size-3.5 shrink-0 items-center justify-center">
          {item.kind === 'issue' ? (
            <StatusIcon type={status as Parameters<typeof StatusIcon>[0]['type']} />
          ) : item.kind === 'project' ? (
            <ProjectStatusIcon
              status={status as Parameters<typeof ProjectStatusIcon>[0]['status']}
            />
          ) : (
            <InitiativeStatusIcon
              status={status as Parameters<typeof InitiativeStatusIcon>[0]['status']}
            />
          )}
        </span>
      )}
      {item.kind === 'issue' && (
        <span className="shrink-0 text-muted-foreground">{item.label}</span>
      )}
      <span className="truncate">{item.kind === 'issue' ? item.detail : item.label}</span>
    </>
  );
}
