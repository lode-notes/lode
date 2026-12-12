const key = 'lode.plugin.reading-highlight-sync.v1';

export const loadReadingHighlightSync = () => import('./reading-highlight-sync/ReadingHighlightSync.svelte');
export const loadReadingHighlightSession = () => import('./reading-highlight-sync/session.svelte');

export function readingHighlightSyncInstalled() {
  try { return localStorage.getItem(key) === 'installed'; }
  catch { return false; }
}

export function setReadingHighlightSyncInstalled(installed: boolean) {
  if (installed) localStorage.setItem(key, 'installed');
  else localStorage.removeItem(key);
}
