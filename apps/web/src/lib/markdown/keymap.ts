import { Prec } from '@codemirror/state';
import { type EditorView, keymap } from '@codemirror/view';
import { commands, run } from './formatting';
import { INDENT_UNIT, isListLine, outdentAmount } from './listIndent';
import { continueList } from './listContinuation';

/**
 * `Prec.high` so this always wins over `@codemirror/commands`'s default Enter binding,
 * regardless of extension array order.
 */
export const markdownListKeymap = Prec.high(
  keymap.of([
    {
      key: 'Enter',
      run(view: EditorView) {
        const sel = view.state.selection.main;
        const line = view.state.doc.lineAt(sel.head);
        // A selection spanning multiple lines isn't a list-continuation case — fall through to
        // the default Enter binding, which already replaces it correctly.
        if (line.from > sel.from || line.to < sel.to) return false;

        // Evaluate continuation against the line as it will read *after* the selection (if any)
        // is deleted, so an active selection is replaced like Enter does everywhere else instead
        // of being left untouched next to the new list marker.
        const from = sel.from - line.from;
        const to = sel.to - line.from;
        const lineTextAfter = line.text.slice(0, from) + line.text.slice(to);
        const result = continueList(lineTextAfter, from);
        if (!result) return false;

        if (result.deleteMarker) {
          view.dispatch({ changes: { from: line.from, to: sel.to, insert: '' } });
        } else {
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: result.insert },
            selection: { anchor: sel.from + result.insert.length },
          });
        }
        return true;
      },
    },
    {
      key: 'Tab',
      run(view: EditorView) {
        const { state } = view;
        const changes: { from: number; to: number; insert: string }[] = [];
        for (const range of state.selection.ranges) {
          const fromLine = state.doc.lineAt(range.from).number;
          const toLine = state.doc.lineAt(range.to).number;
          for (let n = fromLine; n <= toLine; n++) {
            const line = state.doc.line(n);
            if (isListLine(line.text))
              changes.push({ from: line.from, to: line.from, insert: INDENT_UNIT });
          }
        }
        // Not on a list line: fall through, so Tab still moves focus like a plain field would
        // (nothing else on this keymap binds it — there's no `indentWithTab` in the extension set).
        if (changes.length === 0) return false;
        view.dispatch({ changes });
        return true;
      },
    },
    {
      key: 'Shift-Tab',
      run(view: EditorView) {
        const { state } = view;
        const changes: { from: number; to: number; insert: string }[] = [];
        for (const range of state.selection.ranges) {
          const fromLine = state.doc.lineAt(range.from).number;
          const toLine = state.doc.lineAt(range.to).number;
          for (let n = fromLine; n <= toLine; n++) {
            const line = state.doc.line(n);
            const amount = outdentAmount(line.text);
            if (amount > 0) changes.push({ from: line.from, to: line.from + amount, insert: '' });
          }
        }
        if (changes.length === 0) return false;
        view.dispatch({ changes });
        return true;
      },
    },
  ]),
);

/** Formatting shortcuts (listed in the `?` sheet, `lib/shortcuts.ts`), same commands as the toolbar. */
export const markdownFormatKeymap = keymap.of([
  { key: 'Mod-b', run: (v) => run(v, commands.bold) },
  { key: 'Mod-i', run: (v) => run(v, commands.italic) },
  { key: 'Mod-e', run: (v) => run(v, commands.code) },
  { key: 'Mod-Shift-x', run: (v) => run(v, commands.strike) },
  // Linear's numbers: 7 checklist, 8 bulleted, 9 numbered.
  { key: 'Mod-Shift-7', run: (v) => run(v, commands.task) },
  { key: 'Mod-Shift-8', run: (v) => run(v, commands.bullet) },
  { key: 'Mod-Shift-9', run: (v) => run(v, commands.ordered) },
  { key: 'Alt-Shift-.', run: (v) => run(v, commands.quote) },
  // With text selected only: an empty ⌘K opens the command palette (see `Layout`).
  { key: 'Mod-k', run: (v) => !v.state.selection.main.empty && run(v, commands.link) },
  // Only on a list line (the command returns null elsewhere), so Tab still leaves the field.
  { key: 'Tab', run: (v) => run(v, commands.indent) },
  { key: 'Shift-Tab', run: (v) => run(v, commands.outdent) },
]);
