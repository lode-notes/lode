import { canvasByteLimit, canvasCoordinateLimit, canvasEdgeLimit, canvasItem, canvasNodeLimit } from './scene';
import type { CanvasDocument, CanvasItem, CanvasNode, Rect } from './scene';

export const emptyCanvas = '{\n  "nodes": [],\n  "edges": []\n}\n';

export function serializeCanvas(data: CanvasDocument, previous: string) {
  const newline = previous.includes('\r\n') ? '\r\n' : '\n';
  const text = JSON.stringify(data, null, 2).replaceAll('\n', newline) + newline;
  const source = previous.startsWith('\uFEFF') ? '\uFEFF' + text : text;
  if (new TextEncoder().encode(source).byteLength > canvasByteLimit) throw new Error('Canvases can be up to 8 MiB.');
  return source;
}

export function canvasEmbedLink(path: string) {
  if (!/[\[\]#|\r\n]/u.test(path)) return `![[/${path}]]`;
  return `![Canvas](</${path.split('/').map(encodeURIComponent).join('/')}>)`;
}

export function canvasPosition(value: number) {
  return Math.min(canvasCoordinateLimit, Math.max(-canvasCoordinateLimit, Math.round(value)));
}

export function canvasSize(value: number) {
  return Math.max(1, canvasPosition(value));
}

function itemId(items: readonly unknown[]) {
  const ids = new Set(items.flatMap((item) => canvasItem(item) ? [item.id] : []));
  let id: string;
  do { id = crypto.randomUUID().replaceAll('-', ''); } while (ids.has(id));
  return id;
}

export function addCanvasNode(data: CanvasDocument, type: CanvasNode['type'], x: number, y: number, file = '') {
  if (data.nodes.length >= canvasNodeLimit) throw new Error('This canvas has reached its card limit.');
  const id = itemId(data.nodes);
  const group = type === 'group';
  const rect = { x: canvasPosition(x), y: canvasPosition(y), width: group ? 520 : 250, height: group ? 320 : 150 };
  const content = type === 'text' ? { text: '' } : type === 'file' ? { file } : type === 'link' ? { url: '' } : { label: 'Group' };
  const node = { id, type, ...rect, ...content };
  return { id, data: { ...data, nodes: group ? [node, ...data.nodes] : [...data.nodes, node] } };
}

export function addCanvasEdge(data: CanvasDocument, fromNode: string, toNode: string) {
  if (data.edges.length >= canvasEdgeLimit) throw new Error('This canvas has reached its connector limit.');
  const id = itemId(data.edges);
  return { id, data: { ...data, edges: [...data.edges, { id, fromNode, toNode }] } };
}

export function updateCanvasItem(data: CanvasDocument, key: 'nodes' | 'edges', item: CanvasItem, patch: CanvasItem) {
  if (Object.entries(patch).every(([field, value]) => item[field] === value)) return data;
  return { ...data, [key]: data[key].map((entry) => entry === item ? { ...item, ...patch } : entry) };
}

export function removeCanvasItem(data: CanvasDocument, key: 'nodes' | 'edges', id: string): CanvasDocument {
  const nodes = key === 'nodes' ? data.nodes.filter((entry) => !canvasItem(entry) || entry.id !== id) : data.nodes;
  const edges = data.edges.filter((entry) => !canvasItem(entry) ||
    (key === 'nodes' ? entry.fromNode !== id && entry.toNode !== id : entry.id !== id));
  return { ...data, nodes, edges };
}

function encloses(group: Rect, node: Rect) {
  return node.x >= group.x && node.y >= group.y &&
    node.x + node.width <= group.x + group.width && node.y + node.height <= group.y + group.height;
}

export function moveCanvasNodes(data: CanvasDocument, node: CanvasNode, scene: ReturnType<typeof import('./scene').canvasScene>, x: number, y: number) {
  const moving = scene.nodes.filter((entry) => entry === node || (node.type === 'group' && encloses(node, entry)));
  const dx = canvasPosition(x) - node.x;
  const dy = canvasPosition(y) - node.y;
  if (!dx && !dy) return data;
  const positions = new Map(moving.map((entry) => [scene.nodeItems.get(entry.id), {
    x: canvasPosition(entry.x + dx), y: canvasPosition(entry.y + dy),
  }]));
  return { ...data, nodes: data.nodes.map((entry) => {
    const position = canvasItem(entry) ? positions.get(entry) : undefined;
    return position && canvasItem(entry) ? { ...entry, ...position } : entry;
  }) };
}
