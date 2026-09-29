/** Flips a GFM task marker (`[ ]` <-> `[x]`) in a line's text, or `null` if it has none. */
export function toggleTaskMarker(lineText: string): string | null {
  const match = /\[([ xX])\]/.exec(lineText);
  if (!match) return null;
  const replacement = match[1] === ' ' ? '[x]' : '[ ]';
  return (
    lineText.slice(0, match.index) + replacement + lineText.slice(match.index + match[0].length)
  );
}
