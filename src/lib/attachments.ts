import { timestampedName } from './journal';
import { fileName, isReservedFileName, noteTitle, parentPath, portableProjectPath, safeRelative } from './paths';

export type AttachmentLocation = ({ mode: 'note' | 'subfolder' } | { mode: 'shared'; folder: string }) & {
  perNote?: boolean;
};
export type AttachmentInput = { file: File; name: string };
export const attachmentDragType = 'application/x-lode-attachment';

export function normalizeAttachmentLocation(value: unknown): AttachmentLocation {
  const location = value as { mode?: unknown; folder?: unknown; perNote?: unknown } | null;
  const perNote = location?.perNote === true ? { perNote: true } : {};
  if (location?.mode === 'shared' && typeof location.folder === 'string' && safeRelative(location.folder)) {
    return { mode: 'shared', folder: location.folder, ...perNote };
  }
  return { mode: location?.mode === 'subfolder' ? 'subfolder' : 'note', ...perNote };
}

export function attachmentFolder(note: string, location: AttachmentLocation) {
  const parent = parentPath(note);
  const folder = location.mode === 'shared' ? location.folder
    : location.mode === 'subfolder' ? (parent ? `${parent}/Attachments` : 'Attachments') : parent;
  if (!location.perNote) return folder;
  const name = noteTitle(note);
  return portableProjectPath(name) ? (folder ? `${folder}/${name}` : name) : folder;
}

export function attachmentName(input: string) {
  const name = fileName(input.replaceAll('\\', '/')).replace(/[<>:"|?*\x00-\x1f]/g, '_').trim().replace(/^[. ]+|[. ]+$/g, '') || 'Attachment';
  const [, stem = name, extension = ''] = /^(.*?)(\.[a-z0-9]{1,15})$/i.exec(name) ?? [];
  const candidate = Array.from(stem).slice(0, 145).join('');
  // Leave room in a 255-byte file name for the extension and duplicate suffix.
  const { read } = new TextEncoder().encodeInto(candidate, new Uint8Array(240 - extension.length));
  const shortened = candidate.slice(0, read).replace(/[. ]+$/g, '') + extension;
  return isReservedFileName(shortened) ? '_' + shortened : shortened;
}

export function transferAttachments(transfer: DataTransfer, pasted = false): AttachmentInput[] {
  const fromItems: File[] = [];
  let hasDirectory = false;
  for (const item of transfer.items) {
    if (item.kind !== 'file') continue;
    if (item.webkitGetAsEntry?.()?.isDirectory) {
      hasDirectory = true;
      continue;
    }
    const file = item.getAsFile();
    if (file) fromItems.push(file);
  }
  const files = !hasDirectory && transfer.files.length > fromItems.length ? Array.from(transfer.files) : fromItems;
  return files.map((file) => attachmentInput(file, pasted));
}

export function attachmentMediaType(type: string) {
  return type.split(';', 1)[0].trim().toLowerCase();
}

export function attachmentInput(file: File, pasted: boolean): AttachmentInput {
  let name = file.name;
  const type = attachmentMediaType(file.type);
  if (pasted && type === 'application/pdf' && (!name || /^blob$/i.test(name))) name = 'Pasted PDF.pdf';
  if (pasted && type.startsWith('image/') && (!name || /^(blob|image(?:\.[a-z0-9]+)?)$/i.test(name))) {
    const extension = type.slice(6).trimEnd().replace('jpeg', 'jpg').replace('+xml', '');
    name = `Screenshot ${timestampedName(new Date())}.${extension}`;
  }
  return { file, name: attachmentName(name) };
}

export function attachmentBlock(markdown: string, before: string, after: string) {
  const prefix = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const suffix = after.startsWith('\n\n') ? '' : !after || after.startsWith('\n') ? '\n' : '\n\n';
  return prefix + markdown + suffix;
}

export function mediaKind(path: string) {
  if (/^Recording-\d{4}(?:-\d{2}){5}-[\da-f-]{36}\.webm$/i.test(fileName(path))) return 'audio';
  if (/\.(mp3|wav|flac|m4a|ogg|oga|opus)$/i.test(path)) return 'audio';
  if (/\.(mp4|m4v|webm|ogv|mov)$/i.test(path)) return 'video';
}
