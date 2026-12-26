import { tagKey } from './note-tags';
import { fileName, isCanvas, isMarkdown, LinkResolver, noteTitle, unresolvedWikiTarget } from './paths';
import type { VaultLink } from './paths';
import type { SearchDocument } from './vault-search';
import type { PluginGraphExtensions } from '@lode/plugin-sdk';

export interface GraphEdge { id: string; from: string; to: string; toArrow: boolean }
export type GraphNode = { id: string; label: string } & (
  { kind: 'note' | 'attachment'; path: string } | { kind: 'tag'; tag: string } | { kind: 'unresolved'; target: string });

export interface ProjectGraph {
  nodes: ReadonlyMap<string, GraphNode>;
  edges: readonly GraphEdge[];
  neighbors: ReadonlyMap<string, ReadonlySet<string>>;
}

export type GraphColorContribution = { id: string; color: Parameters<PluginGraphExtensions['registerNodeColor']>[1] };
export type GraphLayoutContribution = { id: string; title: string; layout: Parameters<PluginGraphExtensions['registerLayout']>[2] };

export async function buildProjectGraph(paths: readonly string[], documents: readonly SearchDocument[],
  links: (path: string) => Iterable<VaultLink>, signal: AbortSignal, includeUnresolved = false): Promise<ProjectGraph> {
  signal.throwIfAborted();
  const metadata = new Map(documents.map(({ path, tags, aliases }) => [path, { tags, aliases }]));
  const resolver = new LinkResolver(paths, documents.flatMap(({ path, aliases }) => aliases?.length ? [[path, aliases] as const] : []));
  const nodes = new Map<string, GraphNode>();
  const neighbors = new Map<string, Set<string>>();
  const edges: GraphEdge[] = [];
  for (const path of paths) {
    const note = isMarkdown(path);
    nodes.set(path, { id: path, kind: note ? 'note' : 'attachment', path, label: note ? noteTitle(path) : fileName(path) });
    neighbors.set(path, new Set());
  }

  function connect(from: string, to: string, toArrow: boolean) {
    neighbors.get(from)!.add(to);
    neighbors.get(to)!.add(from);
    edges.push({ id: JSON.stringify([from, to]), from, to, toArrow });
  }

  let sliceStarted = performance.now();
  for (const path of paths) {
    if (isMarkdown(path) || isCanvas(path)) {
      const targets = new Set<string>();
      for (const link of links(path)) {
        const target = resolver.resolve(path, link);
        if (target) {
          if (target !== path && nodes.has(target)) targets.add(target);
        } else if (includeUnresolved) {
          const missing = unresolvedWikiTarget(path, link);
          if (!missing) continue;
          const id = 'unresolved:' + missing.key;
          if (!nodes.has(id)) {
            nodes.set(id, { id, kind: 'unresolved', target: missing.path, label: fileName(missing.path) });
            neighbors.set(id, new Set());
          }
          targets.add(id);
        }
      }
      for (const target of targets) connect(path, target, true);
    }
    if (isMarkdown(path)) {
      const tags = new Set<string>();
      for (const tag of metadata.get(path)?.tags ?? []) {
        const id = 'tag:' + tagKey(tag);
        if (tags.has(id)) continue;
        tags.add(id);
        if (!nodes.has(id)) {
          nodes.set(id, { id, kind: 'tag', tag, label: '#' + tag });
          neighbors.set(id, new Set());
        }
        connect(path, id, false);
      }
    }
    if (performance.now() - sliceStarted > 12) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      sliceStarted = performance.now();
    }
  }
  signal.throwIfAborted();
  return { nodes, neighbors, edges };
}
