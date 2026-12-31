import { history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import type { Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { Strikethrough, TaskList } from '@lezer/markdown';
import { markdownFormatKeymap, markdownListKeymap } from './keymap';
import { markdownLiveDecorations } from './liveDecorations';
import { mentionExtension, type MentionItem, type RenderChip } from './mentions';
import { markdownEditorHighlightStyle, markdownEditorTheme } from './theme';

/**
 * Everything needed to turn a bare `EditorState` into the live-formatting markdown editor.
 * Placeholder/aria-label aren't included here — some call sites change them after mount (e.g.
 * `ProjectActivity`'s composer switches wording with its Comment/Update tabs), so `MarkdownEditor`
 * holds those in their own `Compartment`s instead of baking them into this fixed extension set.
 */
export function markdownExtensions(mentions?: {
  load: () => Promise<MentionItem[]>;
  navigate: (path: string) => void;
  openNewTab: (path: string) => void;
  renderChip?: RenderChip;
}): Extension[] {
  return [
    markdown({ extensions: [Strikethrough, TaskList] }),
    history(),
    keymap.of(historyKeymap),
    markdownListKeymap,
    markdownFormatKeymap,
    markdownLiveDecorations,
    mentions
      ? mentionExtension(mentions.load, mentions.navigate, mentions.openNewTab, mentions.renderChip)
      : [],
    markdownEditorTheme,
    markdownEditorHighlightStyle,
    EditorView.lineWrapping,
    // CodeMirror's content DOM hard-codes these off by default, unlike a native <textarea>.
    EditorView.contentAttributes.of({
      spellcheck: 'true',
      autocorrect: 'on',
      autocapitalize: 'sentences',
    }),
  ];
}
