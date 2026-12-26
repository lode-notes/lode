import { importPdfFile, pdfByteLimit } from './pdf-file';
import { fileName } from './paths';
import type { PdfOcrOptions } from './ocr-settings';
import { imageType, isPdf } from './vault';
import type { DesktopVault } from './vault';
import type { SearchPassage } from './vault-search';
import { isSearchTranscript, transcriptPassages } from './search-transcripts';

export function attachmentSearchKey(path: string, stamp: string, ocr: PdfOcrOptions | undefined) {
  // Version transcript extraction so existing cues are reindexed after parser changes.
  return JSON.stringify([stamp, isSearchTranscript(path) ? 1 : ocr]);
}

export function searchableAttachment(path: string) {
  const image = imageType(path);
  return isPdf(path) || isSearchTranscript(path) || Boolean(image && image !== 'image/svg+xml');
}

export type AttachmentText = { passages: SearchPassage[]; needsOcr?: boolean; incomplete?: boolean };
export type AttachmentSearchProvider = {
  extension: string;
  cacheKey: string;
  extract(path: string, signal: AbortSignal): Promise<AttachmentText>;
};

export async function extractSearchAttachment(vault: DesktopVault, path: string, ocr: PdfOcrOptions | undefined,
  signal: AbortSignal): Promise<AttachmentText> {
  if (isSearchTranscript(path)) {
    const bytes = await vault.readAttachmentWithin(path, 4 * 1024 * 1024, signal);
    return { passages: transcriptPassages(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
  }
  if (!isPdf(path)) {
    if (!ocr) return { passages: [], needsOcr: true };
    const { imageOcrLimit, recognizeImage } = await import('./image-ocr');
    const bytes = await vault.readAttachmentWithin(path, imageOcrLimit, signal);
    const { text } = await recognizeImage(bytes, ocr, signal);
    return { passages: text ? [{ text, location: { kind: 'image' } }] : [] };
  }
  const bytes = await vault.readAttachmentWithin(path, pdfByteLimit, signal);
  const passages: SearchPassage[] = [];
  let incomplete = false;
  const details = await importPdfFile(new File([bytes], fileName(path), { type: 'application/pdf' }), signal, () => {}, {
    plain: true, ocr, onPage: (page, text) => { passages.push({ text, location: { kind: 'pdf', page } }); },
    onOcrError: () => { incomplete = true; },
  });
  return { passages, needsOcr: !ocr && details.pagesWithoutText > 0, incomplete };
}
