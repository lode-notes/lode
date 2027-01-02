import { t } from './i18n.svelte';
import { headingLinkFragments } from './markdown';
import { fileName, folderWikiLink, newFolderPath, newNotePath, noteTitle, parentPath } from './paths';
import type { LinkResolver, WikiPathStyle } from './paths';

export interface WikiSuggestion {
  title: string;
  detail?: string;
  target: string;
  create?: string;
}

interface WikiContext {
  from: string;
  notes: readonly { path: string }[];
  entries?: readonly { path: string; kind: string }[];
  resolver: LinkResolver;
  aliases: ReadonlyMap<string, readonly string[]>;
  headings: (path: string) => readonly string[];
  canCreate: boolean;
  pathStyle?: WikiPathStyle;
}

const fold = (text: string) => text.normalize('NFC').toLowerCase();
const suggestionLimit = 8;
const lookupBatchSize = 512;
const lookupSliceMs = 6;
// Cache folded labels for the lifetime of each note list or alias array.
const noteKeys = new WeakMap<WikiContext['notes'], { title: string; titleKey: string; pathKey: string }[]>();
const aliasKeys = new WeakMap<readonly string[], string[]>();

export function wikiInputAt(line: string, caret: number) {
  const before = line.slice(0, caret);
  const from = before.lastIndexOf('[[');
  if (from < 0 || before[from - 1] === '!' || before[from - 1] === '[') return;
  const query = before.slice(from + 2);
  const escapes = /\\+$/.exec(before.slice(0, from));
  if (/[\[\]]/.test(query) || (escapes && escapes[0].length % 2)) return;
  const closing = /^\]{1,2}/.exec(line.slice(caret));
  return { from, to: caret + (closing?.[0].length ?? 0), query };
}

function yieldLookup() {
  // A task boundary lets pending editor input run without the nested timer delay.
  return new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      port2.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

export function missingWikiNote(from: string, target: string, notes: WikiContext['notes'], resolver: LinkResolver) {
  return wikiCreationPath(from, target, resolver, (name) =>
    notes.some(({ path }) => fold(noteTitle(path)) === name || fold(fileName(path)) === name));
}

function wikiCreationPath(from: string, target: string, resolver: LinkResolver, hasNoteNamed: (name: string) => boolean) {
  target = target.trim();
  if (!target || /[\[\]#|\r\n]/.test(target) || resolver.resolve(from, { target, wiki: true })) return;
  if (resolver.wikiSuffix(target) === null) return;
  const pieces = target.replace(/^\//, '').split('/');
  const name = pieces.pop()!;
  const stem = noteTitle(name);
  if (stem.trim() !== stem) return;
  if (!target.includes('/') && hasNoteNamed(fold(name))) return;
  let base = target.includes('/') ? '' : parentPath(from);
  if (target.startsWith('./') || target.startsWith('../')) {
    base = parentPath(from);
    if (pieces[0] === '.') pieces.shift();
    while (pieces[0] === '..') {
      if (!base) return;
      base = parentPath(base);
      pieces.shift();
    }
  }
  try {
    const folder = pieces.reduce((parent, part) => {
      if (part.trim() !== part) throw new Error(t('Invalid folder name'));
      return newFolderPath(part, parent);
    }, base);
    return newNotePath(name, folder);
  } catch { return; }
}

export async function wikiSuggestions(query: string, { from, notes, entries, resolver, aliases, headings, canCreate, pathStyle }: WikiContext,
  signal?: AbortSignal): Promise<WikiSuggestion[]> {
  if (signal?.aborted) return [];
  const separator = query.indexOf('|');
  const raw = (separator < 0 ? query : query.slice(0, separator).replace(/\\$/, '')).trim();
  const alias = separator < 0 || !query.slice(separator + 1).trim() ? '' : query.slice(separator);
  if (entries && /^folder:(?!:)/i.test(raw)) {
    const term = fold(raw.slice(7).trim());
    const results: WikiSuggestion[] = [];
    for (const { path, kind } of entries) {
      if (kind !== 'folder' || !fold(path).includes(term)) continue;
      const target = folderWikiLink(path);
      results.push({ title: fileName(path), detail: path, target: alias ? target.split('|')[0] + alias : target });
      if (results.length === suggestionLimit) break;
    }
    return results;
  }
  const hash = raw.indexOf('#');
  if (hash >= 0) {
    const name = raw.slice(0, hash);
    const path = resolver.resolve(from, { target: name || '#', wiki: true });
    if (!path) return [];
    const term = fold(raw.slice(hash + 1).trim());
    const titles = headings(path);
    const fragments = headingLinkFragments(titles.map((title) => ({ title })));
    return titles.flatMap((title, index) => fold(title).includes(term) ? [{ title,
      detail: `${noteTitle(path)} · #${fragments[index]}`, target: `${name}#${fragments[index]}${alias}` }] : [])
      .slice(0, suggestionLimit);
  }

  const term = fold(raw.replace(/^\//, ''));
  let keys = noteKeys.get(notes);
  if (!keys) noteKeys.set(notes, keys = []);
  const matches: WikiSuggestion[][] = [[], [], []];
  const checkNoteName = canCreate && !raw.includes('/');
  const fileSuffix = `/${term}`;
  let hasNoteNamed = false;
  function rank(title: string, path?: string) {
    if (title === term || path === term) return 0;
    if (title.startsWith(term) || path?.startsWith(term)) return 1;
    return title.includes(term) || path?.includes(term) ? 2 : -1;
  }
  const first = matches[term ? 0 : 1];
  let deadline = performance.now() + lookupSliceMs;
  for (let offset = 0; offset < notes.length && first.length < suggestionLimit; offset += lookupBatchSize) {
    const end = Math.min(offset + lookupBatchSize, notes.length);
    for (let i = offset; i < end && first.length < suggestionLimit; i++) {
      const { path } = notes[i];
      let key = keys[i];
      if (!key) {
        const title = noteTitle(path);
        keys[i] = key = { title, titleKey: fold(title), pathKey: fold(path) };
      }
      const { title, titleKey, pathKey } = key;
      const noteMatches = matches[rank(titleKey, pathKey)];
      if (checkNoteName && noteMatches) hasNoteNamed ||= titleKey === term || pathKey === term || pathKey.endsWith(fileSuffix);
      let target: string | undefined;
      let folder: string | undefined;
      // Later notes can still outrank earlier ones. Resolve targets only for buckets with room.
      if (noteMatches && noteMatches.length < suggestionLimit) {
        target = resolver.wikiTarget(from, path, pathStyle);
        if (!target) continue;
        folder = parentPath(path) || t('Project root');
        noteMatches.push({ title, detail: folder, target: target + (alias || (target.includes('/') ? `|${title}` : '')) });
      }
      const names = term ? aliases.get(path) : undefined;
      if (!names?.length) continue;
      let namesKeys = aliasKeys.get(names);
      if (!namesKeys) aliasKeys.set(names, namesKeys = names.map(fold));
      for (let j = 0; j < names.length; j++) {
        const aliasMatches = matches[rank(namesKeys[j])];
        if (!aliasMatches || aliasMatches.length >= suggestionLimit) continue;
        target ??= resolver.wikiTarget(from, path, pathStyle);
        if (!target) break;
        folder ??= parentPath(path) || t('Project root');
        const name = names[j];
        const display = /[\]\r\n]/.test(name) ? '' : `|${name}`;
        aliasMatches.push({ title: name, detail: `${title} · ${folder}`, target: target + (alias || display) });
      }
    }
    if (first.length < suggestionLimit && end < notes.length && performance.now() >= deadline) {
      await yieldLookup();
      if (signal?.aborted) return [];
      deadline = performance.now() + lookupSliceMs;
    }
  }
  const choices = matches.flat().slice(0, suggestionLimit);
  const create = canCreate && !matches[0].length && wikiCreationPath(from, raw, resolver, () => hasNoteNamed);
  if (create) choices.push({ title: t('Create {title}', { title: noteTitle(create) }), detail: create, target: raw + alias, create });
  return choices;
}
