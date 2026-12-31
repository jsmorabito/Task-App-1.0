import { useRole, useSession } from './auth';
import { SETTINGS_GROUPS } from './settingsPages';

/** The groups with the pages this person has. */
export function useSettingsGroups() {
  const { isAdmin, isServerOwner } = useRole();
  const signIn = !!useSession()?.authEnabled;
  const has = { admin: isAdmin, serverOwner: isServerOwner, signIn };
  return SETTINGS_GROUPS.map((group) => ({
    ...group,
    pages: group.pages.filter((page) => !page.only || has[page.only]),
  })).filter((group) => group.pages.length > 0);
}
