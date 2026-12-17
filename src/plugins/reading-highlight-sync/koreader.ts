import { attachmentName } from '../../lib/attachments';
import { fileName, newNotePath } from '../../lib/paths';

export const highlightsFolder = 'Reading Highlights';
export const highlightExportLimit = 8 * 1024 * 1024;

interface Highlight {
  text: string;
  note: string;
  chapter: string;
  page: string;
  position: string;
  time: string;
}

interface ReadingDocument {
  title: string;
  author: string;
  highlights: Highlight[];
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const text = (value: unknown) => typeof value === 'string' ? value.replace(/\r\n?/gu, '\n').replaceAll('\0', '').trim().normalize('NFC') : '';
const inline = (value: unknown) => text(value).replace(/\s+/gu, ' ');
const scalar = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? String(value) : inline(value);
const emptyObject = (value: unknown) => Boolean(record(value) && Object.keys(value as object).length === 0);

export function parseKOReader(bytes: Uint8Array): ReadingDocument[] {
  let data: Record<string, unknown> | undefined;
  try { data = record(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))); }
  catch { throw new Error('The export is not valid UTF-8 JSON.'); }
  const invalid = () => new Error('This is not a supported KOReader JSON export.');
  if (!data) throw invalid();
  const documents = 'documents' in data ? data.documents : [data];
  if (!Array.isArray(documents)) throw invalid();
  return documents.flatMap((value) => {
    const doc = record(value);
    if (!doc) throw invalid();
    const title = inline(doc.title) || inline(fileName(text(doc.file).replaceAll('\\', '/')).replace(/\.[^.]+$/u, ''));
    if (!title || (!Array.isArray(doc.entries) && !emptyObject(doc.entries))) throw invalid();
    const author = inline(doc.author);
    const highlights = (Array.isArray(doc.entries) ? doc.entries : []).flatMap((value): Highlight[] => {
      const entry = record(value);
      const quote = text(entry?.text);
      if (!entry || !quote || (entry.sort && entry.sort !== 'highlight')) return [];
      return [{ text: quote, note: text(entry.note), chapter: inline(entry.chapter), page: scalar(entry.page),
        position: scalar(entry.pn_xp), time: scalar(entry.time) }];
    });
    return highlights.length ? [{ title, author, highlights }] : [];
  });
}

const encoder = new TextEncoder();
async function fingerprint(fields: string[]) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(fields))));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function literal(value: string) {
  return value.replace(/[\\`*_\[\]<>!#$~^|=&]/gu, '\\$&')
    .replace(/^([ \t]*)([-+]|\d+[.)])(?=[ \t])/gmu, (_, spaces, marker: string) => spaces + marker.slice(0, -1) + '\\' + marker.slice(-1));
}

const quote = (value: string) => literal(value).split('\n').map((line) => line ? '> ' + line : '>').join('\n');
const documentMarker = (id: string) => `<!-- lode-reading-document: ${id} -->`;
export const readingDocumentId = (source: string) => /^<!-- lode-reading-document: ([\da-f]{64}) -->\r?$/mu.exec(source)?.[1];

export async function* readingNotes(documents: ReadingDocument[], signal: AbortSignal, destination = highlightsFolder) {
  for (const { title, author, highlights } of documents) {
    signal.throwIfAborted();
    const id = await fingerprint(['koreader', title.toLowerCase(), author.toLowerCase()]);
    const stem = Array.from(attachmentName(title.replaceAll(/[\\/]/gu, '_'))).slice(0, 55).join('').trim();
    const path = newNotePath(`${stem} (${id.slice(0, 12)})`, destination);
    const entries = new Map<string, string>();
    for (const highlight of highlights) {
      signal.throwIfAborted();
      const { text, note, chapter, page, position, time } = highlight;
      // The export time, comment text, and reflowed page numbers can change between exports.
      const key = await fingerprint([text.replace(/\s+/gu, ' '), time ? 'time:' + time : position ? 'position:' + position : 'page:' + page]);
      if (entries.has(key)) continue;
      const location = [chapter, page ? 'Page ' + page : ''].filter(Boolean).join(' · ');
      entries.set(key, [`<!-- lode-reading-highlight: ${key} -->`, quote(text), location ? `*${literal(location)}*` : '',
        note ? '> **Reader note:**\n' + quote(note) : ''].filter(Boolean).join('\n\n'));
    }
    yield { id, path, title, merge(previous?: string) {
      const marker = documentMarker(id);
      if (previous !== undefined && !previous.split(/\r?\n/u).includes(marker)) {
        throw new Error(`“${path}” is not a note created for this reading document. Move it to another name and retry.`);
      }
      const existing = new Set(Array.from((previous ?? '').matchAll(/^<!-- lode-reading-highlight: ([\da-f]{64}) -->\r?$/gmu), (match) => match[1]));
      const additions = Array.from(entries).filter(([key]) => !existing.has(key)).map(([, block]) => block);
      const base = previous ?? `# ${literal(title)}\n\n${author ? `By ${literal(author)}\n\n` : ''}${marker}\n\n## Highlights\n`;
      const eol = base.includes('\r\n') ? '\r\n' : '\n';
      const separator = base.endsWith(eol + eol) ? '' : base.endsWith(eol) ? eol : eol + eol;
      const appendix = (additions.join('\n\n') + '\n').replaceAll('\n', eol);
      return { markdown: additions.length ? base + separator + appendix : base, added: additions.length };
    } };
  }
}
