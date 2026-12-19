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
const canvasSides: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const side = (value: unknown) => typeof value === 'string' && canvasSides.includes(value as Side) ? value as Side : undefined;
const string = (value: unknown, limit: number) => typeof value === 'string' ? value.slice(0, limit) : '';
const canvasCoordinateLimit = 10_000_000;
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
const canvasNodeLimit = 2_000;
const canvasEdgeLimit = 5_000;
type CanvasItem = Record<string, unknown>;

function canvasItem(value: unknown): value is CanvasItem {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function parseCanvas(source: string) {
  let data: unknown;
  try { data = JSON.parse(source.replace(/^\uFEFF/, '')); }
  catch { throw new Error('This .canvas file does not contain valid JSON.'); }
  if (!canvasItem(data) || ('nodes' in data && !Array.isArray(data.nodes)) || ('edges' in data && !Array.isArray(data.edges))) {
    throw new Error('The JSON Canvas nodes or edges field must be an array.');
  }
  const rawNodes = Array.isArray(data.nodes) ? data.nodes : [];
  const rawEdges = Array.isArray(data.edges) ? data.edges : [];
  if (rawNodes.length > canvasNodeLimit || rawEdges.length > canvasEdgeLimit) {
    throw new Error('Lode supports up to 2,000 cards and 5,000 connections per canvas.');
  }
  const nodes: CanvasNode[] = [];
  const edges: SceneEdge[] = [];
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  for (const entry of rawNodes) {
    if (!canvasItem(entry)) continue;
    const { id, type, x, y, width, height } = entry;
    if (typeof id !== 'string' || !id || nodeIds.has(id) ||
        !coordinate(x) || !coordinate(y) || !coordinate(width) || width <= 0 || !coordinate(height) || height <= 0) continue;
    if (type !== 'text' && type !== 'file' && type !== 'link' && type !== 'group') continue;
    const text = type === 'text' ? string(entry.text, 8_000) : type === 'group' ? string(entry.label, 500)
      : type === 'file' ? string(entry.file, 4_096) : string(entry.url, 8_000);
    const subpath = string(entry.subpath, 4_096);
    nodes.push({ id, type, x, y, width, height, text, color: color(entry.color), subpath: subpath.startsWith('#') ? subpath : undefined });
    nodeIds.add(id);
  }
  for (const entry of rawEdges) {
    if (!canvasItem(entry)) continue;
    const { id, fromNode, toNode } = entry;
    if (typeof id !== 'string' || !id || edgeIds.has(id) || typeof fromNode !== 'string' ||
        typeof toNode !== 'string' || !nodeIds.has(fromNode) || !nodeIds.has(toNode)) continue;
    edges.push({ id, from: fromNode, to: toNode, fromSide: side(entry.fromSide), toSide: side(entry.toSide),
      fromArrow: entry.fromEnd === 'arrow', toArrow: entry.toEnd !== 'none', label: string(entry.label, 500), color: color(entry.color) });
    edgeIds.add(id);
  }
  return { nodes, edges, skipped: rawNodes.length - nodes.length + rawEdges.length - edges.length };
}
