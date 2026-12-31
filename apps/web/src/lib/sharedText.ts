/** As the editor holds it: CodeMirror turns every line ending into `\n`. */
export const editorText = (text: string) => text.replace(/\r\n?/g, '\n');

/**
 * A text field several people can have open: what it holds against the saved text it started from
 * (`base`). It never puts back text somebody else has replaced: untouched, it follows the saved text;
 * edited, it sends its `base` along, and the server refuses the save if that is no longer the saved one.
 * `base` keeps the saved text's own line endings, for the server; comparing with the field ignores them.
 */
export class SharedText {
  private saving: Promise<void> = Promise.resolve();
  private pending = 0;
  /** What this field saved since `pending` was last 0. */
  private mine = new Set<string>();
  /** The saved text that arrived meanwhile. */
  private late: string | null = null;

  constructor(
    private base: string,
    private readonly save: (text: string, base: string) => Promise<unknown>,
    private readonly onError: (error: unknown, text: string) => void,
    /** Somebody else's text arrived during a save that is now over: ask `incoming` about it again. */
    private readonly onLate: (saved: string) => void = () => {},
  ) {}

  /** The saved text is now `saved` and the field holds `text`: what to show instead, or null. */
  incoming(saved: string, text: string): string | null {
    if (this.pending) {
      // `base` is about to change, so whether the field is untouched can't be told yet: an edit undone
      // during its own save looks like it.
      this.late = saved;
      return null;
    }
    const next = editorText(saved);
    if (next !== text && text !== editorText(this.base)) return null; // being edited: the next save finds out
    this.base = saved;
    return next === text ? null : next;
  }

  /** The person took the saved text over their own, or theirs was saved some other way. */
  settle(saved: string) {
    this.base = saved;
  }

  /** Saves what changed, one save at a time: the next one starts from what the last one saved. */
  commit(text: string): Promise<void> {
    this.pending++;
    this.saving = this.saving.then(async () => {
      try {
        if (text === editorText(this.base)) return;
        this.mine.add(text);
        await this.save(text, this.base);
        this.base = text;
      } catch (error) {
        this.onError(error, text);
      } finally {
        if (--this.pending === 0) this.settled();
      }
    });
    return this.saving;
  }

  private settled() {
    const { late, mine } = this;
    this.late = null;
    this.mine = new Set();
    // One's own save coming back is no news.
    if (late !== null && !mine.has(late)) this.onLate(late);
  }
}

/** The smallest single replacement that turns `from` into `to`, so a cursor outside it stays put. */
export function smallestChange(from: string, to: string) {
  const shorter = Math.min(from.length, to.length);
  let start = 0;
  while (start < shorter && from[start] === to[start]) start++;
  let end = 0;
  while (end < shorter - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end++;
  return { from: start, to: from.length - end, insert: to.slice(start, to.length - end) };
}
