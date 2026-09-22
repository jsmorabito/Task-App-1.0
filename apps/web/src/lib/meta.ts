export const PRIORITIES = [
  { value: 0, label: 'No priority' },
  { value: 1, label: 'Urgent' },
  { value: 2, label: 'High' },
  { value: 3, label: 'Medium' },
  { value: 4, label: 'Low' },
] as const;

// Display order of status groups in list views.
export const STATE_TYPE_ORDER = [
  'started',
  'unstarted',
  'backlog',
  'completed',
  'canceled',
] as const;

export type StateType = (typeof STATE_TYPE_ORDER)[number];

// A project's own status (`project_status` in the DB) — distinct from an issue's workflow state.
export const PROJECT_STATUSES = [
  { value: 'planned', label: 'Planned' },
  { value: 'started', label: 'Started' },
  { value: 'paused', label: 'Paused' },
  { value: 'completed', label: 'Completed' },
  { value: 'canceled', label: 'Canceled' },
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number]['value'];
