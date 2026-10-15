import type { DragEvent } from 'react';

/**
 * Dragging an issue row out of a list (native HTML drag and drop, not dnd-kit: the drop targets —
 * the sidebar's teams — live outside any list's DndContext). The payload is a private MIME type, so
 * nothing else on the page reacts to it. `dragover` can't read the payload, only its types, so the
 * dragged issue is also kept here for targets that must refuse it (its own team).
 */
export const ISSUE_DRAG_TYPE = 'application/x-task-app-issue';

export type DraggedIssue = { id: string; identifier: string; teamId: string };

let current: DraggedIssue | null = null;

export function draggedIssue() {
  return current;
}

export function startIssueDrag(e: DragEvent<HTMLElement>, issue: DraggedIssue) {
  current = issue;
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData(ISSUE_DRAG_TYPE, JSON.stringify(issue));
  e.dataTransfer.setData('text/plain', issue.identifier);
  // The whole row as the ghost, not just the link the press happened to land on.
  e.dataTransfer.setDragImage(e.currentTarget, 16, e.currentTarget.offsetHeight / 2);
}

export function endIssueDrag() {
  current = null;
}

export function isIssueDrag(e: DragEvent) {
  return e.dataTransfer.types.includes(ISSUE_DRAG_TYPE);
}

export function readIssueDrag(e: DragEvent): DraggedIssue | null {
  try {
    return JSON.parse(e.dataTransfer.getData(ISSUE_DRAG_TYPE)) as DraggedIssue;
  } catch {
    return null;
  }
}
