import { Prec } from '@codemirror/state';
import { type EditorView, keymap } from '@codemirror/view';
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
  ]),
);
