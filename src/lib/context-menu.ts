import type { VaultLink } from './paths';

export type ContextMenuMode = 'simple' | 'advanced';

export interface ContextAction {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  run: () => void | boolean | Promise<void | boolean>;
}

export interface ContextMenuRequest {
  x: number;
  y: number;
  groups: ContextAction[][];
  restoreFocus: () => void;
}

export function pointerContext(event: MouseEvent) {
  return event.button === 2 || ('pointerType' in event && Boolean(event.pointerType));
}

export function contextLink(target: EventTarget | null): VaultLink | undefined {
  const element = target instanceof Element ? target.closest<HTMLElement>('[data-target][data-kind]') : null;
  const kind = element?.dataset.kind;
  const path = element?.dataset.target;
  if (path && kind === 'tag') return { target: path, wiki: false, tag: true };
  if (path && (kind === 'link' || kind === 'wiki')) {
    return { target: path, wiki: kind === 'wiki', from: element?.closest<HTMLElement>('[data-embed-path]')?.dataset.embedPath };
  }
}

export const contextMenuStorageKey = 'lode.context-menu.v1';

export function loadContextMenuMode(): ContextMenuMode {
  try { return localStorage.getItem(contextMenuStorageKey) === 'advanced' ? 'advanced' : 'simple'; }
  catch { return 'simple'; }
}

export function saveContextMenuMode(mode: ContextMenuMode) {
  try { localStorage.setItem(contextMenuStorageKey, mode); }
  catch { /* The menu mode still applies for this session. */ }
}
