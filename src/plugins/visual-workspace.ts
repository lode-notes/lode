const key = 'lode.plugin.visual-workspace.v1';
const legacyGraphKey = 'lode.plugin.graph-exploration.v1';

export { isCanvas } from '../lib/paths';
export const loadGraphExplorer = () => import('./visual-workspace/GraphExplorer.svelte');
export const loadPropertyBoard = () => import('./visual-workspace/PropertyBoard.svelte');
export const loadCanvasPreview = () => import('./visual-workspace/CanvasPreview.svelte');
export const loadCanvasEditor = () => import('./visual-workspace/CanvasEditor.svelte');

export function visualWorkspaceInstalled() {
  try {
    if (localStorage.getItem(legacyGraphKey) === 'installed') {
      try { setVisualWorkspaceInstalled(true); } catch { /* Honor the legacy install even if storage is read-only. */ }
      return true;
    }
    return localStorage.getItem(key) === 'installed';
  } catch { return false; }
}

export function setVisualWorkspaceInstalled(installed: boolean) {
  if (installed) localStorage.setItem(key, 'installed');
  localStorage.removeItem(legacyGraphKey);
  if (!installed) localStorage.removeItem(key);
}
