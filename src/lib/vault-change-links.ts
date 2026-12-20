import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { noteAttachmentReferences } from './markdown';
import { encodePath } from './markdown-file-link';
import { resolvedLinkRewriter } from './note-relocation';
import type { LinkDestination } from './note-relocation';
import { isMarkdown, LinkResolver, linkFragment, projectLinkTarget } from './paths';
import type { VaultLink } from './paths';

export type ProjectText = { path: string; previous: string };
export type RepairTarget = { target: string; wiki: boolean };
export interface LinkSnapshot {
  files: readonly string[];
  notes: readonly ProjectText[];
  canvases: readonly ProjectText[];
}
type LinkRepair = (path: string, link: VaultLink) => LinkDestination | undefined;
type LinkRewrite = (source: string, path: string) => string;
type CanvasRetarget = (path: string, fragment: string) => LinkDestination | undefined;
const localTarget = (link: VaultLink) => Boolean(link.target) && !/^(?:[a-z][\w+.-]*:|\/\/)/iu.test(link.target) && !projectLinkTarget(link);

export function projectLinks(files: readonly string[], notes: readonly ProjectText[]) {
  const references = new Map(notes.map(({ path, previous }) => [path, noteAttachmentReferences(previous)]));
  const aliases = [...references].map(([path, { aliases }]) => [path, aliases] as const);
  const resolver = new LinkResolver(files, aliases);
  const hasFragment = (path: string, fragment: string) => !fragment || !isMarkdown(path) || Boolean(references.get(path)?.hasFragment(fragment));
  const broken = (path: string, link: VaultLink) => {
    if (!localTarget(link)) return false;
    const destination = resolver.resolve(path, link);
    return !destination || !hasFragment(destination, linkFragment(link.target));
  };
  return { resolver, aliases, hasFragment, broken };
}

export function rewriteCanvasLinks(source: string, path: string, rewrite: LinkRewrite, retarget: CanvasRetarget) {
  let data: { nodes?: unknown };
  const bom = source.startsWith('\ufeff') ? 1 : 0;
  const text = source.slice(bom);
  try { data = JSON.parse(text); }
  catch { throw new Error(`Fix the JSON in “${path}” before changing its links.`); }
  if (!Array.isArray(data?.nodes)) throw new Error(`The canvas “${path}” is missing its cards.`);
  const yaml = parseDocument(text, { logLevel: 'silent' });
  const cards = yaml.get('nodes', true);
  if (yaml.errors.length || !isSeq(cards)) throw new Error(`Could not check links in “${path}”.`);
  const edits: { from: number; to: number; insert: string }[] = [];
  for (const card of cards.items) {
    if (!isMap(card)) continue;
    const type = card.get('type');
    if (type === 'text') {
      const value = card.get('text', true);
      if (!isScalar(value) || typeof value.value !== 'string' || !value.range) continue;
      const next = rewrite(value.value, path);
      if (next !== value.value) edits.push({ from: value.range[0], to: value.range[1], insert: JSON.stringify(next) });
    } else if (type === 'file') {
      const file = card.get('file', true);
      const subpath = card.get('subpath', true);
      if (!isScalar(file) || typeof file.value !== 'string' || !file.range) continue;
      const fragment = isScalar(subpath) && typeof subpath.value === 'string' ? subpath.value : '';
      const next = retarget(file.value, fragment);
      if (!next) continue;
      const addFragment = subpath === undefined && next.fragment ? `, "subpath": ${JSON.stringify(next.fragment)}` : '';
      if (next.path !== file.value || addFragment) {
        edits.push({ from: file.range[0], to: file.range[1], insert: JSON.stringify(next.path) + addFragment });
      }
      if (isScalar(subpath) && subpath.range && next.fragment !== fragment) {
        edits.push({ from: subpath.range[0], to: subpath.range[1], insert: JSON.stringify(next.fragment) });
      }
    }
  }
  let result = source;
  for (const { from, to, insert } of edits.sort((a, b) => b.from - a.from)) {
    result = result.slice(0, bom + from) + insert + result.slice(bom + to);
  }
  return result;
}

function visitProjectLinks({ notes, canvases }: LinkSnapshot, resolver: LinkResolver, repair: LinkRepair, skipCanvas?: (path: string) => void) {
  const rewrite = resolvedLinkRewriter(resolver, resolver, () => undefined, repair);
  return [
    ...notes.map((entry) => ({ ...entry, markdown: rewrite(entry.previous, entry.path) })),
    ...canvases.flatMap((entry) => {
      try {
        const markdown = rewriteCanvasLinks(entry.previous, entry.path, rewrite,
          (path, fragment) => repair(entry.path, { target: '/' + encodePath(path.replace(/^\//u, '')) + fragment, wiki: false }));
        return [{ ...entry, markdown }];
      } catch (failure) {
        if (!skipCanvas) throw failure;
        skipCanvas(entry.path);
        return [];
      }
    }),
  ].filter(({ previous, markdown }) => previous !== markdown);
}

export function repairTargetKey({ target, wiki }: RepairTarget) {
  return JSON.stringify([wiki, target]);
}

export function inspectProjectLinks(snapshot: LinkSnapshot, skipCanvas?: (path: string) => void) {
  const { resolver, hasFragment } = projectLinks(snapshot.files, snapshot.notes);
  const targets = new Map<string, RepairTarget & { paths: Set<string> }>();
  const referenced = new Set<string>();
  visitProjectLinks(snapshot, resolver, (path, link) => {
    if (!localTarget(link)) return;
    const destination = resolver.resolve(path, link);
    if (destination) {
      referenced.add(destination);
      if (hasFragment(destination, linkFragment(link.target))) return;
    }
    const key = repairTargetKey(link);
    const found = targets.get(key);
    if (found) found.paths.add(path);
    else targets.set(key, { ...link, paths: new Set([path]) });
    return undefined;
  }, skipCanvas);
  const broken = [...targets.values()].map(({ paths, ...link }) => ({ ...link, paths: [...paths].sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => a.target.localeCompare(b.target) || Number(a.wiki) - Number(b.wiki));
  return { broken, referenced };
}

export function brokenProjectLinks(snapshot: LinkSnapshot) {
  return inspectProjectLinks(snapshot).broken.map(({ paths, ...link }) => ({ ...link, count: paths.length }));
}

export function repairProjectLinks(snapshot: LinkSnapshot, source: RepairTarget, destination: string, fragment: string) {
  if (!snapshot.files.includes(destination)) throw new Error('The replacement file is no longer available.');
  const { resolver, broken, hasFragment } = projectLinks(snapshot.files, snapshot.notes);
  const anchor = fragment.trim().replace(/^#/u, '');
  if (!hasFragment(destination, anchor)) throw new Error('The replacement heading or block does not exist.');
  const replacement = { path: destination, fragment: anchor ? '#' + encodeURIComponent(anchor) : '' };
  return visitProjectLinks(snapshot, resolver, (path, link) => {
    if (link.target === source.target && link.wiki === source.wiki && broken(path, link)) return replacement;
  });
}

export function retargetProjectAttachments(snapshot: LinkSnapshot, replacements: ReadonlyMap<string, string>) {
  const { resolver, aliases } = projectLinks(snapshot.files, snapshot.notes);
  const after = new LinkResolver(snapshot.files.filter((path) => !replacements.has(path)), aliases);
  const retarget = (path: string, fragment: string) => {
    const destination = replacements.get(path);
    if (destination) return { path: destination, fragment };
  };
  const rewrite = resolvedLinkRewriter(resolver, after, retarget);
  return [
    ...snapshot.notes.map((entry) => ({ ...entry, markdown: rewrite(entry.previous, entry.path) })),
    ...snapshot.canvases.map((entry) => ({ ...entry, markdown: rewriteCanvasLinks(entry.previous, entry.path, rewrite, retarget) })),
  ].filter(({ previous, markdown }) => previous !== markdown);
}
