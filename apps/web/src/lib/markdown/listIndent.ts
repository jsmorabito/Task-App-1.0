const LIST_LINE = /^(\s*)([-*+]|\d+\.)(\s+)/;

/**
 * 4 spaces safely exceeds the content column of both a bullet marker ("- ", column 2) and an
 * ordered one ("1. ", column 3), so CommonMark always treats the indented line as nested under
 * whichever marker precedes it, regardless of marker width.
 */
const INDENT_UNIT = '    ';

/** Whether `lineText` is a list item (so Tab should indent it rather than do its default thing). */
export function isListLine(lineText: string): boolean {
  return LIST_LINE.test(lineText);
}

/** How many leading characters Shift-Tab should remove from a list-item line, 0 if none/not a list line. */
export function outdentAmount(lineText: string): number {
  const match = LIST_LINE.exec(lineText);
  if (!match) return 0;
  return Math.min(INDENT_UNIT.length, match[1].length);
}

export { INDENT_UNIT };
