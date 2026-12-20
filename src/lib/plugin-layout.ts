import type { PluginWorkspaceTree } from '@lode/plugin-sdk';

export const pluginPaneLimit = 8;
export type PaneDirection = 'left' | 'right' | 'up' | 'down';
type PaneBounds = [left: number, top: number, right: number, bottom: number];

export function adjacentPane(bounds: PaneBounds[], index: number, direction: PaneDirection) {
  const origin = bounds[index];
  if (!origin) return;
  const horizontal = direction === 'left' || direction === 'right';
  const forward = direction === 'right' || direction === 'down';
  const start = horizontal ? 0 : 1;
  const end = horizontal ? 2 : 3;
  const crossStart = horizontal ? 1 : 0;
  const crossEnd = horizontal ? 3 : 2;
  const center = (origin[crossStart] + origin[crossEnd]) / 2;
  const edge = origin[forward ? end : start];
  let nearest: number | undefined;
  let nearestDistance = Infinity;
  for (const [candidate, box] of bounds.entries()) {
    if (box[forward ? start : end] !== edge || box[crossStart] >= origin[crossEnd] || box[crossEnd] <= origin[crossStart]) continue;
    const distance = Math.max(box[crossStart] - center, center - box[crossEnd], 0);
    if (distance < nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
    }
  }
  return nearest;
}

export function splitPluginPane(tree: PluginWorkspaceTree, pane: number, newPane: number,
  direction: 'horizontal' | 'vertical', ratio?: number): PluginWorkspaceTree {
  if ('pane' in tree) {
    return tree.pane === pane ? { direction, ratio, first: tree, second: { pane: newPane } } : tree;
  }
  return { ...tree, first: splitPluginPane(tree.first, pane, newPane, direction, ratio),
    second: splitPluginPane(tree.second, pane, newPane, direction, ratio) };
}

export function removePluginPane(tree: PluginWorkspaceTree, pane: number): PluginWorkspaceTree | undefined {
  if ('pane' in tree) {
    if (tree.pane === pane) return;
    return { pane: tree.pane > pane ? tree.pane - 1 : tree.pane };
  }
  const first = removePluginPane(tree.first, pane);
  const second = removePluginPane(tree.second, pane);
  return first && second ? { ...tree, first, second } : first ?? second;
}

export function pluginLayoutGrid(tree: PluginWorkspaceTree) {
  const panes = new Map<number, PaneBounds>();
  function visit(node: PluginWorkspaceTree, depth: number, left: number, top: number, right: number, bottom: number) {
    if (!node || depth >= pluginPaneLimit) throw new Error('Use a workspace tree of at most eight panes.');
    if ('pane' in node) {
      if (!Number.isInteger(node.pane) || node.pane < 0 || node.pane >= pluginPaneLimit || panes.has(node.pane)) {
        throw new Error('Each workspace pane must have a unique index from zero to seven.');
      }
      panes.set(node.pane, [left, top, right, bottom]);
      return;
    }
    const ratio = node.ratio ?? 0.5;
    if (!Number.isFinite(ratio) || ratio < 0.1 || ratio > 0.9) throw new Error('Use a split ratio from 0.1 to 0.9.');
    if (node.direction === 'horizontal') {
      const middle = left + (right - left) * ratio;
      visit(node.first, depth + 1, left, top, middle, bottom);
      visit(node.second, depth + 1, middle, top, right, bottom);
    } else if (node.direction === 'vertical') {
      const middle = top + (bottom - top) * ratio;
      visit(node.first, depth + 1, left, top, right, middle);
      visit(node.second, depth + 1, left, middle, right, bottom);
    } else throw new Error('Choose a horizontal or vertical workspace split.');
  }
  visit(tree, 0, 0, 0, 1, 1);
  if ([...panes.keys()].some((index) => index >= panes.size)) throw new Error('Number workspace panes consecutively starting at zero.');
  const bounds = Array.from({ length: panes.size }, (_, index) => panes.get(index)!);
  const axis = (start: 0 | 1, end: 2 | 3) => [...new Set(bounds.flatMap((box) => [box[start], box[end]]))].sort((a, b) => a - b);
  const x = axis(0, 2);
  const y = axis(1, 3);
  const tracks = (lines: number[]) => lines.slice(1).map((end, index) => `minmax(0, ${end - lines[index]}fr)`).join(' ');
  return {
    columns: tracks(x), rows: tracks(y), bounds,
    areas: bounds.map(([left, top, right, bottom]) => {
      return `${y.indexOf(top) + 1} / ${x.indexOf(left) + 1} / ${y.indexOf(bottom) + 1} / ${x.indexOf(right) + 1}`;
    }),
  };
}
