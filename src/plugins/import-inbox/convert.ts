import type { InboxFile } from '../../lib/vault';
import { fileName } from '../../lib/paths';
import { clipboardTextTable } from '../../lib/paste-text';
import { importPdfFile, noPdfText } from '../../lib/pdf-file';
import type { PdfProgress } from '../../lib/pdf-file';
import { cleanText, normalizeLineEndings } from '../../lib/text-cleanup';
import { inboxTextLimit, inboxTitle } from './model';
import type { InboxDraft, InboxFormat, InboxMetadata, InboxRule } from './model';

function metadataText(value: string | undefined) {
  return value?.replace(/\s+/gu, ' ').trim().slice(0, 1000);
}

export async function prepareInboxDraft(source: InboxFile, format: InboxFormat, bytes: Uint8Array<ArrayBuffer>,
  rule: InboxRule, signal: AbortSignal, progress: (progress: PdfProgress | 'image-ocr') => void): Promise<InboxDraft> {
  signal.throwIfAborted();
  const name = fileName(source.path);
  const metadata: InboxMetadata = { sourceFile: name, sourceBytes: source.size, sourceFormat: format };
  if (source.modified !== undefined) metadata.sourceModified = new Date(source.modified).toISOString();
  const notices: string[] = [];
  let markdown = '';
  if (format === 'pdf') {
    const file = new File([bytes], name, { type: 'application/pdf' });
    const ocr = rule.ocr === 'off' ? undefined : async (signal: AbortSignal) => {
      const { installOcr } = await import('../../lib/ocr-assets');
      await installOcr(rule.language, signal);
      return { mode: 'best' as const, language: rule.language };
    };
    const result = await importPdfFile(file, signal, progress, { forceOcr: rule.ocr === 'always', ocr, metadata: true });
    if (!result.text.trim()) throw new Error(rule.ocr === 'off' ? 'No selectable PDF text. Retry using an OCR rule.' : noPdfText({ mode: 'best', language: rule.language }));
    markdown = result.text;
    Object.assign(metadata, result.metadata, { ocrPages: result.ocrPages, pagesWithoutText: result.pagesWithoutText });
    if (result.ocrPages) notices.push('Check OCR text for errors before importing.');
    if (result.pagesWithoutText) notices.push(result.pagesWithoutText + (result.pagesWithoutText === 1 ? ' page has' : ' pages have') + ' no extracted text.');
  } else if (format === 'image') {
    if (rule.ocr !== 'off') {
      progress('image-ocr');
      const { imageOcr } = await import('./image-ocr');
      const result = await imageOcr(bytes, rule.language, signal);
      if (!result.text) throw new Error('No text found. Try another OCR language or a link-only rule.');
      markdown = result.text;
      Object.assign(metadata, { imageWidth: result.width, imageHeight: result.height, ocrPages: 1 });
      notices.push('Check the OCR text against the image.');
    } else notices.push('Draft links to the original image.');
  } else {
    if (bytes.byteLength > inboxTextLimit) throw new Error('Choose a text, HTML, Markdown, or table file no larger than 8 MiB.');
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new Error('Save the file as UTF-8 and retry.'); }
    if (format === 'html') {
      const template = document.createElement('template');
      template.innerHTML = text;
      const htmlMeta = (attribute: 'name' | 'property', name: string) =>
        metadataText(template.content.querySelector('meta[' + attribute + '="' + name + '"]')?.getAttribute('content') ?? undefined);
      const title = htmlMeta('property', 'og:title') || metadataText(template.content.querySelector('title')?.textContent ?? undefined);
      const author = htmlMeta('name', 'author');
      const subject = htmlMeta('name', 'description') || htmlMeta('property', 'og:description');
      if (title) metadata.title = title;
      if (author) metadata.author = author;
      if (subject) metadata.subject = subject;
      template.content.querySelectorAll('title, meta, base, link, script, style').forEach((element) => element.remove());
      const { convertClipboard } = await import('../../lib/paste');
      markdown = convertClipboard(template.innerHTML, '').markdown;
      if (!markdown.trim()) throw new Error('No readable content found in this HTML file.');
    } else if (format === 'table') {
      markdown = clipboardTextTable(text, true) ?? '';
      if (!markdown) throw new Error('Could not recognize a rectangular CSV or TSV table.');
    } else markdown = text;
  }
  signal.throwIfAborted();
  // Keep imported Markdown source intact apart from line endings.
  markdown = format === 'markdown' ? normalizeLineEndings(markdown) : cleanText(markdown);
  if (markdown.length > 12 * 1024 * 1024) throw new Error('The converted draft exceeds the 12 MiB preview limit.');
  return {
    markdown, metadata, title: inboxTitle(source.path), destination: rule.destination, notices,
    linkOriginal: rule.linkOriginal || (format === 'image' && rule.ocr === 'off'), includeMetadata: rule.includeMetadata,
  };
}
