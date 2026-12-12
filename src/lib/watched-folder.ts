import { newFolderPath } from './paths';
import type { DesktopVault, InboxFile } from './vault';

export function portableFolder(input: string, optional = true) {
  const folder = input.trim();
  if (!folder && optional) return '';
  if (!folder || folder.length > 240) throw new Error('Enter a project-relative folder.');
  const parts = folder.split('/');
  if (/^lode trash$/iu.test(parts[0]) || parts.some((part) => !part || part !== part.trim() || newFolderPath(part) !== part)) {
    throw new Error('Choose a regular project folder outside Lode Trash.');
  }
  return folder;
}

export function pollWatchedFolder(scan: () => Promise<void>) {
  const timer = setInterval(() => { void scan(); }, 6000);
  void scan();
  return () => clearInterval(timer);
}

export async function readWatchedFile(vault: DesktopVault, file: InboxFile, limit: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if ((await vault.importInboxStamp(file.path)).stamp !== file.stamp) throw new Error('The source file changed. Scan again before retrying.');
  const bytes = await vault.readAttachmentWithin(file.path, limit, signal);
  if (bytes.length !== file.size || (await vault.importInboxStamp(file.path)).stamp !== file.stamp) {
    throw new Error('The source file changed while reading. Scan again before retrying.');
  }
  signal.throwIfAborted();
  return bytes;
}
