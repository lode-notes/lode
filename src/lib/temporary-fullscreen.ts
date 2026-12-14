interface FullscreenWindow {
  isFullscreen(): Promise<boolean>;
  setFullscreen(fullscreen: boolean): Promise<void>;
}

export async function enterTemporaryFullscreen(element: HTMLElement, desktopWindow?: FullscreenWindow) {
  if (desktopWindow) {
    if (await desktopWindow.isFullscreen()) return;
    await desktopWindow.setFullscreen(true);
    return () => desktopWindow.setFullscreen(false);
  }

  await element.requestFullscreen();
  return async () => {
    const document = element.ownerDocument;
    if (document.fullscreenElement === element) await document.exitFullscreen();
  };
}
