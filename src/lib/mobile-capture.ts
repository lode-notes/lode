import { invoke } from '@tauri-apps/api/core';

export type SharedCapture = { id: string; text: string; files?: string[] };

export type MobileCaptureDraft = {
  id: string;
  project: string | null;
  text: string;
  destination?: string;
  files?: { name: string; path?: string }[];
  finished?: boolean;
};

export const hasCaptureContent = (draft: MobileCaptureDraft) => Boolean(draft.text.trim() || draft.files?.length);
export async function readSharedCaptureFile(id: string, index: number) {
  const bytes = await invoke<ArrayBuffer | number[]>('shared_captures', { file: [id, index] });
  return bytes instanceof ArrayBuffer ? bytes : Uint8Array.from(bytes).buffer;
}

export type DirectCaptureShortcut = { project: string; token: string };

export const captureDraftsKey = 'lode.mobile-capture-drafts.v1';
export const captureShortcutKey = 'lode.mobile-capture-shortcut.v1';
export const captureDestinationKey = (project: string) => `lode.mobile-capture-destination.v1:${project}`;

export function loadCaptureDrafts(): MobileCaptureDraft[] {
  try {
    const drafts: MobileCaptureDraft[] = JSON.parse(localStorage.getItem(captureDraftsKey) ?? '[]');
    return drafts.filter((draft) => draft && typeof draft.id === 'string' && typeof draft.text === 'string' &&
      (draft.project === null || typeof draft.project === 'string') &&
      (draft.destination === undefined || typeof draft.destination === 'string'));
  } catch { return []; }
}

export function loadDirectCaptureShortcut(): DirectCaptureShortcut | undefined {
  try {
    const shortcut = JSON.parse(localStorage.getItem(captureShortcutKey) ?? 'null');
    if (typeof shortcut?.project === 'string' && typeof shortcut.token === 'string') return shortcut;
  } catch { /* An unreadable preference does not enable a shortcut. */ }
}
