import { t } from './i18n.svelte';
import type { VaultLink } from './paths';
import type Square from '@lucide/svelte/icons/square';

export type ContextMenuMode = 'simple' | 'advanced';

export interface ContextAction {
  label: string;
  shortcut?: string;
  key?: string;
  icon?: typeof Square;
  disabled?: boolean;
  checked?: boolean;
  checkbox?: boolean;
  swatch?: string;
  run: () => void | boolean | Promise<void | boolean>;
}

export interface ContextSubmenu {
  label: string;
  disabled?: boolean;
  actions: ContextAction[];
}

export type ContextMenuItem = ContextAction | ContextSubmenu;

export interface ContextMenuRequest {
  x: number;
  y: number;
  label?: string;
  trigger?: HTMLElement;
  groups: ContextMenuItem[][];
  restoreFocus: () => void;
}

export function pointerContext(event: MouseEvent) {
  return event.button === 2 || ('pointerType' in event && Boolean(event.pointerType));
}

export function textFieldContextActions(field: HTMLInputElement | HTMLTextAreaElement, modKey: string): ContextAction[] {
  const editable = !field.readOnly;
  const selection = field instanceof HTMLInputElement && field.type === 'password'
    ? '' : field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0);
  return [
    { label: t('Cut'), shortcut: `${modKey}X`, disabled: !editable || !selection, run: () => document.execCommand('cut') },
    { label: t('Copy'), shortcut: `${modKey}C`, disabled: !selection, run: () => navigator.clipboard.writeText(selection) },
    { label: t('Paste'), shortcut: `${modKey}V`, disabled: !editable, run: async () => {
      const text = await navigator.clipboard.readText();
      if (text && document.activeElement === field && !field.disabled && !field.readOnly) {
        // Use the browser's edit history and notify the field's normal input handlers.
        document.execCommand('insertText', false, text);
      }
    } },
    { label: t('Select all'), shortcut: `${modKey}A`, disabled: !field.value, run: () => field.select() },
  ];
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

export function tagPageGesture(event: MouseEvent): VaultLink['tagPage'] {
  if (event.altKey) return event.ctrlKey || event.metaKey || event.button === 1 ? 'other' : 'current';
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
