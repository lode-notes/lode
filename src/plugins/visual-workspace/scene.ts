export interface Rect { x: number; y: number; width: number; height: number }
export type Side = 'top' | 'right' | 'bottom' | 'left';
export interface SceneNode extends Rect { id: string }
export interface SceneEdge {
  id: string;
  from: string;
  to: string;
  fromSide?: Side;
  toSide?: Side;
  fromArrow?: boolean;
  toArrow?: boolean;
  label?: string;
  color?: string;
}

const colors: Record<string, string> = { '1': '#fa5252', '2': '#ff922b', '3': '#fcc419', '4': '#51cf66', '5': '#22b8cf', '6': '#845ef7' };
export const canvasSides: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const side = (value: unknown) => typeof value === 'string' && canvasSides.includes(value as Side) ? value as Side : undefined;
const string = (value: unknown, limit: number) => typeof value === 'string' ? value.slice(0, limit) : '';
export const canvasCoordinateLimit = 10_000_000;
const coordinate = (value: unknown): value is number => typeof value === 'number' && Math.abs(value) <= canvasCoordinateLimit;
function color(value: unknown) {
  if (typeof value !== 'string') return;
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  if (/^[1-6]$/.test(value)) return colors[value];
}

export interface CanvasNode extends SceneNode {
  type: 'text' | 'file' | 'link' | 'group';
  text: string;
  color?: string;
  subpath?: string;
}

export const canvasByteLimit = 8 * 1024 * 1024;
export const canvasNodeLimit = 2_000;
export const canvasEdgeLimit = 5_000;
export type CanvasItem = Record<string, unknown>;
export type CanvasDocument = CanvasItem & { nodes: unknown[]; edges: unknown[] };

export function canvasItem(value: unknown): value is CanvasItem {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function readCanvasDocument(source: string): CanvasDocument {
  let data: unknown;
  try { data = JSON.parse(source.replace(/^\uFEFF/, '')); }
  catch { throw new Error('This .canvas file does not contain valid JSON.'); }
  if (!canvasItem(data) || ('nodes' in data && !Array.isArray(data.nodes)) || ('edges' in data && !Array.isArray(data.edges))) {
    throw new Error('The JSON Canvas nodes or edges field must be an array.');
  }
  const nodes = Array.isArray(data.nodes) ? data.nodes : [];
  const edges = Array.isArray(data.edges) ? data.edges : [];
  if (nodes.length > canvasNodeLimit || edges.length > canvasEdgeLimit) {
    throw new Error('Lode supports up to 2,000 cards and 5,000 connections per canvas.');
  }
  return { ...data, nodes, edges };
}

export function parseCanvas(source: string) { return canvasScene(readCanvasDocument(source)); }

export function canvasScene(data: CanvasDocument) {
  const nodes: CanvasNode[] = [];
  const edges: SceneEdge[] = [];
  const nodeItems = new Map<string, CanvasItem>();
  const edgeItems = new Map<string, CanvasItem>();
  for (const entry of data.nodes) {
    if (!canvasItem(entry)) continue;
    const { id, type, x, y, width, height } = entry;
    if (typeof id !== 'string' || !id || nodeItems.has(id) ||
        !coordinate(x) || !coordinate(y) || !coordinate(width) || width <= 0 || !coordinate(height) || height <= 0) continue;
    if (type !== 'text' && type !== 'file' && type !== 'link' && type !== 'group') continue;
    const text = type === 'text' ? string(entry.text, 8_000) : type === 'group' ? string(entry.label, 500)
      : type === 'file' ? string(entry.file, 4_096) : string(entry.url, 8_000);
    const subpath = string(entry.subpath, 4_096);
    nodes.push({ id, type, x, y, width, height, text, color: color(entry.color), subpath: subpath.startsWith('#') ? subpath : undefined });
    nodeItems.set(id, entry);
  }
  for (const entry of data.edges) {
    if (!canvasItem(entry)) continue;
    const { id, fromNode, toNode } = entry;
    if (typeof id !== 'string' || !id || edgeItems.has(id) || typeof fromNode !== 'string' ||
        typeof toNode !== 'string' || !nodeItems.has(fromNode) || !nodeItems.has(toNode)) continue;
    edges.push({ id, from: fromNode, to: toNode, fromSide: side(entry.fromSide), toSide: side(entry.toSide),
      fromArrow: entry.fromEnd === 'arrow', toArrow: entry.toEnd !== 'none', label: string(entry.label, 500), color: color(entry.color) });
    edgeItems.set(id, entry);
  }
  return { nodes, edges, nodeItems, edgeItems, skipped: data.nodes.length - nodes.length + data.edges.length - edges.length };
}

export function boundsFor(rects: readonly Rect[]): Rect | undefined {
  if (!rects.length) return;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { x, y, width, height } of rects) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function fitView(bounds: Rect | undefined, width: number, height: number) {
  if (!bounds || !width || !height) return { x: width / 2, y: height / 2, scale: 1 };
  const scale = Math.min(1, Math.max(1, width - 48) / bounds.width, Math.max(1, height - 48) / bounds.height);
  return { x: width / 2 - (bounds.x + bounds.width / 2) * scale,
    y: height / 2 - (bounds.y + bounds.height / 2) * scale, scale };
}

function facing(from: Rect, to: Rect): Side {
  const dx = to.x + to.width / 2 - from.x - from.width / 2;
  const dy = to.y + to.height / 2 - from.y - from.height / 2;
  return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'top' : 'bottom');
}

function port(rect: Rect, side: Side) {
  const dx = side === 'left' ? -1 : side === 'right' ? 1 : 0;
  const dy = side === 'top' ? -1 : side === 'bottom' ? 1 : 0;
  return { x: rect.x + (1 + dx) * rect.width / 2, y: rect.y + (1 + dy) * rect.height / 2, dx, dy };
}

export function edgeGeometry(edge: SceneEdge, from: Rect, to: Rect) {
  const a = port(from, edge.fromSide ?? facing(from, to));
  const b = port(to, edge.toSide ?? (from === to ? 'top' : facing(to, from)));
  const reach = Math.max(28, Math.min(220, Math.hypot(a.x - b.x, a.y - b.y) / 2));
  const ax = a.x + a.dx * reach, ay = a.y + a.dy * reach;
  const bx = b.x + b.dx * reach, by = b.y + b.dy * reach;
  return { path: `M ${a.x} ${a.y} C ${ax} ${ay} ${bx} ${by} ${b.x} ${b.y}`,
    x: (a.x + b.x + 3 * (ax + bx)) / 8, y: (a.y + b.y + 3 * (ay + by)) / 8 };
}
