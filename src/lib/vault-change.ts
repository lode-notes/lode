export interface VaultTextChange {
  path: string;
  previous: string;
  markdown: string;
}

export type FolderArchiveEntry = { path: string; kind: 'note' | 'attachment' | 'folder'; stamp: string };
export type VaultArchive = { path: string; originalPath?: string } & (
  { text: string } | { fingerprint: string; keep?: string } | { children: FolderArchiveEntry[] }
);

export interface VaultRelocation {
  from: string;
  to: string;
  kind: 'note' | 'attachment' | 'folder';
  /** Includes the root and each descendant, in original path coordinates. */
  paths: string[];
  note?: string;
  fingerprint?: string;
}

export interface VaultChange {
  title: string;
  mcpBatchId?: string;
  updates: VaultTextChange[];
  archives?: VaultArchive[];
  relocation?: VaultRelocation;
}

export interface RecordedVaultChange extends VaultChange {
  archives: (VaultArchive & { stored: string })[];
  restoreArchives?: boolean;
}

export interface VaultChangeHistory {
  last?: RecordedVaultChange;
  undo?: RecordedVaultChange[];
  redo?: RecordedVaultChange[];
  pending?: RecordedVaultChange;
  pendingUndo?: boolean;
}

interface ChangeVault {
  readChangeText(path: string): Promise<string>;
  saveChangeText(path: string, expected: string, markdown: string): Promise<void>;
  changeFileExists(path: string): Promise<boolean>;
  attachmentIdentity(path: string): Promise<string>;
  moveChangeArchive(path: string, stored: string, restore: boolean, verify: () => Promise<void>, originalPath?: string): Promise<void>;
  changeFolderSnapshot?(path: string): Promise<FolderArchiveEntry[]>;
  moveChangeFolderArchive?(path: string, stored: string, restore: boolean, verify: () => Promise<void>, originalPath?: string): Promise<void>;
  relocationExists?(path: string, kind: VaultRelocation['kind']): Promise<boolean>;
  moveChangeRelocation?(from: string, to: string, move: VaultRelocation, text?: string, check?: () => void): Promise<void>;
}

export function relocationPaths(move: VaultRelocation, undo: boolean) {
  return new Map(move.paths.map((before) => {
    const after = move.to + before.slice(move.from.length);
    return undo ? [after, before] : [before, after];
  }));
}

export function sameVaultChange(expected: VaultChange, current: VaultChange) {
  const updates = new Map(current.updates.map((item) => [item.path, item]));
  const archives = new Map(current.archives?.map((item) => [item.path, item]));
  return expected.updates.length === updates.size && expected.updates.every(({ path, previous, markdown }) => {
    const actual = updates.get(path);
    return actual?.previous === previous && actual.markdown === markdown;
  }) && (expected.archives?.length ?? 0) === archives.size && (expected.archives ?? []).every((item) => {
    const actual = archives.get(item.path);
    if (!actual || actual.originalPath !== item.originalPath) return false;
    if ('text' in item) return 'text' in actual && actual.text === item.text;
    if ('children' in item) return 'children' in actual && JSON.stringify(actual.children) === JSON.stringify(item.children);
    return 'fingerprint' in actual && actual.fingerprint === item.fingerprint && actual.keep === item.keep;
  });
}

export class VaultChangeError extends Error {
  constructor(message: string, readonly restored: boolean) { super(message); }
}

export async function writeVaultChange(vault: ChangeVault, change: RecordedVaultChange, undo: boolean, interrupted = false, check?: () => void) {
  const notes: { path: string; perform: () => Promise<void>; reverse: () => Promise<void> }[] = [];
  const archives: typeof notes = [];
  const done: typeof notes = [];
  const changed = (path: string) => new Error(`“${path}” changed on disk. Review the files before continuing.`);
  try {
    const restore = change.restoreArchives ? !undo : undo;
    const move = change.relocation;
    const moves: typeof notes = [];
    let originalPaths: Map<string, string> | undefined;
    if (move) {
      if (!vault.relocationExists || !vault.moveChangeRelocation) throw new Error('This project cannot replay file moves.');
      const from = undo ? move.to : move.from;
      const to = undo ? move.from : move.to;
      const [exists, occupied] = await Promise.all([vault.relocationExists(from, move.kind), vault.relocationExists(to, move.kind)]);
      if ((!exists || occupied) && !(interrupted && !exists && occupied)) throw changed(occupied ? to : from);
      const text = change.updates.find(({ path }) => path === move.to);
      if (exists) {
        // Link edits use post-move paths. Undo restores their previous contents
        // before moving the entry back to its original path.
        moves.push({
          path: from,
          perform: () => vault.moveChangeRelocation!(from, to, move, text?.previous ?? move.note, check),
          reverse: () => vault.moveChangeRelocation!(to, from, move, text?.previous ?? move.note),
        });
      }
      if ((undo && !exists) || (!undo && exists)) originalPaths = relocationPaths(move, true);
    }
    for (const { path, previous, markdown } of change.updates) {
      const location = originalPaths?.get(path) ?? path;
      const text = await vault.readChangeText(location);
      const before = undo ? markdown : previous;
      const after = undo ? previous : markdown;
      if (interrupted && text === after) continue;
      if (undo && path !== location) throw changed(location);
      if (text !== before) throw changed(path);
      notes.push({ path, perform: () => vault.saveChangeText(path, before, after), reverse: () => vault.saveChangeText(path, after, before) });
    }
    for (const archive of change.archives) {
      const { path, stored } = archive;
      const verify = async (location: string) => {
        const matches = 'children' in archive ? JSON.stringify(await vault.changeFolderSnapshot?.(location)) === JSON.stringify(archive.children)
          : 'text' in archive ? await vault.readChangeText(location) === archive.text
          : await vault.attachmentIdentity(location) === archive.fingerprint;
        if (!matches) throw changed(location);
      };
      const source = restore ? stored : path;
      const destination = restore ? path : stored;
      const existsAt = (location: string) => 'children' in archive
        ? vault.relocationExists?.(location, 'folder') ?? Promise.resolve(false) : vault.changeFileExists(location);
      const [exists, occupied] = await Promise.all([existsAt(source), existsAt(destination)]);
      if (interrupted && !exists && occupied) { await verify(destination); continue; }
      if (!exists || occupied) throw changed(occupied ? destination : source);
      await verify(source);
      const transfer = (restore: boolean, verify: () => Promise<void>) => 'children' in archive
        ? vault.moveChangeFolderArchive!(path, stored, restore, verify, archive.originalPath)
        : vault.moveChangeArchive(path, stored, restore, verify, archive.originalPath);
      archives.push({ path, perform: () => transfer(restore, async () => {
        if (!restore && 'fingerprint' in archive && archive.keep && await vault.attachmentIdentity(archive.keep) !== archive.fingerprint) throw changed(archive.keep);
        await verify(source);
      }),
        reverse: () => transfer(!restore, () => verify(destination)) });
    }
    for (const step of undo ? [...archives, ...notes, ...moves] : [...moves, ...notes, ...archives]) {
      check?.();
      await step.perform();
      done.push(step);
    }
    check?.();
  } catch (error) {
    const failed: string[] = [];
    for (const step of done.reverse()) {
      try { await step.reverse(); }
      catch { failed.push(step.path); }
    }
    const detail = error instanceof Error ? error.message : String(error);
    if (failed.length) throw new VaultChangeError(`Could not restore ${failed.join(', ')}. Use Undo last project change to recover the interrupted operation. ${detail}`, false);
    throw new VaultChangeError(detail, true);
  }
}
