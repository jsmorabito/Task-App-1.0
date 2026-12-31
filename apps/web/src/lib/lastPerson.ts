// People may share a browser. What it keeps for a workspace (open chats, open pages, recent issues) is
// the last person's, so somebody else signing in starts without it. Theme and sidebar size stay.
import { agentPanel } from './agentPanel';
import { GET_STARTED_KEY } from './getStarted';
import { RECENT_ISSUES_KEY } from './recentIssues';
import { TABS_KEY } from './tabs';
import { workspaceKey } from './workspace';

const KEY = workspaceKey('last-person');

function read() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

let last = read();

/** Called with who is signed in, before anything of the app shows. */
export function nowUsing(user: { id: string; isServerOwner: boolean }) {
  if (last === user.id) return;
  // Nobody noted yet: what is stored is from before this was kept, and most likely the server owner's.
  const theirs = last === null && user.isServerOwner;
  last = user.id;
  try {
    localStorage.setItem(KEY, user.id);
    if (!theirs)
      for (const key of [TABS_KEY, RECENT_ISSUES_KEY, GET_STARTED_KEY])
        localStorage.removeItem(key);
  } catch {
    // Storage off: only what is in memory is left to forget, below.
  }
  if (!theirs) agentPanel.reset();
}
