import { normalizeLayout, normalizePaneSidebars, noteViews } from './layout';
import type { Layout } from './layout';
import { limitRestoredTabs, notePane } from './note-tabs';
import type { NotePane, NoteTab } from './note-tabs';
import type { PluginWorkspaceTree } from '@lode/plugin-sdk';
import { pluginLayoutGrid, pluginPaneLimit } from './plugin-layout';

type SavedPane = Pick<NotePane, 'tabs' | 'active' | 'view' | 'sidebars'>;

export interface SavedWorkspace {
  name: string;
  vault: string | null;
  panes: SavedPane[];
  focused: number;
  layout?: Layout;
  paneTree?: PluginWorkspaceTree;
}

export const workspacesStorageKey = 'lode.workspaces.v1';
const sessionPrefix = 'lode.project-tabs.v1:';

export function readProjectTabs(root: string) {
  try {
    const session = workspaceFromStorage(JSON.parse(localStorage.getItem(sessionPrefix + root) ?? 'null'));
    return session?.vault === root ? session : undefined;
  } catch { return undefined; }
}

export function rememberProjectTabs(root: string, panes: NotePane[], focused: number, paneTree?: PluginWorkspaceTree) {
  try {
    localStorage.setItem(sessionPrefix + root, JSON.stringify({
      name: 'session', vault: root, focused, paneTree,
      panes: panes.map(({ tabs, active, view, sidebars }) => ({
        tabs: tabs.map(({ path, pinned }) => ({ path, pinned })), active, view, sidebars,
      })),
    }));
  } catch { /* Storage may be unavailable or full. */ }
}

function workspaceFromStorage(value: unknown): SavedWorkspace | undefined {
  if (!value || typeof value !== 'object') return;
  const { name, vault, panes, focused, layout, paneTree } = value as Partial<SavedWorkspace>;
  if (typeof name !== 'string' || !name.trim() || (vault !== null && typeof vault !== 'string') || !Array.isArray(panes) || !panes.length) return;
  let tree: PluginWorkspaceTree | undefined;
  try { if (paneTree && pluginLayoutGrid(paneTree).areas.length === panes.length) tree = paneTree; }
  catch { /* Restore the ordinary panes if the stored tree is invalid. */ }
  const validPanes = panes.slice(0, tree ? pluginPaneLimit : 2).map((pane) => {
    const tabs = new Map<string, NoteTab>();
    if (Array.isArray(pane?.tabs)) {
      for (const tab of pane.tabs) {
        if (typeof tab?.path === 'string' && tab.path) tabs.set(tab.path, { path: tab.path, pinned: tab.pinned === true });
      }
    }
    return {
      tabs: [...tabs.values()],
      active: pane?.active === '' || tabs.has(pane?.active) ? pane.active : tabs.keys().next().value ?? '',
      view: pane?.view && noteViews.includes(pane.view) ? pane.view : undefined,
      sidebars: normalizePaneSidebars(pane?.sidebars),
    };
  });
  return {
    name: name.trim(), vault, panes: validPanes, focused: typeof focused === 'number' && Number.isInteger(focused)
      && focused >= 0 && focused < validPanes.length ? focused : 0,
    layout: layout && typeof layout === 'object' && !Array.isArray(layout) ? normalizeLayout(layout) : undefined,
    paneTree: tree,
  };
}

export function normalizeSavedWorkspaces(values: unknown): SavedWorkspace[] {
  return Array.isArray(values) ? values.map(workspaceFromStorage).filter((workspace) => workspace !== undefined) : [];
}

export function loadSavedWorkspaces(): SavedWorkspace[] {
  try { return normalizeSavedWorkspaces(JSON.parse(localStorage.getItem(workspacesStorageKey) ?? '[]')); }
  catch { return []; }
}

export function writeSavedWorkspaces(workspaces: SavedWorkspace[]) {
  localStorage.setItem(workspacesStorageKey, JSON.stringify(workspaces));
}

export function restoreWorkspace(workspace: SavedWorkspace, available: ReadonlySet<string>) {
  let missing = 0;
  const panes = workspace.panes.map(({ tabs, active, view, sidebars }) => {
    const present = tabs.filter((tab) => available.has(tab.path));
    missing += tabs.length - present.length;
    return { ...notePane(present, active === '' || available.has(active) ? active : undefined, view), sidebars };
  });
  return { panes: limitRestoredTabs(panes, workspace.focused), missing };
}
