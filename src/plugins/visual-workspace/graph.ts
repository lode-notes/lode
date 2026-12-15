import { tagKey } from '../../lib/note-tags';
import { fileName, isMarkdown, LinkResolver, noteTitle } from '../../lib/paths';
import type { VaultLink } from '../../lib/paths';
import type { SearchDocument } from '../../lib/vault-search';
import type { SceneEdge, SceneNode } from './scene';
import type { PluginGraphExtensions, PluginGraphLayoutInput, PluginGraphPoint } from '@lode/plugin-sdk';

export type GraphNode = { id: string; label: string } & (
  { kind: 'note' | 'attachment'; path: string } | { kind: 'tag'; tag: string });
export type OrphanFilter = 'all' | 'hide' | 'only';

export interface ProjectGraph {
  nodes: ReadonlyMap<string, GraphNode>;
  edges: readonly SceneEdge[];
  neighbors: ReadonlyMap<string, ReadonlySet<string>>;
}

export type GraphColorContribution = { id: string; color: Parameters<PluginGraphExtensions['registerNodeColor']>[1] };
export type GraphLayoutContribution = { id: string; title: string; layout: Parameters<PluginGraphExtensions['registerLayout']>[2] };

export function graphNodeColors(graph: ProjectGraph, nodes: readonly SceneNode[], colors: ReadonlyMap<string, string>,
  styles: readonly GraphColorContribution[], center?: string) {
  if (!styles.length) return colors;
  const result = new Map(colors);
  for (const { id } of nodes) {
    const node = graph.nodes.get(id);
    if (!node) continue;
    for (const { color } of styles) {
      const value = color({ ...node }, center);
      if (value !== null) result.set(id, value);
    }
  }
  return result;
}

export function graphPluginLayout(graph: ProjectGraph, nodes: SceneNode[], edges: readonly SceneEdge[],
  layout: GraphLayoutContribution, center?: string): SceneNode[] {
  const input: PluginGraphLayoutInput = {
    center,
    nodes: nodes.map((node) => ({ ...graph.nodes.get(node.id)!, ...node })),
    edges: edges.map(({ from, to, toArrow }) => ({ from, to, directed: !!toArrow })),
  };
  const positions = new Map<string, PluginGraphPoint>();
  for (const point of layout.layout(input)) {
    if (point && Number.isFinite(point.x) && Number.isFinite(point.y)
      && Math.abs(point.x) <= 10_000_000 && Math.abs(point.y) <= 10_000_000) positions.set(point.id, point);
  }
  return positions.size ? nodes.map((node) => {
    const point = positions.get(node.id);
    return point ? { ...node, x: point.x, y: point.y } : node;
  }) : nodes;
}

export async function buildProjectGraph(paths: readonly string[], documents: readonly SearchDocument[],
  links: (path: string) => Iterable<VaultLink>, signal: AbortSignal): Promise<ProjectGraph> {
  signal.throwIfAborted();
  const metadata = new Map(documents.map(({ path, tags, aliases }) => [path, { tags, aliases }]));
  const resolver = new LinkResolver(paths, documents.flatMap(({ path, aliases }) => aliases?.length ? [[path, aliases] as const] : []));
  const nodes = new Map<string, GraphNode>();
  const neighbors = new Map<string, Set<string>>();
  const edges: SceneEdge[] = [];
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
    if (isMarkdown(path)) {
      const targets = new Set<string>();
      for (const link of links(path)) {
        const target = resolver.resolve(path, link);
        if (target && target !== path && nodes.has(target)) targets.add(target);
      }
      for (const target of targets) connect(path, target, true);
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

export function graphNodeKinds(graph: ProjectGraph, tags: boolean, attachments: boolean): ProjectGraph {
  if (tags && attachments) return graph;
  const nodes = new Map<string, GraphNode>();
  const neighbors = new Map<string, Set<string>>();
  const edges: SceneEdge[] = [];
  for (const [id, node] of graph.nodes) {
    if (node.kind === 'tag' && !tags || node.kind === 'attachment' && !attachments) continue;
    nodes.set(id, node);
    neighbors.set(id, new Set());
  }
  for (const edge of graph.edges) {
    const from = neighbors.get(edge.from);
    const to = neighbors.get(edge.to);
    if (!from || !to) continue;
    from.add(edge.to);
    to.add(edge.from);
    edges.push(edge);
  }
  return { nodes, neighbors, edges };
}

export function graphDistances(graph: ProjectGraph, center: string, hops: number) {
  const distances = new Map<string, number>();
  if (!graph.nodes.has(center)) return distances;
  distances.set(center, 0);
  const queue = [center];
  for (let index = 0; index < queue.length; index++) {
    const from = queue[index];
    const next = distances.get(from)! + 1;
    if (next > hops) break;
    for (const to of graph.neighbors.get(from) ?? []) {
      if (distances.has(to)) continue;
      distances.set(to, next);
      queue.push(to);
    }
  }
  return distances;
}

const nodeWidth = 160;
const nodeHeight = 36;

function componentOrder(graph: ProjectGraph, visible: ReadonlySet<string>) {
  const order: string[] = [];
  const seen = new Set<string>();
  const ranked = [...visible].sort((a, b) => graph.neighbors.get(b)!.size - graph.neighbors.get(a)!.size || a.localeCompare(b));
  for (const start of ranked) {
    if (seen.has(start)) continue;
    let index = order.length;
    order.push(start);
    seen.add(start);
    for (; index < order.length; index++) {
      for (const next of graph.neighbors.get(order[index]) ?? []) {
        if (!visible.has(next) || seen.has(next)) continue;
        order.push(next);
        seen.add(next);
      }
    }
  }
  return order;
}

function localLayout(visible: ReadonlySet<string>, distances: ReadonlyMap<string, number>) {
  const rings = new Map<number, string[]>();
  for (const id of visible) {
    const distance = distances.get(id)!;
    const ring = rings.get(distance) ?? [];
    ring.push(id);
    rings.set(distance, ring);
  }
  const nodes: SceneNode[] = [];
  let radius = 0;
  for (const [distance, ring] of [...rings].sort(([a], [b]) => a - b)) {
    if (distance) radius = Math.max(radius + 175, distance * 175, ring.length * 198 / (2 * Math.PI));
    ring.forEach((id, index) => {
      const angle = (index / ring.length - .25) * 2 * Math.PI;
      nodes.push({ id, x: Math.cos(angle) * radius - nodeWidth / 2, y: Math.sin(angle) * radius - nodeHeight / 2,
        width: nodeWidth, height: nodeHeight });
    });
  }
  return nodes;
}

export function exploreGraph(graph: ProjectGraph, options: { center?: string; hops: number; filter: string; orphans: OrphanFilter }) {
  const center = options.center && graph.nodes.has(options.center) ? options.center : undefined;
  const distances = center ? graphDistances(graph, center, options.hops) : undefined;
  const query = options.filter.trim().normalize('NFC').toLowerCase();
  const visible = new Set<string>();
  for (const [id, node] of graph.nodes) {
    if (id !== center) {
      if (distances && !distances.has(id)) continue;
      const orphan = !graph.neighbors.get(id)?.size;
      if (options.orphans === 'hide' && orphan || options.orphans === 'only' && !orphan) continue;
      if (query && !('path' in node ? node.path : node.label).normalize('NFC').toLowerCase().includes(query)) continue;
    }
    visible.add(id);
  }
  const columns = Math.max(1, Math.ceil(Math.sqrt(visible.size * .6)));
  const nodes = distances ? localLayout(visible, distances) : componentOrder(graph, visible).map((id, index): SceneNode => ({
    id, x: (index % columns) * 205, y: Math.floor(index / columns) * 76, width: nodeWidth, height: nodeHeight,
  }));
  return { nodes, edges: graph.edges.filter(({ from, to }) => visible.has(from) && visible.has(to)), visible, distances };
}
