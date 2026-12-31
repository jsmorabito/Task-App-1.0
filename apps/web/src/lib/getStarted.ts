import { useSyncExternalStore } from 'react';
import { workspaceKey } from './workspace';

/** Set in the browser that created a workspace's first issue: its first steps stay above the list. */
export const GET_STARTED_KEY = workspaceKey('get-started');

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

const read = () => {
  try {
    return localStorage.getItem(GET_STARTED_KEY) !== null;
  } catch {
    return false;
  }
};

export const getStarted = {
  keep() {
    try {
      localStorage.setItem(GET_STARTED_KEY, '1');
    } catch {
      // Storage off: they go with the first issue.
    }
    changed();
  },
  dismiss() {
    try {
      localStorage.removeItem(GET_STARTED_KEY);
    } catch {
      // As above.
    }
    changed();
  },
};

export const useGetStarted = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, read);
