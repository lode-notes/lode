import { t } from './i18n.svelte';

interface NoteUpdate { path: string; previous: string; markdown: string }
interface NoteContent { path: string; markdown: string }

interface CompositionWriter {
  create: (path: string, markdown: string, options?: { createParents: boolean }) => Promise<unknown>;
  readNote: (path: string) => Promise<string>;
  save: (path: string, previous: string, markdown: string) => Promise<void>;
  trashNote: (path: string, previous: string) => Promise<void>;
}

interface CompositionChanges {
  updates: NoteUpdate[];
  originals: ReadonlyMap<string, string>;
  destinations: NoteContent[];
  create?: boolean;
  createParents?: boolean;
}

export async function writeNoteComposition(vault: CompositionWriter, changes: CompositionChanges,
  recover: (path: string, text: string) => Promise<void>) {
  for (const [path, text] of changes.originals) await recover(path, text);
  const applied: NoteUpdate[] = [];
  const created: NoteContent[] = [];
  try {
    if (changes.create) for (const destination of changes.destinations) {
      await vault.create(destination.path, destination.markdown, { createParents: changes.createParents ?? true });
      created.push(destination);
    }
    for (const update of changes.updates) {
      await vault.save(update.path, update.previous, update.markdown);
      applied.push(update);
    }
    for (const { path, markdown } of changes.destinations) {
      if (await vault.readNote(path) !== markdown) throw new Error(t('The destination note changed outside Lode.'));
    }
  } catch (error) {
    const unrestored: string[] = [];
    for (const update of applied.reverse()) {
      try { await vault.save(update.path, update.markdown, update.previous); }
      catch { unrestored.push(update.path); }
    }
    const remaining = [...unrestored];
    for (const { path, markdown } of created.reverse()) {
      if (unrestored.length) remaining.push(path);
      else {
        try { await vault.trashNote(path, markdown); }
        catch { remaining.push(path); }
      }
    }
    const detail = error instanceof Error ? error.message : String(error);
    if (remaining.length) throw new Error(t('Could not finish the operation. Check {files}. Original versions are in File Recovery. {reason}', {
      files: remaining.join(', '), reason: detail,
    }));
    throw new Error(t('Could not finish the operation. Original versions are in File Recovery. {reason}', { reason: detail }));
  }
}
