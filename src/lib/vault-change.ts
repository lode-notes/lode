export interface VaultTextChange {
  path: string;
  previous: string;
  markdown: string;
}

export type VaultArchive = { path: string; text: string } | { path: string; fingerprint: string; keep: string };

export interface VaultChange {
  title: string;
  updates: VaultTextChange[];
  archives?: VaultArchive[];
}

export interface RecordedVaultChange extends VaultChange {
  archives: (VaultArchive & { stored: string })[];
}

export interface VaultChangeHistory {
  last?: RecordedVaultChange;
  pending?: RecordedVaultChange;
}

interface ChangeVault {
  readChangeText(path: string): Promise<string>;
  saveChangeText(path: string, expected: string, markdown: string): Promise<void>;
  changeFileExists(path: string): Promise<boolean>;
  attachmentIdentity(path: string): Promise<string>;
  moveChangeArchive(path: string, stored: string, restore: boolean, verify: () => Promise<void>): Promise<void>;
}

export function sameVaultChange(expected: VaultChange, current: VaultChange) {
  const updates = new Map(current.updates.map((item) => [item.path, item]));
  const archives = new Map(current.archives?.map((item) => [item.path, item]));
  return expected.updates.length === updates.size && expected.updates.every(({ path, previous, markdown }) => {
    const actual = updates.get(path);
    return actual?.previous === previous && actual.markdown === markdown;
  }) && (expected.archives?.length ?? 0) === archives.size && (expected.archives ?? []).every((item) => {
    const actual = archives.get(item.path);
    if (!actual) return false;
    return 'text' in item ? 'text' in actual && actual.text === item.text
      : 'fingerprint' in actual && actual.fingerprint === item.fingerprint && actual.keep === item.keep;
  });
}

export class VaultChangeError extends Error {
  constructor(message: string, readonly restored: boolean) { super(message); }
}

export async function writeVaultChange(vault: ChangeVault, change: RecordedVaultChange, undo: boolean, interrupted = false) {
  const notes: { path: string; perform: () => Promise<void>; reverse: () => Promise<void> }[] = [];
  const archives: typeof notes = [];
  const done: typeof notes = [];
  const changed = (path: string) => new Error(`“${path}” changed on disk. Review the files before continuing.`);
  try {
    for (const { path, previous, markdown } of change.updates) {
      const text = await vault.readChangeText(path);
      const before = undo ? markdown : previous;
      const after = undo ? previous : markdown;
      if (interrupted && text === after) continue;
      if (text !== before) throw changed(path);
      notes.push({ path, perform: () => vault.saveChangeText(path, before, after), reverse: () => vault.saveChangeText(path, after, before) });
    }
    for (const archive of change.archives) {
      const { path, stored } = archive;
      const verify = async (location: string) => {
        const matches = 'text' in archive ? await vault.readChangeText(location) === archive.text
          : await vault.attachmentIdentity(location) === archive.fingerprint;
        if (!matches) throw changed(location);
      };
      const source = undo ? stored : path;
      const destination = undo ? path : stored;
      const [exists, occupied] = await Promise.all([vault.changeFileExists(source), vault.changeFileExists(destination)]);
      if (interrupted && !exists && occupied) { await verify(destination); continue; }
      if (!exists || occupied) throw changed(occupied ? destination : source);
      await verify(source);
      archives.push({ path, perform: () => vault.moveChangeArchive(path, stored, undo, async () => {
        if (!undo && 'keep' in archive && await vault.attachmentIdentity(archive.keep) !== archive.fingerprint) throw changed(archive.keep);
        await verify(source);
      }),
        reverse: () => vault.moveChangeArchive(path, stored, !undo, () => verify(destination)) });
    }
    for (const step of undo ? [...archives, ...notes] : [...notes, ...archives]) {
      await step.perform();
      done.push(step);
    }
  } catch (error) {
    const failed: string[] = [];
    for (const step of done.reverse()) {
      try { await step.reverse(); }
      catch { failed.push(step.path); }
    }
    const detail = error instanceof Error ? error.message : String(error);
    if (failed.length) throw new VaultChangeError(`Could not restore ${failed.join(', ')}. Use Undo last vault change to recover the interrupted operation. ${detail}`, false);
    throw new VaultChangeError(detail, true);
  }
}
