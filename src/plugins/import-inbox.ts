const key = 'lode.plugin.import-inbox.v1';

export const loadImportInbox = () => import('./import-inbox/ImportInbox.svelte');
export const loadImportInboxSession = () => import('./import-inbox/session.svelte');

export function importInboxInstalled() {
  try { return localStorage.getItem(key) === 'installed'; }
  catch { return false; }
}

export function setImportInboxInstalled(installed: boolean) {
  if (installed) localStorage.setItem(key, 'installed');
  else localStorage.removeItem(key);
}
