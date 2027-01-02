import { t } from './i18n.svelte';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import DOMPurify from 'dompurify';
import { Lexer } from 'marked';
import type { PasteContext } from '@lode/plugin-sdk';
import { attachmentInput, attachmentMediaType, transferAttachments } from './attachments';
import type { AttachmentInput } from './attachments';
import { normalizeClipboardHtml, simpleClipboardTable } from './clipboard-html';
import { escapeTablePipes, readClipboardGrid, type ClipboardGrid } from './markdown-tables';
import { clipboardTextTable, clipboardUrl, fencedClipboardText, markdownTableFromCells, pasteLink, quotedClipboardText } from './paste-text';
import { clipboardJson, clipboardLink, textPasteChoices, urlPasteChoices } from './paste-formats';
import type { PasteKind } from './paste-formats';
import type { MarkdownFormatOptions } from './markdown-format-options';

export type PasteMode = 'smart' | 'plain' | 'html' | 'table' | 'code-block' | 'attachment' | 'quote';
export interface ClipboardContent {
  html: string;
  text: string;
  files: AttachmentInput[];
  cells?: ClipboardGrid;
}

export type ClipboardChoice = { id: string; label: string; advanced?: boolean } & (
  { markdown: string; block?: boolean } | { files: AttachmentInput[] } | { template: true }
);
export type ClipboardFormats = { kind: PasteKind; choices: ClipboardChoice[] };

type PreparedPaste = { data: PasteContext; block?: boolean; preferText?: boolean };

const converter = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
converter.use(gfm);
converter.remove(['style', 'script', 'iframe', 'object', 'embed', 'head']);

// Only relax escapes in clipboard text nodes, before links, code and tables are assembled.
const escapeText = converter.escape.bind(converter);
converter.escape = (text) => {
  const escaped = escapeText(text)
    .replace(/\\\\(?=[\p{L}\p{N}])/gu, '\\')
    .replace(/(?<=[\p{L}\p{N}])\\_(?=[\p{L}\p{N}])/gu, '_')
    .replace(/(?<=\S\s)\\\*(?=\s\S)/g, '*')
    .replace(/^\\-(?=[\p{L}\p{N}])/u, '-')
    .replace(/^\\([-+*])([ \t]+)(?=\\\[[ xX]\\\](?:\s|$))/, '$1$2');
  // Keep literal links, footnotes and reference definitions from becoming active.
  if (/\]\s*[(\[:]|\[\^|\[\[/.test(text)) return escaped;
  return escaped.replace(/\\\[([^\\[\]]*)\\\]/g, '[$1]');
};

function unescapeNumberedPrefix(content: string) {
  // Turndown escapes the period before it adds heading or inline formatting markers.
  return content.replace(/^(\d+)\\\.(?= )/, '$1.');
}

// Rich clipboard lists can carry task markers as text rather than checkbox inputs.
const renderListItem = converter.rules.array.find((rule) => rule.filter === 'li')?.replacement;
if (renderListItem) converter.addRule('clipboardTasks', {
  filter: 'li',
  replacement: (content, node, options) => renderListItem(
    content.replace(/^(\s*)\\\[([ xX])\\\](?=\s|$)/, '$1[$2]'), node, options,
  ),
});

converter.addRule('clipboardHeadings', {
  filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
  replacement: (content, node) => {
    const marker = '#'.repeat(Number(node.nodeName[1]));
    return `\n\n${marker} ${unescapeNumberedPrefix(content)}\n\n`;
  },
});
converter.addRule('clipboardEmphasis', {
  filter: ['b', 'strong', 'em', 'i'],
  replacement: (content, node, options) => {
    if (!content.trim()) return '';
    const marker = node.matches('b, strong') ? options.strongDelimiter : options.emDelimiter;
    return `${marker}${unescapeNumberedPrefix(content)}${marker}`;
  },
});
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
  replacement: (content) => `~~${unescapeNumberedPrefix(content)}~~`,
});

export function transferClipboard(clipboard: DataTransfer): ClipboardContent {
  let text = clipboard.getData('text/plain');
  if (!text) {
    const urls = clipboard.getData('text/uri-list').split(/\r?\n/).map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    if (urls.length === 1) text = clipboardUrl(urls[0]) ?? '';
  }
  const html = clipboard.getData('text/html');
  return { html, text, files: transferAttachments(clipboard, true), cells: readTableCells(clipboard.getData(tableCellsType), html) };
}

export async function readClipboard(mode: PasteMode): Promise<ClipboardContent> {
  const content: ClipboardContent = { html: '', text: '', files: [] };
  const clipboard = navigator.clipboard;
  try {
    if (mode === 'plain' || mode === 'code-block' || mode === 'quote' || !clipboard?.read) {
      if (mode === 'attachment') throw new Error(t('File clipboard access is unavailable.'));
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
      mode === 'smart' || mode === 'attachment' ? readFiles() : [],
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
    const cells = readTableCells('', result.html);
    return cells ? { ...result, cells } : result;
  } catch {
    throw new Error(t('Clipboard access is unavailable. Check clipboard permissions or try standard paste in the editor.'));
  }
}

export function preparePaste(mode: Exclude<PasteMode, 'attachment'>, { html, text, cells }: ClipboardContent, selection: string): PreparedPaste | undefined {
  if (mode === 'plain') return { data: { source: 'text', markdown: text } };
  if (mode === 'html') {
    const choice = htmlPasteChoice(html || clipboardHtmlSource(text));
    if (choice) return { data: { source: 'html', markdown: choice.markdown }, block: choice.block };
    return;
  }
  if (mode === 'code-block' || mode === 'quote') {
    if (!text) return;
    const markdown = (mode === 'code-block' ? fencedClipboardText : quotedClipboardText)(text);
    return { data: { source: 'text', markdown }, block: true };
  }
  if (cells && (mode === 'table' || cells.length > 1 || cells[0].length > 1)) {
    return { data: { source: 'text', markdown: markdownTableFromCells(cells.map(row => row.map(value => value ?? ''))) }, block: true, preferText: true };
  }
  if (mode === 'table') {
    const table = convertClipboard(html || clipboardHtmlSource(text), '', true);
    if (table.markdown) return { data: table, block: true };
    const markdown = readClipboardGrid(text) ? text.trim() : clipboardTextTable(text, true);
    if (markdown) return { data: { source: 'text', markdown }, block: true };
    return;
  }

  const markup = html || clipboardHtmlSource(text);
  const hasHtmlTable = /<table\b/i.test(markup);
  if (!hasHtmlTable) {
    const markdown = readClipboardGrid(text) ? text.trim() : clipboardTextTable(text);
    if (markdown) return { data: { source: 'text', markdown }, block: true, preferText: true };
  }
  const data = convertClipboard(markup, text);
  const url = clipboardUrl(text);
  if (url && !hasHtmlTable && !(data.source === 'html' && isStandaloneImage(data.markdown))) {
    return { data: { source: 'text', markdown: selection.trim() ? pasteLink(url, selection) : text }, preferText: true };
  }
  if (data.source === 'text' && clipboardJson(text)) {
    return { data: { source: 'text', markdown: fencedClipboardText(text.trim(), 'json') }, block: true, preferText: true };
  }
  return { data };
}

export function clipboardTableGrid({ html, text, cells }: ClipboardContent, explicit = false) {
  if (cells) return cells;
  html ||= clipboardHtmlSource(text);
  if (/<table\b/i.test(html)) {
    const grid = readClipboardGrid(convertClipboard(html, '', true).markdown);
    if (grid) return grid;
  }
  const markdown = readClipboardGrid(text);
  if (markdown) return markdown;
  // A compact CSV row is common when copying a single spreadsheet record.
  // Keep ordinary single-line prose such as "Hello, world" in one cell.
  const record = text.replace(/[\r\n]+$/, '');
  const csv = record.includes(',') && !/^\|.*\|$/.test(record.trim()) &&
    (/[\r\n]|(?:^|,)"/.test(record) || !/,\s/.test(record));
  const delimited = clipboardTextTable(text, explicit || text.includes('\t') || csv);
  return delimited ? readClipboardGrid(delimited) : undefined;
}

const tableCellsType = 'application/x-lode-table-cells';

export type CellFormat = 'Markdown' | 'CSV' | 'TSV' | 'HTML';

export function formatTableCells(cells: ClipboardGrid, format: CellFormat, internal = false) {
  const rows = cells.map(row => row.map(value => value ?? ''));
  if (format === 'Markdown') return markdownTableFromCells(rows);
  if (format === 'HTML') {
    const metadata = internal ? ` data-lode-cells="${encodeURIComponent(JSON.stringify(cells))}"` : '';
    return `<table${metadata}>` + rows.map(row => '<tr>' + row.map(value =>
      `<td>${value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</td>`).join('') + '</tr>').join('') + '</table>';
  }
  const separator = format === 'CSV' ? ',' : '\t';
  return rows.map(row => row.map(value => value.includes(separator) || /["\r\n]/.test(value)
    ? `"${value.replaceAll('"', '""')}"` : value).join(separator)).join('\n');
}

export function writeTableCells(clipboard: DataTransfer, cells: ClipboardGrid) {
  clipboard.setData('text/plain', cells.length === 1 && cells[0].length === 1 ? cells[0][0] ?? '' : formatTableCells(cells, 'TSV'));
  clipboard.setData('text/html', formatTableCells(cells, 'HTML', true));
  clipboard.setData(tableCellsType, JSON.stringify(cells));
}

function readTableCells(data: string, html: string): ClipboardGrid | undefined {
  try {
    data ||= decodeURIComponent(/<table\b[^>]*\bdata-lode-cells="([^"]+)"/i.exec(html)?.[1] ?? '');
    if (!data) return;
    const rows: unknown = JSON.parse(data);
    if (!Array.isArray(rows) || !Array.isArray(rows[0]) || !rows[0].length) return;
    if (rows.every((row) => Array.isArray(row) && row.length === rows[0].length &&
        row.every((value) => value === null || typeof value === 'string' && !/[\r\n]/.test(value)))) {
      return rows.map((row) => row.map((value: string | null) => value === null ? null : escapeTablePipes(value)));
    }
  } catch { /* Fall back to the standard clipboard formats. */ }
}

export function isStandaloneImage(markdown: string) {
  const tokens = Lexer.lexInline(markdown.trim());
  return tokens.length === 1 && tokens[0].type === 'image';
}

function clipboardHtmlSource(text: string) {
  const source = text.trim();
  if (/^<!doctype\s+html\b[^>]*>/i.test(source) ||
    /^<(?:hr|img)(?=[\s/>])[^>]*>$/i.test(source)) return source;
  const pairedTag = /^<(a|article|aside|b|blockquote|code|del|div|em|h[1-6]|html|i|li|ol|p|pre|section|span|strong|table|ul)(?=[\s>])[^>]*>[\s\S]*<\/\1\s*>/i;
  if (pairedTag.test(source) && /<\/[a-z][\w-]*\s*>$/i.test(source)) return source;
  return '';
}

function htmlPasteChoice(html: string) {
  if (!html.trim()) return;
  const markdown = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true }, FORBID_TAGS: ['style'], FORBID_ATTR: ['style', 'class', 'id', 'name'], ALLOW_DATA_ATTR: false,
  }).trim();
  if (!markdown) return;
  return { id: 'html', label: t('Paste as HTML'), markdown, block: Lexer.lex(markdown).some((token) => token.type === 'html') };
}

function sanitizedClipboardHtml(html: string) {
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, RETURN_DOM: true });
  if (!(clean instanceof HTMLElement)) return;
  normalizeClipboardHtml(clean);
  return clean;
}

export function convertClipboard(html: string, text: string, tablesOnly = false): PasteContext {
  const clean = html.trim() && sanitizedClipboardHtml(html);
  if (!clean) return { source: 'text', markdown: text };
  if (tablesOnly) {
    const tables = [...clean.querySelectorAll('table')].filter((table) => !table.parentElement?.closest('table'));
    clean.replaceChildren(...tables);
  }
  const markdown = converter.turndown(clean);
  return markdown.trim() ? { source: 'html', markdown } : { source: 'text', markdown: text };
}

function plainClipboardHtml(html: string) {
  const root = sanitizedClipboardHtml(html);
  if (!root) return '';
  for (const node of root.querySelectorAll('style, script, template, noscript')) node.remove();
  for (const node of root.querySelectorAll('br')) node.replaceWith('\n');
  for (const node of root.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr')) node.append('\n');
  for (const node of root.querySelectorAll('td:not(:last-child), th:not(:last-child)')) node.append('\t');
  return (root.textContent ?? '').trim();
}

export function clipboardChoices(clipboard: ClipboardContent, selection: string, canAttach: boolean, wikiEmbed?: string,
  markdownOptions?: MarkdownFormatOptions, allowTemplates = false): ClipboardFormats {
  const { html, files } = clipboard;
  const text = clipboard.text || (html && plainClipboardHtml(html));
  const markup = html || clipboardHtmlSource(text);
  const choices: ClipboardChoice[] = [];
  const plainUrl = clipboardUrl(text);
  const richLink = html.trim() ? clipboardLink(sanitizedClipboardHtml(html), plainUrl) : undefined;
  const url = plainUrl ?? richLink?.url;
  const json = !url && clipboardJson(text) || undefined;
  if (url) {
    choices.push(...urlPasteChoices(url, selection, richLink?.title));
    if (text.trim() && text.trim() !== url) choices.push({ id: 'plain', label: t('Plain text'), markdown: text });
  } else if (text.trim()) {
    choices.push({ id: 'plain', label: t('Plain text'), markdown: text });
    if (wikiEmbed) choices.push({ id: 'wiki-embed', label: t('Embed project item'), markdown: wikiEmbed });
    choices.push({ id: 'quote', label: t('Quote'), markdown: quotedClipboardText(text), block: true });
  }
  const htmlTable = /<table\b/i.test(markup);
  const table = !htmlTable && /[\r\n]/.test(text) && /[,\t|]/.test(text) ? clipboardTableGrid({ ...clipboard, text }, true) : undefined;
  let kind: PasteKind = url ? 'URL' : json ? 'JSON' : markup.trim() ? 'rich text' : 'text';
  const cells = clipboard.cells;
  if (htmlTable || (cells && (cells.length > 1 || cells[0].length > 1)) || (table && table.length > 1 && table[0].length > 1)) {
    const result = preparePaste('table', { ...clipboard, text }, '');
    if (result?.data.markdown) {
      kind = 'tables';
      choices.push({ id: 'table', label: t('Markdown table'), markdown: result.data.markdown, block: true });
    }
  }
  if (markup.trim()) {
    const converted = convertClipboard(markup, '');
    if (converted.markdown) choices.push({ id: html ? 'rich-markdown' : 'html-to-markdown', label: t('Markdown from HTML'), markdown: converted.markdown, block: true });
    const choice = htmlPasteChoice(markup);
    if (choice) choices.push(choice);
    choices.push({ id: 'html-source', label: t('HTML source'), markdown: fencedClipboardText(markup, 'html'), block: true, advanced: true });
  }
  if (text.trim() && !url) choices.push(...textPasteChoices(text, html, json, markdownOptions)
    .filter((choice) => allowTemplates || !('template' in choice)));
  if (canAttach && files.length) choices.push({ id: 'attachment', label: t('Save as attachment'), files });
  return { kind, choices };
}
