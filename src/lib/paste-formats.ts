import { t } from './i18n.svelte';
import { mediaKind } from './attachments';
import { formatLocalDate } from './local-date';
import { formatMarkdown } from './markdown-quality';
import { noteOutline, shiftSectionHeadingLevels } from './markdown';
import type { MarkdownFormatOptions } from './markdown-format-options';
import { loadDateFormats } from './note-insertions';
import { clipboardUrl, fencedClipboardText, markdownClipboardRows, pasteLink, quotedClipboardText } from './paste-text';
import { normalizePunctuation } from './selection-transforms';
import { cleanText } from './text-cleanup';
import type { ClipboardChoice } from './paste';

export const pasteKinds = ['URL', 'rich text', 'text', 'tables', 'JSON', 'PDFs', 'attachments'] as const;
export type PasteKind = typeof pasteKinds[number];
const defaultsKey = 'lode.paste-format-defaults.v1';

function pasteDefaults(): Partial<Record<PasteKind, string>> {
  try { return JSON.parse(localStorage.getItem(defaultsKey) ?? '{}') ?? {}; }
  catch { return {}; }
}

export function preferredPasteFormat(kind: PasteKind) {
  const choice = pasteDefaults()[kind];
  return typeof choice === 'string' ? choice : undefined;
}

export function savePasteFormat(kind: PasteKind, choice?: string) {
  const defaults = { ...pasteDefaults() };
  if (choice) defaults[kind] = choice;
  else delete defaults[kind];
  try { localStorage.setItem(defaultsKey, JSON.stringify(defaults)); }
  catch { /* Leave the current paste intact if local storage is unavailable. */ }
}

function cleanLink(url: URL) {
  const clean = new URL(url);
  for (const key of new Set(clean.searchParams.keys())) {
    if (/^(?:utm_.+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid)$/i.test(key)) clean.searchParams.delete(key);
  }
  // Preserve the original representation when there is nothing to remove.
  return clean.search === url.search ? undefined : clean.href;
}

export function urlPasteChoices(url: string, selection: string, title?: string): ClipboardChoice[] {
  const parsed = new URL(url);
  const link = pasteLink(url, selection.trim() ? selection : title || parsed.hostname);
  const compact = link.trim();
  const choices: ClipboardChoice[] = [
    { id: 'url', label: t('Plain URL'), markdown: url },
    { id: 'markdown-link', label: t('Markdown link'), markdown: link },
    { id: 'link-callout', label: t('Link callout'), markdown: `> [!info] Link\n> ${compact}`, block: true, advanced: true },
    { id: 'citation', label: t('Source citation'), markdown: `Source: ${compact}`, block: true, advanced: true },
  ];
  const clean = cleanLink(parsed);
  if (clean) choices.push({ id: 'clean-link', label: t('Remove tracking parameters'), markdown: pasteLink(clean, selection), advanced: true });
  if (mediaKind(parsed.pathname) || /\.(?:avif|gif|jpe?g|png|webp)$/i.test(parsed.pathname)) {
    choices.push({ id: 'media-link', label: t('Media link card'), markdown: `> [!info] Media\n> ${compact}`, block: true, advanced: true });
  }
  return choices;
}

export function clipboardJson(text: string): object | undefined {
  if (!/^\s*[{[]/.test(text)) return;
  try { return JSON.parse(text) as object; }
  catch { /* This may be ordinary text that starts with brackets. */ }
}

function jsonTable(data: object) {
  const records = Array.isArray(data) ? data : [data];
  if (!records.length || records.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) return;
  const keys = Object.keys(records[0]);
  if (!keys.length || records.some((row) => Object.keys(row).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(row, key) || (row[key] !== null && typeof row[key] === 'object')))) return;
  return markdownClipboardRows([keys, ...records.map((row: Record<string, unknown>) => keys.map((key) => {
    const value = Object.hasOwn(row, key) ? row[key] : undefined;
    return typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value);
  }))]);
}

function codeLanguage(text: string, html: string, json?: object) {
  if (json) return 'json';
  const hint = /\b(?:language|lang)-([\da-z][\da-z_.+#-]{0,31})\b/i.exec(html)?.[1];
  if (hint) return hint;
  if (/^\s*<(?:!doctype html|(?:html|div|section|p|table|span|a|script|pre)(?=[\s>]))/i.test(text)) return 'html';
  if (/^\s*(?:def\s+\w+\([^\n]*\):|from\s+\w+\s+import\s)/m.test(text)) return 'python';
  if (/^\s*(?:(?:const|let|var)\s+\w+\s*=|(?:export\s+)?function\s+\w+\()/m.test(text)) return 'javascript';
  if (/^\s*(?:SELECT\b[\s\S]+\bFROM|CREATE TABLE|INSERT INTO)\b/i.test(text)) return 'sql';
  if (/^#!.*\b(?:bash|zsh|sh)\b/.test(text)) return 'sh';
  if (/^\s*(?:fn\s+\w+\(|use\s+[\w:]+;)/m.test(text)) return 'rust';
}

function repairWrappedText(text: string) {
  return text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map((paragraph) =>
    paragraph.replace(/(\p{L})[-\u00ad][ \t]*\n[ \t]*(?=\p{Ll})/gu, '$1')
      .replace(/[ \t]*\n[ \t]*/g, ' ')).join('\n\n');
}

export function textPasteChoices(text: string, html: string, json: object | undefined, markdownOptions?: MarkdownFormatOptions) {
  const choices: ClipboardChoice[] = [];
  const add = (id: string, label: string, markdown: string, block = false) => {
    if (markdown && markdown !== text) choices.push({ id, label, markdown, block, advanced: true });
  };
  const language = codeLanguage(text, html, json);
  choices.push({ id: 'code', label: language ? t('Code block ({language})', { language }) : t('Code block'), markdown: fencedClipboardText(text, language), block: true });
  if (!json && !/[\r\n]/.test(text)) {
    const delimiter = '`'.repeat([...text.matchAll(/`+/g)].reduce((size, [run]) => Math.max(size, run.length + 1), 1));
    const value = text.startsWith('`') || text.endsWith('`') || (text.startsWith(' ') && text.endsWith(' ')) ? ` ${text} ` : text;
    add('inline-code', t('Inline code'), `${delimiter}${value}${delimiter}`);
  }
  if (json) {
    try { add('formatted-json', t('Formatted JSON'), fencedClipboardText(JSON.stringify(json, null, 2), 'json'), true); }
    catch { /* Very deeply nested JSON can still be pasted as a code block. */ }
    const table = jsonTable(json);
    if (table) add('json-table', t('JSON as Markdown table'), table, true);
  }
  const lines = text.trim().split(/\r?\n/).filter((line) => line.trim())
    .map((line) => line.trim().replace(/^(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, ''));
  if (lines.length > 1) {
    add('bullets', t('Bulleted list'), lines.map((line) => `- ${line}`).join('\n'), true);
    add('numbered', t('Numbered list'), lines.map((line, index) => `${index + 1}. ${line}`).join('\n'), true);
    add('tasks', t('Task list'), lines.map((line) => `- [ ] ${line}`).join('\n'), true);
  }
  add('note-callout', t('Note callout'), `> [!note]\n${quotedClipboardText(text)}`, true);
  add('reflow', t('Fix wrapped lines and hyphenation'), repairWrappedText(text));
  add('punctuation', t('Straighten punctuation'), normalizePunctuation(text));
  add('clean-text', t('Clean Unicode and whitespace'), cleanText(text));
  const formatted = formatMarkdown(text, { bullet: '-', trimTrailing: true, spaceHeadings: true, collapseBlankLines: true, ...markdownOptions, finalNewline: false });
  add('format-markdown', t('Normalize Markdown spacing and lists'), formatted.markdown, true);
  if (/(?:^|\n) {0,3}(?:#{1,6}(?=\s)|[=-]{2,}(?=\r?$))/m.test(text)) {
    const [first] = noteOutline(text);
    if (first) {
      const section = { ...first, from: 0, to: text.length };
      for (const [shift, id, label] of [[-1, 'raise-headings', t('Raise pasted headings')], [1, 'lower-headings', t('Lower pasted headings')]] as const) {
        const change = shiftSectionHeadingLevels(text, section, shift);
        if (change) add(id, label, text.slice(0, change.from) + change.insert + text.slice(change.to), true);
      }
    }
  }

  const shortcut = /^\/(today|date|time|timestamp|note|tip|warning|important|caution)(?:[ \t]+([\s\S]+))?$/i.exec(text.trim());
  if (shortcut) {
    const key = shortcut[1].toLowerCase();
    if (key === 'today' || key === 'date' || key === 'time' || key === 'timestamp') {
      const value = formatLocalDate(new Date(), loadDateFormats()[key === 'today' ? 'date' : key]);
      add('expand-shortcut', t('Expand date or time shortcut'), value);
    } else {
      add('expand-shortcut', t('Expand callout shortcut'), `> [!${key}]${shortcut[2] ? `\n${quotedClipboardText(shortcut[2])}` : '\n>'}`, true);
    }
  }
  if (/^\/template(?:\s+\S[\s\S]*)?$/i.test(text.trim())) choices.push({
    id: 'template', label: t('Expand with a project template'), advanced: true, template: true,
  });
  return choices;
}

export function clipboardLink(html: HTMLElement | undefined, matchingUrl?: string) {
  const links = html?.querySelectorAll('a[href]');
  if (links?.length !== 1 || html?.querySelector('table, img')) return;
  const [anchor] = links;
  const url = clipboardUrl(anchor.getAttribute('href') ?? '');
  if (!url || (matchingUrl && url !== matchingUrl)) return;
  const label = anchor.textContent?.trim();
  if (!matchingUrl && html?.textContent?.trim() !== label) return;
  const title = label && !clipboardUrl(label) ? label : anchor.getAttribute('title')?.trim();
  return { url, title };
}
