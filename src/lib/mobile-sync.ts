import { invoke } from '@tauri-apps/api/core';
import { diffArrays } from 'diff';
import { syncRealtime } from './sync-realtime';

const syncedNoteMaxBytes = 360 * 1024;
export const syncedNoteLimit = 'Synced notes can contain up to 360 KiB (368,640 UTF-8 bytes).';

export function syncedNoteTooLarge(text: string) {
  if (text.length > syncedNoteMaxBytes) return true;
  return text.length * 3 > syncedNoteMaxBytes && new TextEncoder().encode(text).byteLength > syncedNoteMaxBytes;
}

export type DevicePairing =
  | { step: 'request' }
  | { step: 'approve' | 'accept'; code: string; fingerprint: string };

export type DevicePairingReply = { code?: string; fingerprint?: string; expiresAt?: number; name?: string | null };
export type SyncedNoteChange = { path: string; previous: string; destination: string | null; markdown: string | null };
export type SyncedBatch = { title: string; moves: [string, string][] };

type MobileSyncAction =
  | { type: 'pair_device'; project: string; pairing: DevicePairing }
  | { type: 'local_projects' | 'local_changes' | 'cloud_projects' | 'tick' }
  | { type: 'unlock'; project: string; secret: string; recovery: boolean; name: string }
  | { type: 'name_project'; project: string; name: string }
  | { type: 'notes' | 'folders' | 'attachments' | 'attachment_progress' | 'cancel_attachment' | 'queued_edits' | 'verify_sync'; project: string }
  | { type: 'change_folder'; project: string; from: string | null; to: string | null }
  | { type: 'batch_notes'; project: string; title: string; changes: (SyncedNoteChange & { item: string })[] }
  | { type: 'undo_batch'; project: string; redo: boolean }
  | { type: 'export_project'; project: string; name: string }
  | { type: 'list_project_backups'; project: string }
  | { type: 'open_project_backup'; project: string; backupId: string; name: string }
  | { type: 'download_attachment'; project: string; item: string; revision: string; keepOffline?: boolean; offline: boolean }
  | { type: 'remove_offline_attachment'; project: string; item: string; revision: string }
  | { type: 'queue_attachment'; project: string; folder: string; name: string; base64: string; exactFolder?: boolean; replacement?: { item: string; revision: string } }
  | { type: 'rename_attachment_draft'; project: string; path: string }
  | { type: 'edit_attachment'; project: string; item: string; revision: string; path: string | null }
  | { type: 'read'; project: string; item: string; conflict: boolean }
  | { type: 'note_history'; project: string; item: string; before: string | null }
  | { type: 'compare_note_history'; project: string; item: string; before: string; after: string }
  | { type: 'restore_note_text'; project: string; item: string; revision: string; currentRevision: string }
  | { type: 'save'; project: string; item: string; operation: string; path: string; text: string; original: string }
  | { type: 'create_note'; project: string; item: string; path: string; text: string }
  | { type: 'rename_note'; project: string; item: string; operation: string; path: string }
  | { type: 'delete_note'; project: string; item: string; operation: string }
  | { type: 'conflict_source' | 'recover'; project: string; item: string; operation: string }
  | { type: 'note_conflicts'; project: string; item: string }
  | { type: 'resolve_conflicts'; project: string; item: string; revision: string; keepBoth: boolean; text: string | null }
  | { type: 'conflict_trash'; project: string }
  | { type: 'restore_conflict_trash'; project: string; item: string; path: string }
  | { type: 'capture'; project: string; text: string };

export function mobileSync<T>(action: MobileSyncAction) {
  return invoke<T>('lode_sync_mobile', { action });
}

export type MobileSyncProject = { id: string; name: string | null; lastSync?: number | null };
export type MobileLocalChanges = MobileSyncProject & { changes: number };
export type MobileSyncProgress = { id: string; lastSync: number | null; more: boolean; issue: string | null; attachmentIssue?: string | null };
export type MobileDeviceExport = { saved: string; unavailableAttachments: string[]; attachmentWarnings: string[] };
export type MobileSyncAttachment = { item: string; path: string; bytes: number; revision: string; pending?: boolean; availableOffline: boolean };
export type MobileAttachmentUpload = { path: string; renamePath: string | null };
export type MobileAttachmentList = { files: MobileSyncAttachment[]; upload: MobileAttachmentUpload | null };

export function setMobileAttachmentOffline(project: string, { item, revision }: MobileSyncAttachment, keep: boolean) {
  return mobileSync(keep
    ? { type: 'download_attachment', project, item, revision, keepOffline: true, offline: !navigator.onLine }
    : { type: 'remove_offline_attachment', project, item, revision });
}

export function listMobileSyncProjects() {
  return mobileSync<MobileSyncProject[]>({ type: 'local_projects' });
}

export function mobileQueuedEdits(project: string) {
  return mobileSync<string[]>({ type: 'queued_edits', project });
}

let lastNameRefresh = 0;

export async function refreshMobileSyncProjectNames() {
  if (!navigator.onLine || Date.now() - lastNameRefresh < 60_000) return;
  lastNameRefresh = Date.now();
  await mobileSync({ type: 'cloud_projects' });
  return listMobileSyncProjects();
}

export function mobileSyncProjectName(id: string, name?: string | null) {
  return name || `Synced project ${id.slice(0, 8)}`;
}

export function attachmentBase64(file: Blob) {
  if (file.size > 25 * 1024 * 1024 - 33) throw new Error('This file exceeds the 25 MiB encrypted attachment limit.');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      else reject(new Error('Could not read the attachment.'));
    };
    reader.onerror = reader.onabort = () => reject(new Error('Could not read the attachment.'));
    reader.readAsDataURL(file);
  });
}

export function restoreSyncedNoteLineEndings(original: string, edit: string) {
  if (!original.includes('\r')) return edit;

  const lineBreak = /\r\n?|\n/g;
  const endings = original.match(lineBreak) ?? [];
  const firstEnding = endings[0] ?? '\n';
  if (endings.every((ending) => ending === firstEnding)) return edit.replaceAll('\n', firstEnding);

  const originalLines = original.split(lineBreak);
  const editedLines = edit.split('\n');
  let start = 0;
  let originalEnd = originalLines.length;
  let editedEnd = editedLines.length;
  while (start < Math.min(originalEnd, editedEnd) && originalLines[start] === editedLines[start]) start++;
  while (originalEnd > start && editedEnd > start && originalLines[originalEnd - 1] === editedLines[editedEnd - 1]) {
    originalEnd--;
    editedEnd--;
  }

  // Bound the diff for large replacements. The unchanged edges are already matched.
  const changes = diffArrays(originalLines.slice(start, originalEnd), editedLines.slice(start, editedEnd), { maxEditLength: 512 })
    ?? [{ count: originalEnd - start, removed: true, added: false }, { count: editedEnd - start, added: true, removed: false }];
  const restored = endings.slice(0, start);
  // An appended line gives the previously unterminated last line a separator.
  restored.length = start;
  let originalLine = start;
  let addedLines = 0;
  let removedLines = 0;
  for (const change of [...changes, { count: 0, added: false, removed: false }]) {
    if (change.removed) {
      removedLines += change.count;
      continue;
    }
    if (change.added) {
      addedLines += change.count;
      continue;
    }

    originalLine += removedLines;
    const nearby = endings[Math.min(originalLine, endings.length) - 1] ?? endings[originalLine] ?? firstEnding;
    // Align replacement lines at the end so a split or join keeps its final separator.
    const paired = Math.min(addedLines, removedLines);
    for (let i = paired; i < addedLines; i++) restored.push(nearby);
    for (let i = originalLine - paired; i < originalLine; i++) restored.push(endings[i] ?? nearby);
    for (let i = 0; i < change.count; i++) restored.push(endings[originalLine++] ?? nearby);
    addedLines = 0;
    removedLines = 0;
  }

  const resultEndings = restored.concat(endings.slice(originalEnd));
  let previousEnding: string | undefined;
  return editedLines.map((line, index) => {
    if (index === editedLines.length - 1) return line;
    const ending = resultEndings[index] ?? previousEnding ?? firstEnding;
    // Two adjacent breaks must remain distinct when a bare CR precedes an empty LF line.
    const separator = !line && ending === '\n' && previousEnding === '\r' ? '\r\n' : ending;
    previousEnding = separator;
    return line + separator;
  }).join('');
}

type SyncRound = { changed: boolean; more: boolean; issue: string | null; recovered?: boolean; projects?: MobileSyncProgress[]; realtimeProjects?: string[] };

export function startMobileSync(update: (round: SyncRound) => void) {
  let stopped = false;
  let running = false;
  let requested = false;
  let timer: ReturnType<typeof setTimeout>;
  let backoff = 5_000;
  let idle = 12_000;
  let realtimeProjects: string[] = [];
  const realtime = syncRealtime(() => {
    // Realtime hints can retry a pull sooner, but should not defeat error backoff.
    if (backoff === 5_000) wake();
  });
  const updateRealtime = () => realtime(!stopped && !document.hidden && navigator.onLine ? realtimeProjects : []);

  function wake() {
    clearTimeout(timer);
    updateRealtime();
    if (stopped || document.hidden) return;
    idle = 12_000;
    if (!navigator.onLine) {
      update({ changed: false, more: false, issue: 'Offline. Saved changes will upload when Lode is open and connected.' });
      timer = setTimeout(wake, 12_000);
      return;
    }
    if (running) requested = true;
    else timer = setTimeout(run, 0);
  }

  async function run() {
    if (stopped || document.hidden || !navigator.onLine) return;
    running = true;
    requested = false;
    let round: SyncRound;
    try {
      round = await mobileSync<SyncRound>({ type: 'tick' });
    } catch (error) {
      const issue = typeof error === 'string' ? error : 'Could not sync. Saved changes will retry.';
      round = { changed: false, more: false, issue };
    }
    running = false;
    if (stopped) return;
    if (round.realtimeProjects) {
      realtimeProjects = round.realtimeProjects;
      updateRealtime();
    }
    update(round);
    backoff = round.issue ? Math.min(60_000, backoff * 2) : 5_000;
    if (requested || !navigator.onLine) wake();
    else if (!document.hidden) {
      idle = round.changed || round.more ? 12_000 : Math.min(30_000, idle + 6_000);
      timer = setTimeout(run, round.issue ? backoff : round.more ? 250 : idle);
    }
  }

  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  window.addEventListener('offline', wake);
  wake();
  return {
    wake,
    stop() {
      stopped = true;
      updateRealtime();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', wake);
    },
  };
}
