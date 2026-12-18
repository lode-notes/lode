import { headingLinkFragments } from './markdown';
import { fileName, newFolderPath, newNotePath, noteTitle, parentPath } from './paths';
import type { LinkResolver, WikiPathStyle } from './paths';

export interface WikiSuggestion {
  title: string;
  detail?: string;
  target: string;
  create?: string;
}

interface WikiIndexEntry {
  aliases: readonly string[];
  headings: readonly string[];
}

interface WikiContext {
  from: string;
  notes: readonly { path: string }[];
  resolver: LinkResolver;
  index: ReadonlyMap<string, WikiIndexEntry>;
  headings: (path: string) => readonly string[];
  canCreate: boolean;
  pathStyle?: WikiPathStyle;
}

const fold = (text: string) => text.normalize('NFC').toLowerCase();
const suggestionLimit = 8;

export function missingWikiNote(from: string, target: string, notes: WikiContext['notes'], resolver: LinkResolver) {
  target = target.trim();
  if (!target || /[\[\]#|\r\n]/.test(target) || resolver.resolve(from, { target, wiki: true })) return;
  if (resolver.wikiSuffix(target) === null) return;
  const pieces = target.replace(/^\//, '').split('/');
  const name = pieces.pop()!;
  const stem = noteTitle(name);
  if (stem.trim() !== stem) return;
  if (!target.includes('/') && notes.some(({ path }) => fold(noteTitle(path)) === fold(name) || fold(fileName(path)) === fold(name))) return;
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
      if (part.trim() !== part) throw new Error('Invalid folder name');
      return newFolderPath(part, parent);
    }, base);
    return newNotePath(name, folder);
  } catch { return; }
}

export function wikiSuggestions(query: string, { from, notes, resolver, index, headings, canCreate, pathStyle }: WikiContext): WikiSuggestion[] {
  const separator = query.indexOf('|');
  const raw = (separator < 0 ? query : query.slice(0, separator).replace(/\\$/, '')).trim();
  const alias = separator < 0 || !query.slice(separator + 1).trim() ? '' : query.slice(separator);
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
  const matches: WikiSuggestion[][] = [[], [], []];
  function rank(value: string, path = '') {
    const text = fold(value);
    if (text === term || path === term) return 0;
    if (text.startsWith(term) || path.startsWith(term)) return 1;
    return text.includes(term) || path.includes(term) ? 2 : -1;
  }
  for (const { path } of notes) {
    const title = noteTitle(path);
    const rankForNote = rank(title, fold(path));
    const aliases = term ? index.get(path)?.aliases : undefined;
    if (rankForNote < 0 && !aliases?.some((name) => rank(name) >= 0)) continue;
    const target = resolver.wikiTarget(from, path, pathStyle);
    if (!target) continue;
    const folder = parentPath(path) || 'Project root';
    if (rankForNote >= 0 && matches[rankForNote].length < suggestionLimit) {
      matches[rankForNote].push({ title, detail: folder, target: target + (alias || (target.includes('/') ? `|${title}` : '')) });
    }
    for (const name of aliases ?? []) {
      const match = rank(name);
      if (match >= 0 && matches[match].length < suggestionLimit) {
        const display = /[\]\r\n]/.test(name) ? '' : `|${name}`;
        matches[match].push({ title: name, detail: `${title} · ${folder}`, target: target + (alias || display) });
      }
    }
    if ((!term && matches[1].length >= suggestionLimit) || matches[0].length >= suggestionLimit) break;
  }
  const choices = matches.flat().slice(0, suggestionLimit);
  const create = canCreate && !matches[0].length && missingWikiNote(from, raw, notes, resolver);
  if (create) choices.push({ title: `Create ${noteTitle(create)}`, detail: create, target: raw + alias, create });
  return choices;
}
