import type { NoteView } from './layout';

export interface NoteTab {
  path: string;
  pinned: boolean;
}

export interface NotePane {
  tabs: NoteTab[];
  active: string;
  recent: string[];
  history: string[];
  position: number;
  closed: NoteTab[];
  view?: NoteView;
  stacked?: boolean;
}

const historyLimit = 50;
export const openTabLimit = 6;

export function notePane(tabs: NoteTab[] = [], active = tabs[0]?.path ?? '', view?: NoteView, stacked?: boolean): NotePane {
  return { tabs, active, recent: active ? [active] : [], history: active ? [active] : [], position: active ? 0 : -1, closed: [], view, stacked };
}

function visit(recent: string[], path: string) {
  return [path, ...recent.filter((entry) => entry !== path)];
}

export function openTab(pane: NotePane, path: string): NotePane {
  if (pane.active === path) return pane;
  const tab = pane.closed.find((tab) => tab.path === path) ?? { path, pinned: false };
  const tabs = pane.tabs.some((tab) => tab.path === path) ? pane.tabs : pinnedFirst([...pane.tabs, tab]);
  const history = [...pane.history.slice(0, pane.position + 1), path].slice(-historyLimit);
  return { ...pane, tabs, active: path, recent: visit(pane.recent, path), history, position: history.length - 1, closed: pane.closed.filter((tab) => tab.path !== path) };
}

export function cycleTab(pane: NotePane, direction: -1 | 1): NotePane {
  if (pane.tabs.length < 2) return pane;
  const index = pane.tabs.findIndex(({ path }) => path === pane.active);
  const next = index < 0 ? (direction === 1 ? 0 : pane.tabs.length - 1) : (index + direction + pane.tabs.length) % pane.tabs.length;
  return openTab(pane, pane.tabs[next].path);
}

export function toggleRecentTab(pane: NotePane): NotePane {
  const previous = pane.recent.find((entry) => entry !== pane.active && pane.tabs.some(({ path }) => path === entry));
  return previous ? openTab(pane, previous) : cycleTab(pane, 1);
}

export function openTabInPanes(panes: NotePane[], index: number, path: string): NotePane[] | undefined {
  const pane = panes[index];
  const existing = pane.tabs.some((tab) => tab.path === path);
  const count = panes.reduce((total, current) => total + current.tabs.length, 0);
  if (existing || count < openTabLimit) {
    return panes.map((current, position) => position === index ? openTab(current, path) : current);
  }

  let replacement: { index: number; path: string } | undefined;
  const paneOrder = [...panes.keys()].filter((position) => position !== index);
  paneOrder.unshift(index);
  for (const position of paneOrder) {
    const current = panes[position];
    const candidates = current.tabs.filter((tab) => !tab.pinned && tab.path !== current.active);
    candidates.sort((a, b) => current.history.lastIndexOf(a.path) - current.history.lastIndexOf(b.path));
    if (!candidates.length) continue;
    replacement = { index: position, path: candidates[0].path };
    break;
  }
  if (!replacement && pane.tabs.some((tab) => !tab.pinned && tab.path === pane.active)) {
    replacement = { index, path: pane.active };
  }
  if (!replacement) return;

  const { index: replacedPane, path: replacedPath } = replacement;
  return panes.map((current, position) => {
    if (position === replacedPane) current = closeTab(current, replacedPath);
    return position === index ? openTab(current, path) : current;
  });
}

export function limitRestoredTabs(panes: NotePane[], focused: number): NotePane[] {
  const ordered = panes.flatMap(({ tabs, active }, index) => tabs.map(({ path, pinned }) => ({
    index, path, priority: path === active ? 3 : pinned ? 2 : index === focused ? 1 : 0,
  })));
  if (ordered.length <= openTabLimit) return panes;
  ordered.sort((a, b) => b.priority - a.priority);
  const next = [...panes];
  for (const { index, path } of ordered.slice(openTabLimit)) next[index] = closeTab(next[index], path);
  return next;
}

export function stepTab(pane: NotePane, direction: -1 | 1): NotePane {
  const position = pane.position + direction;
  const active = pane.history[position];
  return active ? { ...pane, position, active, recent: visit(pane.recent, active) } : pane;
}

export function pinTab(pane: NotePane, path: string): NotePane {
  return { ...pane, tabs: pinnedFirst(pane.tabs.map((tab) => tab.path === path ? { ...tab, pinned: !tab.pinned } : tab)) };
}

function pinnedFirst(tabs: NoteTab[]) {
  return [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)];
}

function uniqueNeighbors(paths: string[]) {
  return paths.filter((path, index) => path !== paths[index - 1]);
}

export function closeTab(pane: NotePane, path: string): NotePane {
  const index = pane.tabs.findIndex((tab) => tab.path === path);
  if (index < 0) return pane;
  const tabs = pane.tabs.filter((tab) => tab.path !== path);
  const recent = pane.recent.filter((entry) => entry !== path);
  const closed = [pane.tabs[index], ...pane.closed].slice(0, historyLimit);
  const before = pane.history.slice(0, pane.position).filter((entry) => entry !== path);
  const after = pane.history.slice(pane.position + 1).filter((entry) => entry !== path);
  if (pane.active !== path) {
    const past = uniqueNeighbors([...before, pane.active]);
    return { ...pane, tabs, closed, recent, history: uniqueNeighbors([...past, ...after]), position: past.length - 1 };
  }
  const previous = uniqueNeighbors(before);
  const history = uniqueNeighbors([...before, ...after]);
  const position = Math.max(0, previous.length - 1);
  if (history.length) return { ...pane, tabs, active: history[position], recent: visit(recent, history[position]), closed, history, position };
  return { ...notePane(tabs, tabs[index]?.path ?? tabs[index - 1]?.path, pane.view, pane.stacked), closed };
}

export function pruneTabs(pane: NotePane, available: ReadonlySet<string>): NotePane {
  for (const tab of pane.tabs) if (!available.has(tab.path)) pane = closeTab(pane, tab.path);
  const closed = pane.closed.filter((tab) => available.has(tab.path));
  return closed.length === pane.closed.length ? pane : { ...pane, closed };
}

export function retargetTabList(tabs: NoteTab[], paths: ReadonlyMap<string, string>) {
  const updated = new Map<string, NoteTab>();
  for (const tab of tabs) {
    const path = paths.get(tab.path) ?? tab.path;
    if (!updated.has(path) || tab.pinned) updated.set(path, path === tab.path ? tab : { ...tab, path });
  }
  return pinnedFirst([...updated.values()]);
}

export function retargetTabs(pane: NotePane, paths: ReadonlyMap<string, string>): NotePane {
  const rename = (entry: string) => paths.get(entry) ?? entry;
  const history = pane.history.map(rename);
  const tabs = retargetTabList(pane.tabs, paths);
  const activePaths = new Set(tabs.map(({ path }) => path));
  const closed = new Map<string, NoteTab>();
  for (const tab of pane.closed) {
    const path = rename(tab.path);
    if (!activePaths.has(path) && !closed.has(path)) closed.set(path, path === tab.path ? tab : { ...tab, path });
  }
  return {
    ...pane, active: rename(pane.active), recent: [...new Set(pane.recent.map(rename))], history: uniqueNeighbors(history),
    position: uniqueNeighbors(history.slice(0, pane.position + 1)).length - 1, tabs, closed: [...closed.values()],
  };
}
