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
  destination: NoteContent;
  create?: boolean;
  createParents?: boolean;
}

export async function writeNoteComposition(vault: CompositionWriter, changes: CompositionChanges,
  recover: (path: string, text: string) => Promise<void>) {
  for (const [path, text] of changes.originals) await recover(path, text);
  const applied: NoteUpdate[] = [];
  let created: NoteContent | undefined;
  try {
    if (changes.create) {
      await vault.create(changes.destination.path, changes.destination.markdown, { createParents: changes.createParents ?? true });
      created = changes.destination;
    }
    for (const update of changes.updates) {
      await vault.save(update.path, update.previous, update.markdown);
      applied.push(update);
    }
    if (await vault.readNote(changes.destination.path) !== changes.destination.markdown) {
      throw new Error('The destination note changed outside Lode.');
    }
  } catch (error) {
    const unrestored: string[] = [];
    for (const update of applied.reverse()) {
      try { await vault.save(update.path, update.markdown, update.previous); }
      catch { unrestored.push(update.path); }
    }
    if (created && !unrestored.length) {
      try { await vault.trashNote(created.path, created.markdown); created = undefined; }
      catch { /* Keep the extracted text if another process changed the new file or trash is unavailable. */ }
    }
    const detail = error instanceof Error ? error.message : String(error);
    const remaining = [...unrestored, ...(created ? [created.path] : [])];
    if (remaining.length) throw new Error(`Could not finish the operation. Check ${remaining.join(', ')}. Original versions are in File Recovery. ${detail}`);
    throw new Error(`Could not finish the operation. Original versions are in File Recovery. ${detail}`);
  }
}
