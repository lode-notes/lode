import { frontmatter, searchProperties } from '../../lib/frontmatter';
import { markdownBlockTokens } from '../../lib/markdown';
import { isMarkdown } from '../../lib/paths';
import type { LinkResolver, VaultLink } from '../../lib/paths';
import type { RelationshipFields } from '../../lib/built-in-settings';

const inverse = new Map([
  ['up', 'down'], ['down', 'up'], ['prev', 'next'], ['next', 'prev'], ['same', 'same'],
]);

interface Declaration extends VaultLink { field: string }
interface CachedNote { source: string | undefined; header: string | undefined; declarations: Declaration[] }
type Groups = Map<string, Set<string>>;
const noLinks: ReadonlySet<string> = new Set();
const noGroups: ReadonlyMap<string, ReadonlySet<string>> = new Map();

function readDeclarations(source: string, fields: ReadonlyMap<string, string>): Declaration[] {
  const declarations: Declaration[] = [];
  for (const [name, values] of searchProperties(source)) {
    const property = name.trim().toLowerCase();
    const field = fields.get(property) ?? property;
    if (!inverse.has(field) && !/^relationship\.\S/u.test(field)) continue;
    for (const value of values) {
      if (typeof value !== 'string') continue;
      const text = value.trim();
      if (!text.startsWith('[')) continue;
      const [paragraph] = markdownBlockTokens(text);
      if (paragraph?.type !== 'paragraph' || paragraph.raw !== text || paragraph.tokens?.length !== 1) continue;
      const [token] = paragraph.tokens;
      if (token.type === 'wiki' && typeof token.target === 'string') {
        declarations.push({ field, target: token.target, wiki: true });
      } else if (token.type === 'link' && typeof token.href === 'string' && !/^(?:[a-z][\w+.-]*:|\/\/)/iu.test(token.href)) {
        declarations.push({ field, target: token.href, wiki: false });
      }
    }
  }
  return declarations;
}

function add(groups: Map<string, Groups>, path: string, field: string, target: string) {
  let group = groups.get(path);
  if (!group) groups.set(path, group = new Map());
  let targets = group.get(field);
  if (!targets) group.set(field, targets = new Set());
  targets.add(target);
}

export class RelationshipGraph {
  constructor(private readonly edges = new Map<string, Groups>(), private readonly missing = new Map<string, Groups>()) {}

  groups(path: string): ReadonlyMap<string, ReadonlySet<string>> { return this.edges.get(path) ?? noGroups; }
  unresolved(path: string): ReadonlyMap<string, ReadonlySet<string>> { return this.missing.get(path) ?? noGroups; }
  links(path: string, field: string) { return this.edges.get(path)?.get(field) ?? noLinks; }

  ancestors(path: string) {
    // Find the nearest root when there are several parents. The visited map also bounds cycles.
    const queue = [path];
    const towardNote = new Map<string, string>();
    let ancestor = path;
    for (const candidate of queue) {
      ancestor = candidate;
      const parents = this.links(candidate, 'up');
      if (!parents.size) break;
      for (const parent of parents) {
        if (parent === path || towardNote.has(parent)) continue;
        towardNote.set(parent, candidate);
        queue.push(parent);
      }
    }
    const trail: string[] = [];
    while (ancestor !== path) {
      trail.push(ancestor);
      ancestor = towardNote.get(ancestor)!;
    }
    return trail;
  }
}

export class RelationshipIndex {
  private notes = new Map<string, CachedNote>();
  private resolver?: LinkResolver;
  private graph = new RelationshipGraph();
  private fieldKey = '';

  update(notes: readonly { path: string }[], sourceFor: (path: string) => string | undefined, resolver: LinkResolver, aliases?: RelationshipFields) {
    const key = JSON.stringify(aliases ?? null);
    if (key !== this.fieldKey) {
      this.fieldKey = key;
      this.notes.clear();
      this.resolver = undefined;
    }
    const fields = new Map(Object.entries(aliases ?? {}).map(([field, name]) => [name.trim().toLowerCase(), field]));
    const current = new Map<string, CachedNote>();
    let changed = this.resolver !== resolver || notes.length !== this.notes.size;
    for (const { path } of notes) {
      const source = sourceFor(path);
      const previous = this.notes.get(path);
      if (previous && previous.source === source) {
        current.set(path, previous);
        continue;
      }
      const header = source ? frontmatter(source)?.text : undefined;
      const declarations = previous && previous.header === header ? previous.declarations : header && source ? readDeclarations(source, fields) : [];
      if (declarations !== previous?.declarations) changed = true;
      current.set(path, { source, header, declarations });
    }
    this.notes = current;
    if (!changed) return this.graph;

    const edges = new Map<string, Groups>();
    const missing = new Map<string, Groups>();
    const inferred: { path: string; field: string; target: string }[] = [];
    for (const [path, { declarations }] of current) {
      for (const { field, ...link } of declarations) {
        const target = resolver.resolve(path, link);
        const reverse = inverse.get(field);
        if (!target || !isMarkdown(target) || !current.has(target)) add(missing, path, field, link.target);
        else if (target !== path) {
          add(edges, path, field, target);
          inferred.push({ path: target, field: reverse ?? `incoming:${field}`, target: path });
        }
      }
    }
    // Keep direct links ahead of inferred links in each group.
    for (const { path, field, target } of inferred) add(edges, path, field, target);
    this.resolver = resolver;
    this.graph = new RelationshipGraph(edges, missing);
    return this.graph;
  }
}
