import type { NoteView, PaneSidebars } from './layout';
import type { ResultLocation } from './commands';

export interface NoteTab {
  path: string;
  pinned: boolean;
  pendingLocation?: ResultLocation;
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
  sidebars?: PaneSidebars;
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
  if (!pane.tabs.length) return pane;
  const index = pane.tabs.findIndex(({ path }) => path === pane.active);
  const next = index < 0 ? (direction === 1 ? 0 : pane.tabs.length - 1) : (index + direction + pane.tabs.length) % pane.tabs.length;
  return openTab(pane, pane.tabs[next].path);
}

export function toggleRecentTab(pane: NotePane): NotePane {
  const previous = pane.recent.find((entry) => entry !== pane.active && pane.tabs.some(({ path }) => path === entry));
  return previous ? openTab(pane, previous) : cycleTab(pane, 1);
}

export function replaceActiveTab(pane: NotePane, path: string) {
  if (!pane.active || pane.active === path) return openTab(pane, path);
  if (pane.tabs.some((tab) => tab.path === pane.active && tab.pinned)) return;
  const next = closeTab(openTab(pane, path), pane.active);
  if (pane.tabs.some((tab) => tab.path === path)) return next;
  const tab = next.tabs.find((tab) => tab.path === path);
  if (!tab || tab.pinned) return next;
  const tabs = next.tabs.filter((tab) => tab.path !== path);
  tabs.splice(pane.tabs.findIndex((tab) => tab.path === pane.active), 0, tab);
  return { ...next, tabs };
}

export function openTabInPanes(panes: NotePane[], index: number, path: string, background = false,
  replacementScope: 'workspace' | 'pane' = 'workspace'): NotePane[] | undefined {
  function open(pane: NotePane) {
    if (background && pane.tabs.some((tab) => tab.path === path)) return pane;
    const next = openTab(pane, path);
    return background ? { ...pane, tabs: next.tabs, closed: next.closed } : next;
  }
  const pane = panes[index];
  const existing = pane.tabs.some((tab) => tab.path === path);
  const count = panes.reduce((total, current) => total + current.tabs.length, 0);
  if (existing || count < openTabLimit) {
    return panes.map((current, position) => position === index ? open(current) : current);
  }

  let replacement: { index: number; path: string } | undefined;
  const paneOrder = replacementScope === 'pane' ? [index] : [index, ...[...panes.keys()].filter((position) => position !== index)];
  for (const position of paneOrder) {
    const current = panes[position];
    const candidates = current.tabs.filter((tab) => !tab.pinned && tab.path !== current.active);
    if (!candidates.length) continue;
    const recency = new Map(current.recent.map((path, index) => [path, current.recent.length - index]));
    candidates.sort((a, b) => (recency.get(a.path) ?? 0) - (recency.get(b.path) ?? 0));
    replacement = { index: position, path: candidates[0].path };
    break;
  }
  if (!background && !replacement && pane.tabs.some((tab) => !tab.pinned && tab.path === pane.active)) {
    replacement = { index, path: pane.active };
  }
  if (!replacement) return;

  const { index: replacedPane, path: replacedPath } = replacement;
  return panes.map((current, position) => {
    if (position === index && position === replacedPane && current.active === replacedPath) {
      return closeTab(open(current), replacedPath);
    }
    if (position === replacedPane) current = closeTab(current, replacedPath);
    return position === index ? open(current) : current;
  });
}

export function limitRestoredTabs(panes: NotePane[], focused: number): NotePane[] {
  const ordered = panes.flatMap(({ tabs, active }, index) => tabs.map(({ path, pinned }) => ({
    index, path, priority: path === active ? (index === focused ? 4 : 3) : pinned ? 2 : index === focused ? 1 : 0,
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

export function reorderTab(pane: NotePane, direction: -1 | 1): NotePane {
  const index = pane.tabs.findIndex(({ path }) => path === pane.active);
  if (index < 0) return pane;
  const next = index + direction;
  if (pane.tabs[next]?.pinned !== pane.tabs[index].pinned) return pane;
  const tabs = [...pane.tabs];
  [tabs[index], tabs[next]] = [tabs[next], tabs[index]];
  return { ...pane, tabs };
}

export function closeTabs(pane: NotePane, mode: 'other' | 'right' | 'unpinned'): NotePane {
  const active = pane.tabs.findIndex(({ path }) => path === pane.active);
  const tabs = mode === 'right' ? (active < 0 ? [] : pane.tabs.slice(active + 1)) : pane.tabs;
  return tabs.reduce((next, { path, pinned }) => pinned || (mode === 'other' && path === pane.active) ? next : closeTab(next, path), pane);
}

export function transferTab(source: NotePane, target: NotePane, path: string): [NotePane, NotePane] | undefined {
  const tab = source.tabs.find((tab) => tab.path === path);
  if (!tab) return;
  const opened = openTab(target, path);
  const destination = target.tabs.find((current) => current.path === path);
  const tabs = opened.tabs.map((current) => current.path === path ? {
    ...current, pinned: tab.pinned || destination?.pinned === true,
    pendingLocation: destination?.pendingLocation ?? tab.pendingLocation,
  } : current);
  const remaining = closeTab(source, path);
  return [{ ...remaining, closed: remaining.closed.filter((tab) => tab.path !== path) }, { ...opened, tabs: pinnedFirst(tabs) }];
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
    const past = pane.active ? uniqueNeighbors([...before, pane.active]) : before;
    return { ...pane, tabs, closed, recent, history: uniqueNeighbors([...past, ...after]), position: past.length - 1 };
  }
  const previous = uniqueNeighbors(before);
  const history = uniqueNeighbors([...before, ...after]);
  const position = Math.max(0, previous.length - 1);
  if (history.length) return { ...pane, tabs, active: history[position], recent: visit(recent, history[position]), closed, history, position };
  return { ...notePane(tabs, tabs[index]?.path ?? tabs[index - 1]?.path, pane.view, pane.stacked), closed, sidebars: pane.sidebars };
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
