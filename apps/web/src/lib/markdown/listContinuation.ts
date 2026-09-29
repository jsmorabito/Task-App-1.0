/**
 * What pressing Enter should do inside a markdown list item. Pure so it's unit-testable without
 * CodeMirror: `keymap.ts` supplies `lineText`/`cursorCh` from the live document and applies the
 * result as a transaction.
 */
export type ListContinuation =
  { insert: string; deleteMarker?: never } | { insert?: never; deleteMarker: true };

const LIST_ITEM = /^(\s*)([-*+]|\d+\.)(\s+)(\[[ xX]\]\s+)?/;

/**
 * `lineText` is the full text of the line the cursor is on; `cursorCh` is the cursor's column
 * within it. Returns `null` when the line isn't a list item (Enter should behave normally).
 */
export function continueList(lineText: string, cursorCh: number): ListContinuation | null {
  const match = LIST_ITEM.exec(lineText);
  if (!match) return null;

  const [marker, indent, bullet, gap, task] = match;
  // Enter must be pressed after the marker (splitting list-item text should behave normally).
  if (cursorCh < marker.length) return null;

  const rest = lineText.slice(marker.length);
  if (rest.trim() === '') {
    // Enter on an empty item exits the list instead of continuing it.
    return { deleteMarker: true };
  }

  const nextBullet = /^\d+\.$/.test(bullet) ? `${parseInt(bullet, 10) + 1}.` : bullet;
  const nextTask = task ? '[ ] ' : '';
  return { insert: `\n${indent}${nextBullet}${gap}${nextTask}` };
}
