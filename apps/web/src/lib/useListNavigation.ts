import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from 'react';
import { useLocation } from 'react-router';
import { shortcutsSuspended } from './shortcuts';

export type RowPicker = 'status' | 'priority' | 'labels' | 'assignee';

/**
 * What to bring back when the user returns to a list with Back/Forward, keyed by history entry
 * (`location.key`): a fresh navigation to the same list is a new entry, so it starts clean.
 * Lives in memory, so a reload starts clean too.
 */
const memory = new Map<string, { selectedId: string | null; scrollTop: number }>();
const MEMORY_LIMIT = 50;
const NO_IDS: string[] = [];

/** How long after a keyboard action the list keeps the selected row in view (see `followUntil`). */
const FOLLOW_MS = 3000;

function remember(key: string, value: { selectedId: string | null; scrollTop: number }) {
  memory.delete(key); // re-insert so the oldest entry is the least recently used
  memory.set(key, value);
  if (memory.size > MEMORY_LIMIT) memory.delete(memory.keys().next().value!);
}

// Where the pointer last was. Scrolling, or a route change, under a still pointer makes the
// browser fire a mousemove at the *same* coordinates: that is not the user pointing at a row, so
// it must not steal the selection. This listener is registered on `window`, so it runs after React
// has handled the event (React listens on the root), i.e. a row sees the *previous* position.
const pointer = { x: -1, y: -1 };
if (typeof window !== 'undefined') {
  window.addEventListener('mousemove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  });
}

/** The element the page scrolls in (`<main data-scroll-container>` in `Layout`). */
const scrollContainer = () => document.querySelector<HTMLElement>('[data-scroll-container]');

/**
 * Keyboard navigation for a list of rows, Linear-style. One row is "selected":
 * `j`/`↓` and `k`/`↑` move it, `Enter`/`o` open it, `s`, `p` and `l` open its status / priority /
 * labels picker (`l` only in a list: on a board it moves right),
 * `Esc` clears it. Moving the mouse selects the row under it, so there is one highlight, not two.
 * Going Back to the list restores the selection and the scroll position.
 *
 * `ids` is the rows in the order they are displayed. Rows spread `rowProps(id)`; pickers spread
 * `pickerProps(id, kind)`. The bindings are listed in `lib/shortcuts.ts` for the `?` sheet.
 *
 * The component using this must be remounted for each history entry (`<List key={location.key}>`):
 * the saved state is read once on mount, and two routes that render the same list component would
 * otherwise share one instance, carrying the selection across a fresh navigation and ignoring the
 * state saved for the entry being returned to.
 *
 * `columns`, if given, makes it a board: `ids` is then ignored in favor of the columns' ids.
 * `j`/`k` move within a column (stopping at its ends) and `h`/`←`, `l`/`→` move to the nearest
 * non-empty column on that side, at the same position or its last card.
 *
 * `memoryKey`, if given, replaces `location.key` as the restoration identity — used by
 * `IssueListPage` so switching between browser-style tabs (`lib/tabs.tsx`) restores a tab's own
 * scroll/selection, the same as Back/Forward would, even though tab-switching always assigns a
 * fresh `location.key`.
 *
 * `scrollRef`, if given, is the element the rows scroll in (a pane of a split view) instead of
 * `<main data-scroll-container>`. `onKeySelect` runs when a key press (not the pointer) moves the
 * selection — the inbox uses it to show the newly selected issue in its preview pane.
 * `anchorId` is the row `j`/`k` move from while nothing is selected (the inbox's previewed issue,
 * so a move after archiving it, or after a deep link, continues from there, not from the top).
 */
export function useListNavigation({
  ids: listIds = NO_IDS,
  columns,
  onOpen,
  memoryKey,
  scrollRef,
  onKeySelect,
  anchorId,
}: {
  ids?: string[];
  columns?: string[][];
  onOpen: (id: string) => void;
  memoryKey?: string;
  scrollRef?: RefObject<HTMLElement | null>;
  onKeySelect?: (id: string) => void;
  anchorId?: string | null;
}) {
  const scroller = () => (scrollRef ? scrollRef.current : scrollContainer());
  const ids = useMemo(() => columns?.flat() ?? listIds, [columns, listIds]);
  const { key: locationKey } = useLocation();
  const key = memoryKey ?? locationKey;
  const [remembered] = useState(() => memory.get(key));

  const [selectedId, setSelectedId] = useState<string | null>(remembered?.selectedId ?? null);
  const [picker, setPicker] = useState<{ id: string; kind: RowPicker } | null>(null);
  // Keep the selected row in view only for a moment after a keyboard action (a move, or a picker
  // that may reorder the row). A row selected by hovering is already under the pointer, and a
  // later refetch that reorders rows must not yank the list while the user scrolls by wheel.
  const followUntil = useRef(0);
  const follow = () => {
    followUntil.current = Date.now() + FOLLOW_MS;
  };
  const scrollTop = useRef(remembered?.scrollTop ?? 0);
  const scrollPending = useRef(remembered !== undefined);

  // A row that has gone (deleted, filtered out) is no longer selected.
  const selected = selectedId !== null && ids.includes(selectedId) ? selectedId : null;
  const index = ids.indexOf(selected ?? anchorId ?? '');

  // Save on the way out. The cleanup also runs on each selection change, which just saves a value
  // the next cleanup overwrites; the last one to run (unmount) holds the final state.
  useEffect(
    () => () => remember(key, { selectedId, scrollTop: scrollTop.current }),
    [key, selectedId],
  );

  // Track the scroll offset as it changes: reading it on unmount is too late, because by then the
  // page has been replaced and the browser has clamped the offset.
  useEffect(() => {
    const el = scroller();
    if (!el) return;
    const onScroll = () => {
      // Once the rows are gone (navigating away) the offset is clamped, not scrolled by the user.
      if (el.querySelector('[data-row-id]')) scrollTop.current = el.scrollTop;
    };
    // The user is scrolling themselves: stop pulling the selection back into view.
    const stopFollowing = () => {
      followUntil.current = 0;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', stopFollowing, { passive: true });
    el.addEventListener('touchmove', stopFollowing, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', stopFollowing);
      el.removeEventListener('touchmove', stopFollowing);
    };
  }, [scrollRef]);

  // A fresh visit starts at the top: the scroll container outlives the page, so it would otherwise
  // keep the previous list's offset.
  useLayoutEffect(() => {
    if (!remembered) scroller()?.scrollTo({ top: 0 });
  }, [remembered]);

  // Restore the offset once there are rows to scroll to (before paint, so there is no flash).
  useLayoutEffect(() => {
    if (!scrollPending.current || ids.length === 0) return;
    scrollPending.current = false;
    const el = scroller();
    if (el) el.scrollTop = scrollTop.current;
  }, [ids.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (shortcutsSuspended(e.target)) return;

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const select = (id: string | null | undefined) => {
        e.preventDefault();
        if (!id) return;
        follow();
        // A picker leaves focus on its row's button (Radix returns it there when it closes). Once
        // the selection moves on, that focus is stale: it would show a ring on the wrong row.
        const active = document.activeElement as HTMLElement | null;
        if (active?.closest('[data-row-id]')) active.blur();
        setSelectedId(id);
        onKeySelect?.(id);
      };
      const move = (to: number) => select(ids[Math.min(Math.max(to, 0), ids.length - 1)]);

      // On a board, j/k stay in the selected card's column and h/l cross to a neighboring one.
      const col = columns?.findIndex((c) => selected !== null && c.includes(selected)) ?? -1;
      const moveInColumn = (by: number) => {
        const cards = columns![col];
        const at = cards.indexOf(selected!);
        select(cards[Math.min(Math.max(at + by, 0), cards.length - 1)]);
      };
      const moveAcross = (by: number) => {
        const at = columns![col].indexOf(selected!);
        for (let c = col + by; c >= 0 && c < columns!.length; c += by) {
          const cards = columns![c];
          if (cards.length) return select(cards[Math.min(at, cards.length - 1)]);
        }
        e.preventDefault();
      };

      switch (key) {
        case 'j':
        case 'ArrowDown':
          if (col !== -1) moveInColumn(1);
          else if (ids.length) move(index + 1);
          break;
        case 'k':
        case 'ArrowUp':
          if (col !== -1) moveInColumn(-1);
          else if (ids.length) move(index === -1 ? 0 : index - 1);
          break;
        case 'l':
          if (!columns) {
            if (selected === null || e.repeat) break;
            e.preventDefault();
            follow();
            setPicker({ id: selected, kind: 'labels' });
            break;
          }
        // falls through: on a board `l` moves right
        case 'h':
        case 'ArrowLeft':
        case 'ArrowRight':
          if (!columns) break;
          if (col === -1) move(0);
          else moveAcross(key === 'h' || key === 'ArrowLeft' ? -1 : 1);
          break;
        case 'Enter':
        case 'o': {
          if (selected === null) break;
          // Enter on a focused link or button belongs to that element, unless it is a stale one
          // in another row (focus is left behind when the selection moves by pointer).
          const control = (e.target as HTMLElement | null)?.closest('a, button');
          const controlRow = control?.closest('[data-row-id]')?.getAttribute('data-row-id');
          if (key === 'Enter' && control && (!controlRow || controlRow === selected)) break;
          e.preventDefault();
          onOpen(selected);
          break;
        }
        case 's':
        case 'p':
          if (selected === null || e.repeat) break;
          e.preventDefault();
          follow();
          setPicker({ id: selected, kind: key === 's' ? 'status' : 'priority' });
          break;
        case 'a':
          if (selected === null || e.repeat) break;
          e.preventDefault();
          follow();
          setPicker({ id: selected, kind: 'assignee' });
          break;
        case 'Escape':
          if (selected !== null) setSelectedId(null);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ids, columns, index, selected, onOpen, onKeySelect]);

  // Keep the selection in view: after a key press moves it, and when a change (a new status)
  // moves the row itself. `scroll-mt-*` on the row leaves room for the sticky header.
  useEffect(() => {
    if (selected === null || Date.now() > followUntil.current) return;
    document
      .querySelector(`[data-row-id="${CSS.escape(selected)}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected, index]);

  return {
    selected,
    /** Select a row from outside (a Triage page after an action moves on to the next issue). */
    select: (id: string | null) => setSelectedId(id),
    rowProps: (id: string) => ({
      'data-row-id': id,
      'data-selected': id === selected,
      onMouseMove: (e: MouseEvent) => {
        if (e.clientX === pointer.x && e.clientY === pointer.y) return;
        followUntil.current = 0;
        if (id !== selected) setSelectedId(id);
      },
    }),
    pickerProps: (id: string, kind: RowPicker) => ({
      open: picker?.id === id && picker.kind === kind,
      onOpenChange: (open: boolean) => {
        if (open) {
          setSelectedId(id);
          setPicker({ id, kind });
        } else {
          // Only clear our own: another picker may have opened in the same click.
          setPicker((cur) => (cur?.id === id && cur.kind === kind ? null : cur));
        }
      },
    }),
  };
}
