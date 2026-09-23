import { useEffect, useState } from 'react';

// Input types that don't bring up the on-screen keyboard.
const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'range',
  'color',
  'button',
  'submit',
  'reset',
  'file',
  'date',
  'time',
  'datetime-local',
  'month',
  'week',
]);

function isTextEntry(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  return el instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.has(el.type);
}

/**
 * The text field that has focus, or null. The web has no "keyboard shown" event, so this stands in
 * for it on phones: floating bars hide while it is set (`BottomTabBar`), or while it is set to a
 * field other than their own (the issue page's comment composer).
 */
export function useFocusedTextField() {
  const [field, setField] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => isTextEntry(e.target) && setField(e.target);
    const onFocusOut = (e: FocusEvent) => isTextEntry(e.target) && setField(null);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);
  return field;
}
