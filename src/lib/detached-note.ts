import { invoke } from '@tauri-apps/api/core';
import { noteViews } from './layout';
import type { NoteView } from './layout';
import { safeRelative } from './paths';
import type { NoteTab } from './note-tabs';

interface DetachedNote {
  tab: NoteTab;
  vault: string | null;
  view: NoteView;
}

const storageKey = (token: string) => `lode.detach-note.${token}`;
const timeout = 30_000;
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function detachedNoteToken(hash: string) {
  const token = hash.startsWith('#detached=') ? hash.slice(10) : '';
  return uuid.test(token) ? token : undefined;
}

export function readDetachedNote(token: string): DetachedNote | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(token)) ?? 'null');
    const request = data?.request as Partial<DetachedNote> | undefined;
    if (!request || !Number.isFinite(data.expires) || data.expires < Date.now() ||
      (request.vault !== null && typeof request.vault !== 'string') || !request.view || !noteViews.includes(request.view) ||
      typeof request.tab?.path !== 'string' || !safeRelative(request.tab.path)) return;
    return { vault: request.vault, view: request.view, tab: { path: request.tab.path, pinned: request.tab.pinned === true } };
  } catch { return; }
}

export function reportDetachedNote(token: string, result: true | string) {
  const key = storageKey(token);
  if (!localStorage.getItem(key)) return false;
  localStorage.setItem(key, JSON.stringify({ result }));
  return true;
}

export async function launchDetachedNote(request: DetachedNote, desktop: boolean) {
  const token = crypto.randomUUID();
  const key = storageKey(token);
  const expires = Date.now() + timeout;
  let popup: Window | null = null;
  localStorage.setItem(key, JSON.stringify({ request, expires }));
  try {
    if (desktop) await invoke('open_detached_note', { token });
    else {
      const url = new URL(location.href);
      url.hash = `detached=${token}`;
      popup = window.open(url, `lode-note-${token}`, 'popup,width=920,height=700');
      if (!popup) throw new Error('The browser blocked the new note window.');
    }
    while (Date.now() < expires && !popup?.closed) {
      const result: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')?.result;
      if (result === true) return;
      if (typeof result === 'string') throw new Error(result);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('The new note window did not finish opening.');
  } catch (error) {
    popup?.close();
    throw error;
  } finally { localStorage.removeItem(key); }
}
