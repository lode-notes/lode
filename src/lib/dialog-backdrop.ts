export function dismissOnBackdrop(dialog: HTMLDialogElement) {
  if ('closedBy' in HTMLDialogElement.prototype) {
    dialog.setAttribute('closedby', 'any');
    return;
  }

  let backdropPointer: number | undefined;

  function isBackdrop(event: PointerEvent) {
    if (event.target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
  }

  function pointerDown(event: PointerEvent) {
    if (event.isPrimary) {
      backdropPointer = event.button === 0 && isBackdrop(event) ? event.pointerId : undefined;
    }
  }

  function pointerUp(event: PointerEvent) {
    if (backdropPointer !== event.pointerId) return;
    backdropPointer = undefined;
    if (dialog.open && isBackdrop(event) && dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) {
      dialog.close();
    }
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  dialog.addEventListener('pointerdown', pointerDown, { signal });
  dialog.addEventListener('pointerup', pointerUp, { signal });
  dialog.addEventListener('pointercancel', () => { backdropPointer = undefined; }, { signal });
  return { destroy: () => listeners.abort() };
}
