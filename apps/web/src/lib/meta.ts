export const PRIORITIES = [
  { value: 0, label: 'No priority' },
  { value: 1, label: 'Urgent' },
  { value: 2, label: 'High' },
  { value: 3, label: 'Medium' },
  { value: 4, label: 'Low' },
] as const;

// Display order of status groups in list views.
export const STATE_TYPE_ORDER = [
  'triage',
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

// An initiative's status (`initiative_status` in the DB), Linear's names. Also the display order of
// the groups on the initiatives page (`INITIATIVE_STATUS_ORDER`).
export const INITIATIVE_STATUSES = [
  { value: 'proposed', label: 'Proposed' },
  { value: 'planned', label: 'Planned' },
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
  { value: 'canceled', label: 'Canceled' },
] as const;

export type InitiativeStatus = (typeof INITIATIVE_STATUSES)[number]['value'];

export const INITIATIVE_STATUS_ORDER: InitiativeStatus[] = [
  'active',
  'planned',
  'proposed',
  'completed',
  'canceled',
];

// A project update's health (`project_health` in the DB). Colors are existing theme tokens:
// green, orange and red.
export const PROJECT_HEALTHS = [
  { value: 'on_track', label: 'On track', text: 'text-completed' },
  { value: 'at_risk', label: 'At risk', text: 'text-urgent' },
  { value: 'off_track', label: 'Off track', text: 'text-destructive' },
] as const;

export type ProjectHealth = (typeof PROJECT_HEALTHS)[number]['value'];

export const healthMeta = (health: ProjectHealth) =>
  PROJECT_HEALTHS.find((h) => h.value === health)!;

// A recurring issue template's schedule unit (`recurrence_unit` in the DB).
export const RECURRENCE_UNITS = [
  { value: 'day', label: 'day' },
  { value: 'week', label: 'week' },
  { value: 'month', label: 'month' },
  { value: 'year', label: 'year' },
] as const;

export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number]['value'];
