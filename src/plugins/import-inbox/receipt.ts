import { isMap, isScalar, parseDocument } from 'yaml';
import { frontmatter } from '../../lib/frontmatter';
import { fileName } from '../../lib/paths';
import { markdownFileLink } from '../../lib/markdown-file-link';
import type { InboxDraft, InboxFormat } from './model';

const fingerprintKey = 'lode_import_fingerprint';
const fingerprintPattern = /^[\da-f]{64}$/u;

export function inboxFingerprint(source: string) {
  if (!source.includes(fingerprintKey)) return;
  const header = frontmatter(source);
  if (!header) return;
  const document = parseDocument(header.text, { logLevel: 'silent' });
  if (document.errors.length || !isMap(document.contents)) return;
  const key: unknown = document.get(fingerprintKey);
  return typeof key === 'string' && fingerprintPattern.test(key) ? key : undefined;
}

export function importedInboxNote(draft: InboxDraft, output: string, source: string, format: InboxFormat, fingerprint: string) {
  if (!fingerprintPattern.test(fingerprint)) throw new Error('This draft has no valid source fingerprint.');
  const markdown = draft.markdown.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  const header = frontmatter(markdown);
  const document = parseDocument(header?.text ?? '{}', { logLevel: 'silent' });
  if (document.errors.length || document.contents && !isMap(document.contents) &&
      !(isScalar(document.contents) && document.contents.value === null)) {
    throw new Error('Fix the draft’s YAML frontmatter before importing.');
  }
  if (isMap(document.contents) && !header) document.contents.flow = false;
  document.set(fingerprintKey, fingerprint);
  if (draft.includeMetadata) {
    const fields = { ...draft.metadata, sourcePath: source };
    for (const [name, value] of Object.entries(fields)) {
      if (!(typeof value === 'number' && Number.isFinite(value)) && !(typeof value === 'string' && value.trim())) continue;
      const key = 'import_' + name.replace(/[A-Z]/gu, (letter) => '_' + letter.toLowerCase());
      document.set(key, typeof value === 'string' ? value.trim().slice(0, 1200) : value);
    }
  }
  const body = markdown.slice(header?.end ?? 0).replace(/^(?:[ \t]*\n)+/u, '').trimEnd();
  const original = draft.linkOriginal ? (format === 'image' ? '!' : '') + markdownFileLink(output, source, fileName(source)) : '';
  return '---\n' + document.toString({ lineWidth: 0 }) + '---\n\n' +
    [body || '# ' + draft.title.trim(), original].filter(Boolean).join('\n\n') + '\n';
}
