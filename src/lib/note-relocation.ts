import { markdownEditor } from './markdown-syntax';
import { wikiSyntax } from './markdown';
import { frontmatter, frontmatterMetadata, noteCover } from './frontmatter';
import { fileName, isMarkdown, linkFragment, LinkResolver, noteTitle } from './paths';
import type { VaultLink } from './paths';
import { encodePath, escapeMarkdownLabel, markdownFileLink, relativePath } from './markdown-file-link';
export { markdownFileLink } from './markdown-file-link';

interface Edit {
  from: number;
  to: number;
  insert: string;
}

function fragmentOf(target: string) {
  const hash = target.indexOf('#');
  return hash === -1 ? '' : target.slice(hash);
}

export function markdownNoteLink(from: string, to: string) {
  return markdownFileLink(from, to, noteTitle(to));
}

const referenceKey = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase();

export function markdownReferences(source: string) {
  const references = new Map<string, string>();
  markdownEditor.language.parser.parse(source).iterate({ enter(node) {
    if (node.name !== 'LinkReference') return;
    const label = node.node.getChild('LinkLabel');
    const url = node.node.getChild('URL');
    const title = node.node.getChild('LinkTitle');
    if (!label || !url) return false;
    const key = referenceKey(source.slice(label.from + 1, label.to - 1));
    if (!references.has(key)) references.set(key, source.slice(url.from, url.to) + (title ? ' ' + source.slice(title.from, title.to) : ''));
    return false;
  } });
  return references;
}

export function preserveReferenceLinks(source: string, original: ReadonlyMap<string, string>, competing?: ReadonlyMap<string, string>,
  dropConflictingDefinitions = false) {
  if (!original.size) return source;
  const local = competing ? original : markdownReferences(source);
  const edits: Edit[] = [];
  markdownEditor.language.parser.parse(source).iterate({ enter(node) {
    if (dropConflictingDefinitions && node.name === 'LinkReference') {
      const label = node.node.getChild('LinkLabel');
      if (label && competing?.has(referenceKey(source.slice(label.from + 1, label.to - 1)))) {
        edits.push({ from: node.from, to: node.to + Number(source[node.to] === '\n'), insert: '' });
      }
      return false;
    }
    if ((node.name !== 'Link' && node.name !== 'Image') || node.node.getChild('URL')) return;
    const [open, close] = node.node.getChildren('LinkMark');
    const label = node.node.getChild('LinkLabel');
    if (!close || (!label && node.to !== close.to)) return;
    const name = label && label.to - label.from > 2 ? source.slice(label.from + 1, label.to - 1) : source.slice(open.to, close.from);
    const key = referenceKey(name);
    const target = original.get(key);
    if (target !== undefined && (local.get(key) !== target || competing?.has(key))) {
      edits.push({ from: close.to, to: node.to, insert: `(${target})` });
    }
  } });
  return applyEdits(source, edits.sort((a, b) => a.from - b.from));
}

function applyEdits(source: string, edits: readonly Edit[]) {
  let result = '';
  let offset = 0;
  for (const edit of edits) {
    result += source.slice(offset, edit.from) + edit.insert;
    offset = edit.to;
  }
  return result + source.slice(offset);
}

export interface LinkDestination {
  path: string;
  fragment: string;
}

export function noteLinkAliases(notes: readonly { path: string; previous: string }[]) {
  return notes.flatMap(({ path, previous }) => {
    const header = frontmatter(previous);
    const aliases = header ? frontmatterMetadata(header.text).aliases : [];
    return aliases.length ? [[path, aliases] as const] : [];
  });
}

export function projectRelocationRewriter(files: readonly string[], notes: readonly { path: string; previous: string }[],
  paths: ReadonlyMap<string, string>) {
  const aliases = noteLinkAliases(notes);
  return noteLinkRewriter(new LinkResolver(files, aliases),
    new LinkResolver(files.map((path) => paths.get(path) ?? path), aliases.map(([path, names]) => [paths.get(path) ?? path, names])),
    paths);
}

export function resolvedLinkRewriter(before: LinkResolver, after: LinkResolver,
  retarget: (path: string, fragment: string) => LinkDestination | undefined,
  repair?: (path: string, link: VaultLink) => LinkDestination | undefined) {
  return (source: string, path: string, nextPath = path) => {
    const bom = source.startsWith('\ufeff') ? 1 : 0;
    const markdown = source.slice(bom);
    // Lezer's table delimiter parser expects LF. Record removed CRs to preserve the original line endings.
    const removedReturns: number[] = [];
    const parseSource = markdown.replace(/\r\n?/g, (ending, offset: number) => {
      if (ending.length === 2) removedReturns.push(offset - removedReturns.length);
      return '\n';
    });
    const edits: Edit[] = [];

    function newTarget(target: string, wiki: boolean) {
      if (!target) return;
      const link = { target, wiki };
      const repaired = repair?.(path, link);
      if (repaired) return repaired;
      const resolved = before.resolve(path, link);
      if (!resolved) return;
      const fragment = fragmentOf(target);
      const replacement = retarget(resolved, fragment);
      const destination = replacement ?? { path: resolved, fragment };
      const pathname = target.slice(0, target.length - fragment.length);
      const lostUniqueSuffix = wiki && before.wikiSuffix(pathname) === resolved && after.wikiSuffix(pathname) !== destination.path;
      if (!lostUniqueSuffix && destination.fragment === fragment && after.resolve(nextPath, link) === destination.path) return;
      return destination;
    }

    markdownEditor.language.parser.parse(parseSource).iterate({ enter(node) {
      if (node.name === 'WikiLink' || node.name === 'WikiImage') {
        const raw = parseSource.slice(node.from, node.to);
        const match = wikiSyntax.exec(raw);
        if (!match) return;
        const [, embed, original, label] = match;
        const target = original.trim();
        const changed = newTarget(target, true);
        if (!changed) return;
        const { path: wanted, fragment } = changed;
        const originalFragment = fragmentOf(target);
        const pathname = target.slice(0, target.length - originalFragment.length);
        const name = isMarkdown(wanted) && !isMarkdown(pathname) ? wanted.slice(0, -3) : wanted;
        const relative = relativePath(nextPath, name);
        const preferred = pathname.startsWith('/') ? `/${name}`
          : /^\.\.?\//.test(pathname) ? (relative.startsWith('../') ? relative : `./${relative}`)
            : after.wikiTarget(nextPath, wanted, 'shortest', isMarkdown(pathname));
        const replacement = [...(!pathname && wanted === nextPath && fragment ? [''] : []), preferred, `/${name}`, `/${wanted}`].find((candidate) =>
          candidate !== undefined &&
          !/[\]#|\r\n]/.test(candidate) && after.resolve(nextPath, { target: candidate + fragment, wiki: true }) === wanted);
        if (replacement !== undefined) {
          const from = node.from + embed.length + 2 + original.length - original.trimStart().length;
          if (replacement + fragment !== target) edits.push({ from, to: from + target.length, insert: replacement + fragment });
          const usedAlias = pathname && !pathname.includes('/') && before.wikiSuffix(pathname) === undefined
            && before.resolve(path, { target, wiki: true }) === wanted;
          if (!label && pathname && !pathname.includes('/') && (replacement.includes('/') || usedAlias)) {
            const display = usedAlias ? target : fileName(name) + fragment;
            if (!/[\]|\r\n]/.test(display)) {
              let parent = node.node.parent;
              while (parent && parent.name !== 'TableCell') parent = parent.parent;
              edits.push({ from: node.to - 2, to: node.to - 2, insert: (parent ? '\\|' : '|') + display });
            }
          } else if (label && pathname.includes('/')) {
            const originalName = fileName(pathname);
            const displayName = fileName(name);
            const display = label === originalName ? displayName
              : label === originalName + originalFragment ? displayName + fragment : label;
            if (display !== label && !/[\]|\r\n]/.test(display)) {
              edits.push({ from: node.to - 2 - label.length, to: node.to - 2, insert: display });
            }
          }
        } else {
          const display = escapeMarkdownLabel(label?.trim() || noteTitle(wanted));
          const anchor = fragment ? `#${encodeURIComponent(linkFragment(fragment))}` : '';
          edits.push({ from: node.from, to: node.to, insert: `${embed}[${display}](</${encodePath(wanted)}${anchor}>)` });
        }
        return false;
      }

      if (node.name !== 'URL' || !['Link', 'Image', 'LinkReference'].includes(node.node.parent?.name ?? '')) return;
      const raw = parseSource.slice(node.from, node.to);
      const wrapped = raw.startsWith('<') && raw.endsWith('>');
      const inner = wrapped ? raw.slice(1, -1) : raw;
      const target = inner.replace(/\\([!-/:-@\[-`{-~])/g, '$1');
      const changed = newTarget(target, false);
      if (!changed) return;
      const { path: wanted, fragment } = changed;
      const targetPath = target.startsWith('#') && wanted === nextPath && fragment ? ''
        : target.startsWith('/') ? `/${wanted}` : relativePath(nextPath, wanted);
      const insert = encodePath(targetPath) + (fragment === fragmentOf(target) ? fragmentOf(inner) : fragment);
      if (insert !== inner) edits.push({ from: node.from + Number(wrapped), to: node.to - Number(wrapped), insert });
    } });

    const header = frontmatter(parseSource);
    const cover = header && noteCover(header.text);
    const replacement = cover && newTarget(cover.target, false);
    if (header && cover && replacement) {
      const [start, end] = cover.range;
      const insert = JSON.stringify('/' + encodePath(replacement.path)) + (header.text[end - 1] === '\n' ? '\n' : '');
      edits.push({ from: header.start + start, to: header.start + end, insert });
      edits.sort((a, b) => a.from - b.from);
    }

    let skipped = 0;
    function originalOffset(offset: number) {
      while (skipped < removedReturns.length && removedReturns[skipped] < offset) skipped++;
      return offset + skipped;
    }
    return source.slice(0, bom) + applyEdits(markdown, edits.map(({ from, to, insert }) =>
      ({ from: originalOffset(from), to: originalOffset(to), insert })));
  };
}

export function noteLinkRewriter(before: LinkResolver, after: LinkResolver, moves: ReadonlyMap<string, string>) {
  const rewrite = resolvedLinkRewriter(before, after, (path, fragment) => {
    const destination = moves.get(path);
    if (destination) return { path: destination, fragment };
  });
  return (source: string, path: string) => rewrite(source, path, moves.get(path));
}
