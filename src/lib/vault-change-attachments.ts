import { fileName } from './paths';
import type { DesktopVault, VaultEntry } from './vault';

export interface AttachmentCopies { paths: string[]; size: number }

const extension = (path: string) => /\.[^./]+$/u.exec(fileName(path))?.[0].toLowerCase() ?? '';
const pathKey = (path: string) => path.normalize('NFC').toLowerCase();
const separateFormats = new Set(['.base', '.canvas', '.csv', '.srt', '.vtt']);

export function consolidatableAttachments(entries: readonly VaultEntry[]) {
  const attachments = entries.filter(({ kind }) => kind === 'attachment');
  const transcripts = new Set(attachments.map(({ path }) => pathKey(path)).filter((path) => /\.(?:vtt|srt)$/u.test(path)));
  return attachments.map(({ path }) => path).filter((path) => {
    if (separateFormats.has(extension(path))) return false;
    const name = pathKey(path);
    const stem = name.replace(/\.[^./]+$/u, '');
    return !['.vtt', '.srt'].some((ext) => transcripts.has(name + ext) || transcripts.has(stem + ext));
  });
}

export async function findAttachmentCopies(vault: Pick<DesktopVault, 'attachmentSize' | 'attachmentIdentity'>,
  entries: readonly VaultEntry[], signal: AbortSignal, { includeAll = false, onUnreadable }: {
    includeAll?: boolean; onUnreadable?: (path: string) => void;
  } = {}) {
  const candidates = includeAll ? entries.filter(({ kind }) => kind === 'attachment').map(({ path }) => path) : consolidatableAttachments(entries);
  const matchingSize = new Map<string, AttachmentCopies>();
  for (let offset = 0; offset < candidates.length; offset += 8) {
    signal.throwIfAborted();
    const batch = await Promise.all(candidates.slice(offset, offset + 8).map(async (path) => {
      try { return { path, size: await vault.attachmentSize(path) }; }
      catch (failure) {
        if (!onUnreadable) throw failure;
        onUnreadable(path);
      }
    }));
    for (const item of batch) {
      if (!item) continue;
      const { path, size } = item;
      const key = includeAll ? String(size) : JSON.stringify([extension(path), size]);
      const group = matchingSize.get(key);
      if (group) group.paths.push(path);
      else matchingSize.set(key, { size, paths: [path] });
    }
  }
  const copies: AttachmentCopies[] = [];
  for (const { paths, size } of matchingSize.values()) {
    if (paths.length < 2) continue;
    const matchingBytes = new Map<string, string[]>();
    for (const path of paths) {
      let identity: string;
      try { identity = await vault.attachmentIdentity(path, signal, size); }
      catch (failure) {
        signal.throwIfAborted();
        if (!onUnreadable) throw failure;
        onUnreadable(path);
        continue;
      }
      const group = matchingBytes.get(identity);
      if (group) group.push(path);
      else matchingBytes.set(identity, [path]);
    }
    for (const paths of matchingBytes.values()) if (paths.length > 1) copies.push({ size, paths: paths.sort((a, b) => a.localeCompare(b)) });
  }
  signal.throwIfAborted();
  return copies.sort((a, b) => b.size - a.size || a.paths[0].localeCompare(b.paths[0]));
}

export function duplicateConsolidationTarget(paths: readonly string[], eligible: ReadonlySet<string>) {
  const byExtension = new Map<string, string>();
  for (const path of paths) {
    if (!eligible.has(path)) continue;
    const ext = extension(path);
    const matching = byExtension.get(ext);
    if (matching) return matching;
    byExtension.set(ext, path);
  }
}

export async function verifyAttachmentCopies(vault: Pick<DesktopVault, 'attachmentIdentity'>, entries: readonly VaultEntry[],
  keep: string, copies: readonly string[], signal?: AbortSignal) {
  const available = new Set(consolidatableAttachments(entries));
  const seen = new Set([keep]);
  if (!available.has(keep) || !copies.length) throw new Error('Choose an attachment and at least one duplicate.');
  const fingerprint = await vault.attachmentIdentity(keep, signal);
  for (const path of copies) {
    if (!available.has(path) || extension(path) !== extension(keep) || seen.has(path) ||
        await vault.attachmentIdentity(path, signal) !== fingerprint) throw new Error(`“${path}” is no longer an eligible identical copy.`);
    seen.add(path);
  }
  return fingerprint;
}
