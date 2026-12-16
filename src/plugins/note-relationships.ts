const key = 'lode.plugin.note-relationships.v1';

export function noteRelationshipsInstalled() {
  try { return localStorage.getItem(key) === 'installed'; }
  catch { return false; }
}

export function setNoteRelationshipsInstalled(installed: boolean) {
  if (installed) localStorage.setItem(key, 'installed');
  else localStorage.removeItem(key);
}
