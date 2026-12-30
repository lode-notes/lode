import { invoke } from '@tauri-apps/api/core';
import { t } from './i18n.svelte';
import { mobileSync, syncedNoteTooLarge } from './mobile-sync';
import type { DesktopVault } from './vault';

type Version = { path: string; text: string };
export type SyncNoteConflict = {
  revision: string;
  original: Version;
  copies: Version[];
  separatePathsOnly?: boolean;
  blocked?: boolean;
};

export type ConflictChoice = { keepBoth: true } | { keepBoth: false; text: string };

const changed = () => new Error(t('The conflict changed. Reload the versions before resolving it.'));

export function mobileNoteConflict(project: string, item: string) {
  return {
    load: () => mobileSync<SyncNoteConflict | null>({ type: 'note_conflicts', project, item }),
    async apply(review: SyncNoteConflict, choice: ConflictChoice) {
      const applied = await mobileSync<boolean>({
        type: 'resolve_conflicts', project, item, revision: review.revision,
        keepBoth: choice.keepBoth, text: choice.keepBoth ? null : choice.text,
      });
      if (!applied) throw changed();
    },
  };
}

export function desktopNoteConflict(vault: DesktopVault, path: string) {
  const request = (options: { keep?: string; trashed?: string[] } = {}) =>
    invoke<SyncNoteConflict | null>('lode_sync_project', { action: { type: 'note_conflicts', root: vault.root, path, ...options } });
  return {
    load: request,
    async apply(review: SyncNoteConflict, choice: ConflictChoice) {
      const checkRevision = async () => {
        const latest = await request();
        if (!latest || latest.revision !== review.revision) throw changed();
      };
      if (choice.keepBoth) {
        if (!await request({ keep: review.revision })) throw changed();
        return;
      }
      if (review.separatePathsOnly) throw changed();
      if (syncedNoteTooLarge(choice.text)) throw new Error(t('A synced note can contain up to 360 KiB of text.'));
      await checkRevision();
      if (review.original.text !== choice.text) {
        await vault.archiveNoteVersion(path, review.original.text);
        await checkRevision();
        await vault.save(path, review.original.text, choice.text);
      }
      const trashed: string[] = [];
      try {
        for (const copy of review.copies) {
          await vault.trashNote(copy.path, copy.text, async () => {
            if (await vault.readNote(path) !== choice.text) throw changed();
          });
          trashed.push(copy.path);
        }
      } finally {
        if (trashed.length) await request({ trashed });
      }
    },
  };
}
