import type { Rect, SceneEdge, SceneNode } from './scene';

export type Camera = { x: number; y: number; scale: number };

export function visibleGraphArea(camera: Camera, width: number, height: number): Rect {
  return { x: -camera.x / camera.scale, y: -camera.y / camera.scale, width: width / camera.scale, height: height / camera.scale };
}

export function intersectsGraphArea(node: Rect, visible: Rect) {
  return node.x + node.width >= visible.x && node.x <= visible.x + visible.width &&
    node.y + node.height >= visible.y && node.y <= visible.y + visible.height;
}

export function graphSegments(nodes: readonly SceneNode[], edges: readonly SceneEdge[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return edges.flatMap((edge) => {
    const from = byId.get(edge.from), to = byId.get(edge.to);
    if (!from || !to || from === to) return [];
    const x = from.x + from.width / 2, y = from.y + from.height / 2;
    const dx = to.x + to.width / 2 - x, dy = to.y + to.height / 2 - y;
    if (!dx && !dy) return [];
    const a = 0.5 / Math.max(Math.abs(dx) / from.width, Math.abs(dy) / from.height);
    const b = 1 - 0.5 / Math.max(Math.abs(dx) / to.width, Math.abs(dy) / to.height);
    const x1 = x + dx * a, y1 = y + dy * a, x2 = x + dx * b, y2 = y + dy * b;
    return [{ ...edge, x1, y1, x2, y2, heading: Math.atan2(dy, dx),
      bounds: { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) } }];
  });
}

export function drawGraph(canvas: HTMLCanvasElement, camera: Camera, width: number, height: number,
  segments: ReturnType<typeof graphSegments>, marks: readonly SceneNode[], colors: ReadonlyMap<string, string>, selected?: string) {
  if (!width || !height) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const pixelsWide = Math.ceil(width * ratio), pixelsHigh = Math.ceil(height * ratio);
  if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
  if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.scale, camera.scale);
  const visible = visibleGraphArea(camera, width, height);
  const style = getComputedStyle(canvas);
  const muted = style.getPropertyValue('--muted').trim() || '#888';
  const accent = style.getPropertyValue('--accent').trim() || '#45a0e0';
  const links = new Path2D();
  const highlighted = new Path2D();
  const arrowLength = 6 / camera.scale;
  for (const segment of segments) {
    if (!intersectsGraphArea(segment.bounds, visible)) continue;
    const path = selected === segment.from || selected === segment.to ? highlighted : links;
    const { x1, y1, x2, y2, heading } = segment;
    path.moveTo(x1, y1);
    path.lineTo(x2, y2);
    if (segment.toArrow && camera.scale >= .35) {
      path.moveTo(x2 - arrowLength * Math.cos(heading - .45), y2 - arrowLength * Math.sin(heading - .45));
      path.lineTo(x2, y2);
      path.lineTo(x2 - arrowLength * Math.cos(heading + .45), y2 - arrowLength * Math.sin(heading + .45));
    }
  }
  ctx.lineWidth = 1 / camera.scale;
  ctx.globalAlpha = .45;
  ctx.strokeStyle = muted;
  ctx.stroke(links);
  ctx.lineWidth = 1.8 / camera.scale;
  ctx.globalAlpha = .9;
  ctx.strokeStyle = accent;
  ctx.stroke(highlighted);
  for (const { id, x, y, width, height } of marks) {
    ctx.fillStyle = id === selected ? accent : colors.get(id) ?? muted;
    ctx.fillRect(x, y, Math.max(width, 1 / camera.scale), Math.max(height, 1 / camera.scale));
  }
}
