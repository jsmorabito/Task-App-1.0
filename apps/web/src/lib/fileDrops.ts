/** A file dropped where nothing takes it would open in place of the app, and whatever was being typed
 * would be gone. Only editors and file fields take one. */
export function installFileDropGuard() {
  const isFile = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  const over = (e: DragEvent, selector: string) =>
    e.target instanceof Element && !!e.target.closest(selector);

  window.addEventListener('dragover', (e) => {
    if (e.defaultPrevented || !isFile(e) || over(e, 'input[type="file"]')) return;
    e.preventDefault();
    // Said here because an image drawn in an editor isn't editable, so the browser would refuse it.
    if (!over(e, '.cm-content[contenteditable="true"]')) e.dataTransfer!.dropEffect = 'none';
  });
  window.addEventListener('drop', (e) => {
    if (isFile(e) && !over(e, 'input[type="file"]')) e.preventDefault();
  });
}
