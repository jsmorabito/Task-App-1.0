import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRelationShortcuts } from '../components/IssueRelations';
import { useFavoriteToggle } from './favorites';
import { SHORTCUTS } from './shortcuts';
import { toast } from './toast';
import { useTRPC, useTRPCClient } from './trpc';
import { useShortcut } from './useShortcut';
import { appUrl } from './workspace';

type ShortcutIssue = {
  id: string;
  identifier: string;
  title: string;
  dueDate: string | null;
  description?: string | null;
};

export const copyText = (text: string, what: string) =>
  navigator.clipboard.writeText(text).then(
    () => toast(`Copied ${what}`),
    () => toast.error(`Couldn't copy ${what}`),
  );

export const issueUrl = (identifier: string) => appUrl(`/issue/${identifier}`);

/** Linear's branch name, minus the user: `tsk-12-fix-the-login-page`. */
export function branchName(issue: { identifier: string; title: string }) {
  const slug = issue.title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50)
    .replace(/-$/, '');
  return slug ? `${issue.identifier.toLowerCase()}-${slug}` : issue.identifier.toLowerCase();
}

/** "Copy everything as Markdown": a linked heading, then the description when there is one. */
export function issueMarkdown(issue: ShortcutIssue) {
  const link = `[${issue.identifier} ${issue.title}](${issueUrl(issue.identifier)})`;
  return issue.description?.trim() ? `# ${link}\n\n${issue.description.trim()}\n` : link;
}

/**
 * The shortcuts that act on one issue wherever it is — its page, or the selected row of a list or
 * board: copy (⌘. ⌘⇧. ⌘⇧, ⌘⇧' ⌘⌥C), favorite (⌥F), remove the due date (⌘⇧D), delete (⌘⌫,
 * with an Undo toast) and "Mark as" (M then B / X / R / M). `issue` null (nothing selected) binds nothing. Status / priority and the
 * rest of the page's own shortcuts are bound by the page (`useListNavigation` for rows).
 */
export function useIssueShortcuts(
  issue: ShortcutIssue | null | undefined,
  /** The issue's own page: results show there, so nothing is announced in a toast. */
  { onPage = false }: { onPage?: boolean } = {},
) {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const favorite = useFavoriteToggle('issue', issue?.id);
  const enabled = !!issue;

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
      queryClient.invalidateQueries(trpc.inbox.pathFilter()),
    ]);
  const update = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't update issue" },
      onSuccess: refresh,
    }),
  );
  const remove = useMutation(
    trpc.issue.delete.mutationOptions({
      meta: { errorToast: "Couldn't delete the issue" },
      onSuccess: (_, { ref }) => {
        // `ref` is the identifier it was deleted by: by now `issue` may be another row (lists pass
        // the hovered one).
        toast(`${ref} moved to the trash`, {
          action: {
            label: 'Undo',
            onClick: () =>
              void client.issue.restore
                .mutate({ ref })
                .then(refresh, (error) =>
                  toast.error("Couldn't restore the issue", { description: String(error) }),
                ),
          },
        });
        return refresh();
      },
    }),
  );

  const on = { enabled };
  useShortcut(SHORTCUTS.copyId, () => issue && copyText(issue.identifier, 'ID'), on);
  useShortcut(SHORTCUTS.copyBranch, () => issue && copyText(branchName(issue), 'branch name'), on);
  useShortcut(SHORTCUTS.copyUrl, () => issue && copyText(issueUrl(issue.identifier), 'link'), on);
  useShortcut(SHORTCUTS.copyTitle, () => issue && copyText(issue.title, 'title'), on);
  useShortcut(
    SHORTCUTS.copyMarkdown,
    () => issue && copyText(issueMarkdown(issue), 'as Markdown'),
    on,
  );
  useShortcut(SHORTCUTS.favorite, favorite.toggle, on);
  useShortcut(
    SHORTCUTS.removeDueDate,
    () =>
      issue?.dueDate &&
      // A time only means something alongside a date.
      update.mutate({ ref: issue.id, patch: { dueDate: null, dueTime: null } }),
    on,
  );
  useShortcut(SHORTCUTS.deleteIssue, () => issue && remove.mutate({ ref: issue.identifier }), on);
  useRelationShortcuts(issue, { announce: !onPage });
}
