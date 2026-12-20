import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import DOMPurify from 'dompurify';
import { Lexer } from 'marked';
import type { PasteContext } from '@lode/plugin-sdk';
import { attachmentInput, attachmentMediaType, transferAttachments } from './attachments';
import type { AttachmentInput } from './attachments';
import { normalizeClipboardHtml, simpleClipboardTable } from './clipboard-html';
import { readClipboardGrid } from './markdown-tables';
import { clipboardTextTable, clipboardUrl, fencedClipboardText, pasteLink, quotedClipboardText } from './paste-text';

export type PasteMode = 'smart' | 'plain' | 'table' | 'code-block' | 'attachment' | 'quote';
export interface ClipboardContent {
  html: string;
  text: string;
  files: AttachmentInput[];
}

type PreparedPaste = { data: PasteContext; block?: boolean; preferText?: boolean };

const converter = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
converter.use(gfm);
converter.remove(['style', 'script', 'iframe', 'object', 'embed', 'head']);
converter.addRule('clipboardComplexTables', {
  filter: (node) => node.nodeName === 'TABLE' && !simpleClipboardTable(node as HTMLTableElement),
  replacement: (_, node) => `\n\n${(node as HTMLElement).outerHTML}\n\n`,
});
converter.addRule('clipboardTableCells', {
  filter: ['th', 'td'],
  replacement: (content, node) => `${node.previousElementSibling ? ' ' : '| '}${content.trim().replace(/(?<!\\)\|/g, '\\|').replace(/\s*\n\s*/g, '<br>')} |`,
});
converter.addRule('clipboardStrikethrough', {
  filter: (node) => node.matches('del, s, strike'),
  replacement: (content) => `~~${content}~~`,
});

export function transferClipboard(clipboard: DataTransfer): ClipboardContent {
  return { html: clipboard.getData('text/html'), text: clipboard.getData('text/plain'), files: transferAttachments(clipboard, true) };
}

export async function readClipboard(mode: PasteMode): Promise<ClipboardContent> {
  const content: ClipboardContent = { html: '', text: '', files: [] };
  const clipboard = navigator.clipboard;
  try {
    if (mode === 'plain' || mode === 'code-block' || mode === 'quote' || !clipboard?.read) {
      if (mode === 'attachment') throw new Error('File clipboard access is unavailable.');
      return { ...content, text: await clipboard.readText() };
    }
    const items = await clipboard.read().catch((error) => {
      if (mode === 'attachment') throw error;
    });
    if (!items) return { ...content, text: await clipboard.readText() };
    const readText = async (type: string) => {
      let failure: { reason: unknown } | undefined;
      let readable = false;
      for (const item of items) {
        if (!item.types.includes(type)) continue;
        try {
          const value = await (await item.getType(type)).text();
          if (value) return value;
          readable = true;
        } catch (reason) { failure = { reason }; }
      }
      if (failure && !readable) throw failure.reason;
      return '';
    };
    const readFiles = async () => {
      const reads = await Promise.allSettled(items.map(async (item) => {
        // Several image types may represent the same image. Take only one per item.
        const types = item.types.filter((type) => attachmentMediaType(type).startsWith('image/'));
        types.push(...item.types.filter((type) => attachmentMediaType(type) === 'application/pdf'));
        let failed: { reason: unknown } | undefined;
        for (const type of types) {
          try {
            const blob = await item.getType(type);
            const named = blob instanceof File ? blob : undefined;
            const file = named?.type ? named : new File([blob], named?.name ?? '', { type, lastModified: named?.lastModified });
            return [attachmentInput(file, true)];
          } catch (reason) { failed = { reason }; }
        }
        if (failed) throw failed.reason;
        return [];
      }));
      const files = reads.flatMap((read) => read.status === 'fulfilled' ? read.value : []);
      const failed = reads.find((read) => read.status === 'rejected');
      if (!files.length && failed) throw failed.reason;
      return files;
    };
    const [html, text, files] = await Promise.allSettled([
      mode === 'attachment' ? '' : readText('text/html'),
      mode === 'attachment' ? '' : readText('text/plain'),
      mode === 'table' ? [] : readFiles(),
    ]);
    const result = {
      html: html.status === 'fulfilled' ? html.value : '',
      text: text.status === 'fulfilled' ? text.value : '',
      files: files.status === 'fulfilled' ? files.value : [],
    };
    if (mode !== 'attachment' && !result.text && clipboard.readText) {
      try { result.text = await clipboard.readText(); }
      catch { /* Keep any readable rich formats and report their failures below. */ }
    }
    if (!result.html && !result.text && !result.files.length) {
      const failed = [html, text, files].find((value) => value.status === 'rejected');
      if (failed) throw failed.reason;
    }
    return result;
  } catch {
    throw new Error('Clipboard access is unavailable. Check clipboard permissions or try standard paste in the editor.');
  }
}

export function preparePaste(mode: Exclude<PasteMode, 'attachment'>, { html, text }: ClipboardContent, selection: string): PreparedPaste | undefined {
  if (mode === 'plain') return { data: { source: 'text', markdown: text } };
  if (mode === 'code-block' || mode === 'quote') {
    if (!text) return;
    const markdown = (mode === 'code-block' ? fencedClipboardText : quotedClipboardText)(text);
    return { data: { source: 'text', markdown }, block: true };
  }
  if (mode === 'table') {
    const table = convertClipboard(html, '', true);
    if (table.markdown) return { data: table, block: true };
    const markdown = readClipboardGrid(text) ? text.trim() : clipboardTextTable(text, true);
    if (markdown) return { data: { source: 'text', markdown }, block: true };
    return;
  }

  const data = convertClipboard(html, text);
  const url = clipboardUrl(text);
  if (url && !/<table\b/i.test(html) && !(data.source === 'html' && isStandaloneImage(data.markdown))) {
    return { data: { source: 'text', markdown: selection.trim() ? pasteLink(url, selection) : text }, preferText: true };
  }
  if (!html.trim() && data.source === 'text') {
    const markdown = clipboardTextTable(text);
    if (markdown) return { data: { source: 'text', markdown }, block: true, preferText: true };
  }
  return { data };
}

export function clipboardTableGrid({ html, text }: ClipboardContent, explicit = false) {
  if (/<table\b/i.test(html)) {
    const grid = readClipboardGrid(convertClipboard(html, '', true).markdown);
    if (grid) return grid;
  }
  const markdown = readClipboardGrid(text);
  if (markdown) return markdown;
  if (!explicit && !text.includes('\t')) return;
  const delimited = clipboardTextTable(text, true);
  return delimited ? readClipboardGrid(delimited) : undefined;
}

export function isStandaloneImage(markdown: string) {
  const tokens = Lexer.lexInline(markdown.trim());
  return tokens.length === 1 && tokens[0].type === 'image';
}

export function convertClipboard(html: string, text: string, tablesOnly = false): PasteContext {
  if (!html.trim()) return { source: 'text', markdown: text };
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, RETURN_DOM: true });
  if (!(clean instanceof HTMLElement)) return { source: 'text', markdown: text };
  normalizeClipboardHtml(clean);
  if (tablesOnly) {
    const tables = [...clean.querySelectorAll('table')].filter((table) => !table.parentElement?.closest('table'));
    clean.replaceChildren(...tables);
  }
  const markdown = converter.turndown(clean);
  return markdown.trim() ? { source: 'html', markdown } : { source: 'text', markdown: text };
}
