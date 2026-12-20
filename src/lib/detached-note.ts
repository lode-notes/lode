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

interface ProjectWindow {
  kind: 'project';
  vault: string;
  note?: string;
}

type WindowTransfer = DetachedNote | ProjectWindow;

const storageKey = (token: string) => `lode.detach-note.${token}`;
const timeout = 30_000;
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function windowTransferToken(hash: string, kind: 'detached' | 'project') {
  const prefix = `#${kind}=`;
  const token = hash.startsWith(prefix) ? hash.slice(prefix.length) : '';
  return uuid.test(token) ? token : undefined;
}

export function readWindowTransfer(token: string): WindowTransfer | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(token)) ?? 'null');
    const request = data?.request as Partial<DetachedNote> & { kind?: unknown; note?: unknown } | undefined;
    if (!request || !Number.isFinite(data.expires) || data.expires < Date.now()) return;
    if (request.kind === 'project') {
      if (typeof request.vault !== 'string' || !request.vault ||
        (request.note !== undefined && (typeof request.note !== 'string' || !request.note))) return;
      return { kind: 'project', vault: request.vault, note: request.note };
    }
    if ((request.vault !== null && typeof request.vault !== 'string') || !request.view || !noteViews.includes(request.view) ||
      typeof request.tab?.path !== 'string' || !safeRelative(request.tab.path)) return;
    const location = request.tab.pendingLocation;
    const pendingLocation = location && typeof location.id === 'string' && location.id && location.id.length <= 4096 &&
      (location.kind === 'heading' || location.kind === 'block' && /^[a-z\d-]+$/i.test(location.id) ||
        location.kind === 'symbol' && Number.isSafeInteger(location.from) && Number.isSafeInteger(location.to) &&
        Number.isSafeInteger(location.anchorOffset) && location.anchorOffset >= 0 && location.anchorOffset <= 32 &&
        location.from >= location.anchorOffset && location.to > location.from && typeof location.anchor === 'string' &&
        location.anchor.length >= location.anchorOffset + location.to - location.from) ? location : undefined;
    return { vault: request.vault, view: request.view, tab: { path: request.tab.path, pinned: request.tab.pinned === true, pendingLocation } };
  } catch { return; }
}

export function reportWindowTransfer(token: string, result: true | string) {
  const key = storageKey(token);
  if (!localStorage.getItem(key)) return false;
  localStorage.setItem(key, JSON.stringify({ result }));
  return true;
}

export function launchDetachedNote(request: DetachedNote, desktop: boolean) {
  return launchWindow(request, desktop);
}

export function launchProjectWindow(vault: string, note?: string) {
  return launchWindow({ kind: 'project', vault, note }, true);
}

async function launchWindow(request: WindowTransfer, desktop: boolean) {
  const note = 'tab' in request;
  const token = crypto.randomUUID();
  const key = storageKey(token);
  const expires = Date.now() + timeout;
  let popup: Window | null = null;
  localStorage.setItem(key, JSON.stringify({ request, expires }));
  try {
    if (desktop) await invoke(note ? 'open_detached_note' : 'open_project_window', { token });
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
    throw new Error(`The new ${note ? 'note' : 'project'} window did not finish opening.`);
  } catch (error) {
    popup?.close();
    throw error;
  } finally { localStorage.removeItem(key); }
}
