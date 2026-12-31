import { workspaceKey } from './workspace';

/** Issues opened here, newest first, per browser and workspace: the issue search's empty state. */
const KEY = workspaceKey('recent-issues');
const MAX = 12;

export function getRecentIssueIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function recordRecentIssue(id: string) {
  try {
    const next = [id, ...getRecentIssueIds().filter((x) => x !== id)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // localStorage may be unavailable (private mode); recents just won't persist.
  }
}
