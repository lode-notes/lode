import { noteAttachmentReferences } from './markdown';
import { isMarkdown, LinkResolver, linkFragment } from './paths';
import { imageType } from './vault';
import { fingerprintFile } from './file-fingerprint';
import type { DesktopVault } from './vault';

type ImageReader = Pick<Awaited<ReturnType<DesktopVault['openAttachmentReadOnly']>>, 'read' | 'stat' | 'close'>;
type ScanVault = Pick<DesktopVault, 'storageCapabilities' | 'list' | 'readNote' | 'attachmentSize'> & {
  openAttachmentReadOnly(path: string): Promise<ImageReader>;
};

export interface BrokenEmbed {
  path: string;
  target: string;
  reason: string;
  count: number;
}

export interface AttachmentReport {
  broken: BrokenEmbed[];
  duplicates: { size: number; paths: string[] }[];
  duplicatesChecked: boolean;
  unused: string[];
  notes: number;
  attachments: number;
  skipped: { folders: number; notes: number; images: number };
  checkedAt: number;
}

const imageExtension = /\.(apng|heic|heif|ico|jxl|tiff?)$/i;
const outsideVault = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
async function imageFingerprint(vault: ScanVault, path: string, size: number, signal: AbortSignal) {
  const file = await vault.openAttachmentReadOnly(path);
  try {
    const before = await file.stat();
    const changed = () => new Error('The image changed while scanning.');
    if (!before.isFile || before.size !== size) throw changed();
    const fingerprint = await fingerprintFile(size, (buffer) => file.read(buffer), signal);
    const after = await file.stat();
    if (after.size !== size || after.mtime?.getTime() !== before.mtime?.getTime()) throw changed();
    return fingerprint;
  } finally {
    await file.close();
  }
}

export async function scanAttachments(vault: ScanVault, drafts: ReadonlyMap<string, string>, signal: AbortSignal): Promise<AttachmentReport> {
  signal.throwIfAborted();
  const { entries, skippedFolders } = await vault.list(signal);
  const files = entries.filter(({ kind }) => kind !== 'folder').sort((a, b) => a.path.localeCompare(b.path));
  const attachments = files.filter(({ kind }) => kind === 'attachment');
  const notes = new Map<string, ReturnType<typeof noteAttachmentReferences>>();
  const skipped = { folders: skippedFolders, notes: 0, images: 0 };

  for (const { path, kind } of files) {
    if (kind !== 'note') continue;
    signal.throwIfAborted();
    try {
      const source = drafts.get(path) ?? await vault.readNote(path);
      signal.throwIfAborted();
      notes.set(path, noteAttachmentReferences(source));
    } catch {
      signal.throwIfAborted();
      skipped.notes++;
    }
  }

  const resolver = new LinkResolver(files.map(({ path }) => path),
    [...notes].map(([path, { aliases }]) => [path, aliases] as const));
  const used = new Set<string>();
  const broken: BrokenEmbed[] = [];
  for (const [path, { links }] of notes) {
    const issues = new Map<string, BrokenEmbed>();
    for (const link of links) {
      const { target, embed, wiki } = link;
      if (!target || outsideVault.test(target)) continue;
      const destination = resolver.resolve(path, link);
      if (destination && !isMarkdown(destination)) used.add(destination);
      if (!embed) continue;
      let reason = '';
      if (!destination) reason = 'Target could not be resolved';
      else if (wiki && isMarkdown(destination)) {
        const fragment = linkFragment(target);
        const note = notes.get(destination);
        if (fragment && note && !note.hasFragment(fragment)) {
          reason = fragment.startsWith('^') ? 'Block not found' : 'Heading not found';
        }
      }
      if (!reason) continue;
      const key = JSON.stringify([target, reason]);
      const issue = issues.get(key);
      if (issue) issue.count++;
      else issues.set(key, { path, target, reason, count: 1 });
    }
    for (const issue of issues.values()) broken.push(issue);
  }

  const duplicatesChecked = vault.storageCapabilities.fingerprintAttachments;
  const { duplicates, skippedImages } = duplicatesChecked ? await scanDuplicateImages(vault, attachments, signal)
    : { duplicates: [], skippedImages: 0 };
  skipped.images = skippedImages;
  signal.throwIfAborted();
  return {
    broken, duplicates, duplicatesChecked,
    unused: attachments.map(({ path }) => path).filter((path) => !used.has(path)),
    notes: notes.size, attachments: attachments.length, skipped, checkedAt: Date.now(),
  };
}

async function scanDuplicateImages(vault: ScanVault, attachments: readonly { path: string }[], signal: AbortSignal) {
  let skippedImages = 0;
  const sameSize = new Map<number, string[]>();
  for (const { path } of attachments) {
    if (!imageType(path) && !imageExtension.test(path)) continue;
    signal.throwIfAborted();
    try {
      const size = await vault.attachmentSize(path);
      const paths = sameSize.get(size);
      if (paths) paths.push(path);
      else sameSize.set(size, [path]);
    } catch {
      signal.throwIfAborted();
      skippedImages++;
    }
  }

  const duplicates: AttachmentReport['duplicates'] = [];
  for (const [size, candidates] of sameSize) {
    if (candidates.length < 2) continue;
    const sameContent = new Map<string, string[]>();
    for (const path of candidates) {
      signal.throwIfAborted();
      try {
        const digest = await imageFingerprint(vault, path, size, signal);
        const paths = sameContent.get(digest);
        if (paths) paths.push(path);
        else sameContent.set(digest, [path]);
      } catch {
        signal.throwIfAborted();
        skippedImages++;
      }
    }
    for (const paths of sameContent.values()) if (paths.length > 1) duplicates.push({ size, paths });
  }

  duplicates.sort((a, b) => b.size - a.size || a.paths[0].localeCompare(b.paths[0]));
  return { duplicates, skippedImages };
}
