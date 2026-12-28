import { noteAttachmentReferences } from './markdown';
import { isMarkdown, LinkResolver, linkFragment } from './paths';
import type { DesktopVault } from './vault';
import { consolidatableAttachments, duplicateConsolidationTarget, findAttachmentCopies } from './vault-change-attachments';

type ScanVault = Pick<DesktopVault, 'storageCapabilities' | 'list' | 'readNote' | 'attachmentSize' | 'attachmentIdentity'>;

export interface BrokenEmbed {
  path: string;
  target: string;
  reason: string;
  count: number;
}

export interface AttachmentReport {
  broken: BrokenEmbed[];
  duplicates: { size: number; paths: string[]; keep?: string }[];
  duplicatesChecked: boolean;
  unused: string[];
  notes: number;
  attachments: number;
  skipped: { folders: number; notes: number; attachments: number };
  checkedAt: number;
}

const outsideVault = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;

export async function scanAttachments(vault: ScanVault, drafts: ReadonlyMap<string, string>, signal: AbortSignal): Promise<AttachmentReport> {
  signal.throwIfAborted();
  const { entries, skippedFolders } = await vault.list(signal, { includeIgnored: true });
  const files = entries.filter(({ kind }) => kind !== 'folder').sort((a, b) => a.path.localeCompare(b.path));
  const attachments = files.filter(({ kind }) => kind === 'attachment');
  const notes = new Map<string, ReturnType<typeof noteAttachmentReferences>>();
  const skipped = { folders: skippedFolders, notes: 0, attachments: 0 };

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
  const copies = duplicatesChecked ? await findAttachmentCopies(vault, attachments, signal, {
    includeAll: true,
    onUnreadable: () => { skipped.attachments++; },
  }) : [];
  signal.throwIfAborted();
  const eligible = copies.length ? new Set(consolidatableAttachments(attachments)) : new Set<string>();
  const duplicates = copies.map((group) => ({ ...group, keep: duplicateConsolidationTarget(group.paths, eligible) }));
  return {
    broken, duplicates, duplicatesChecked,
    unused: attachments.map(({ path }) => path).filter((path) => !used.has(path)),
    notes: notes.size, attachments: attachments.length, skipped, checkedAt: Date.now(),
  };
}
