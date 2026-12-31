import { pluginPaneLimit } from './plugin-layout';
import { parseVimMappings } from './vim-mappings';

type Platform = 'mac' | 'linux' | 'windows';
const platformName = typeof navigator === 'undefined' ? '' : navigator.platform;
export const keyboardPlatform: Platform = /Mac|iPhone|iPad/.test(platformName) ? 'mac' : /Linux/.test(platformName) ? 'linux' : 'windows';

export const pasteShortcuts = [
  { id: 'paste-normal', title: 'Normal paste', group: 'Editor', mode: 'smart', keys: ['Mod+v'], keywords: 'standard smart clipboard paste' },
  { id: 'paste-plain', title: 'Paste as plain text', group: 'Editor', mode: 'plain', keys: ['Mod+Shift+v'], keywords: 'unformatted literal raw text' },
  { id: 'paste-html', title: 'Paste as HTML', group: 'Editor', mode: 'html', keywords: 'keep clipboard markup format rich text' },
  { id: 'paste-table', title: 'Paste as table', group: 'Editor', mode: 'table', keywords: 'spreadsheet excel sheets grid tsv csv' },
  { id: 'paste-code-block', title: 'Paste as code block', group: 'Editor', mode: 'code-block', keywords: 'fenced snippet preserve indentation tabs spaces' },
  { id: 'paste-attachment', title: 'Paste as attachment', group: 'Editor', mode: 'attachment', keywords: 'save local file image screenshot pdf' },
  { id: 'paste-quote', title: 'Paste as quote', group: 'Editor', mode: 'quote', keywords: 'blockquote quotation' },
] as const;

export const headingShortcuts = ([1, 2, 3, 4, 5, 6] as const).map((level) => ({
  id: `set-heading-${level}`, title: `Set heading level ${level}`, group: 'Editor', level, keys: [`Mod+${level}`],
} as const));

const footnoteShortcut = { id: 'insert-inline-footnote', title: 'Inline footnote', group: 'Editor', keys: ['Mod+Alt+Shift+f'] } as const;

const formattingShortcuts = [
  { id: 'insert-bold', title: 'Bold', group: 'Editor', keys: ['Mod+b'] },
  { id: 'insert-italic', title: 'Italic', group: 'Editor', keys: ['Mod+i'] },
  { id: 'insert-strikethrough', title: 'Strikethrough', group: 'Editor', keys: ['Mod+Shift+x'] },
  { id: 'insert-highlight', title: 'Highlight', group: 'Editor', keys: ['Mod+Shift+h'] },
  { id: 'insert-inline-code', title: 'Inline code', group: 'Editor', keys: ['Mod+Shift+`'] },
  { id: 'insert-markdown-comment', title: 'Markdown comment', group: 'Editor', keys: ['Mod+/'] },
  { id: 'insert-link', title: 'Markdown link', group: 'Editor', keys: ['Mod+Alt+k'] },
  { id: 'insert-wiki-link', title: 'Wiki link', group: 'Editor', keys: ['Mod+Alt+l'] },
] as const;

export const paneArrowShortcuts = ([['left', 'Left'], ['right', 'Right'], ['up', 'Up'], ['down', 'Down']] as const)
  .map(([direction, arrow]) => ({
    id: `focus-pane-${direction}`, title: `Focus note pane ${direction}`, group: 'App', direction, keys: [`Alt+Arrow${arrow}`],
  } as const));

export const paneNumberShortcuts = Array.from({ length: pluginPaneLimit }, (_, paneIndex) => ({
  id: `focus-pane-${paneIndex + 1}`, title: `Focus note pane ${paneIndex + 1}`, group: 'App', paneIndex, keys: [`Alt+${paneIndex + 1}`],
} as const));

const paneLayoutShortcut = { id: 'choose-pane-layout', title: 'Choose pane layout', group: 'App', keys: ['Alt+Shift+q'] } as const;
const newTabShortcut = { id: 'new-tab', title: 'New tab', group: 'App', keys: ['Mod+o'] } as const;

export const shortcutCatalog = [
  { id: 'palette', title: 'Open command palette', group: 'App', keys: ['Mod+k'] },
  { id: 'commands', title: 'Search commands', group: 'App', keys: ['Mod+p', 'Mod+Shift+p'] },
  { id: 'search-notes', title: 'Search notes', group: 'App' },
  { id: 'vault-search', title: 'Search project', group: 'App', keys: ['Mod+Shift+f'] },
  { id: 'project-replace', title: 'Find and Replace', group: 'App', keys: ['Mod+h'], mac: ['Mod+Alt+f'] },
  { id: 'keyboard', title: 'Open keyboard shortcuts', group: 'App' },
  { id: 'settings', title: 'Open settings', group: 'App' },
  { id: 'layout', title: 'Customize layout', group: 'App' },
  { id: 'fullscreen', title: 'Toggle fullscreen', group: 'App', keys: ['F11'] },
  { id: 'toggle-distraction-free', title: 'Toggle distraction-free mode', group: 'App', keys: ['Mod+Shift+d'] },
  { id: 'open-folder', title: 'Open project', group: 'App' },
  newTabShortcut,
  { id: 'new', title: 'New note', group: 'App' },
  { id: 'quick-capture', title: 'Quick capture', group: 'App', keys: ['Mod+Shift+Enter'] },
  { id: 'timestamped-note', title: 'New timestamped note', group: 'App' },
  { id: 'save', title: 'Save note', group: 'App', keys: ['Mod+s'] },
  { id: 'reopen-tab', title: 'Reopen closed tab', group: 'App', keys: ['Mod+Shift+t'] },
  { id: 'close-tab', title: 'Close current tab', group: 'App' },
  { id: 'switch-tab', title: 'Switch note tab', group: 'App', keys: ['Mod+Tab'], mac: ['Ctrl+Tab'] },
  { id: 'next-tab', title: 'Next note tab', group: 'App', keys: ['Mod+PageDown'] },
  { id: 'previous-tab', title: 'Previous note tab', group: 'App', keys: ['Mod+Shift+Tab', 'Mod+PageUp'], mac: ['Ctrl+Shift+Tab', 'Mod+PageUp'] },
  { id: 'focus-other-pane', title: 'Focus other note pane', group: 'App', keys: ['Alt+q'] },
  ...paneArrowShortcuts,
  ...paneNumberShortcuts,
  paneLayoutShortcut,
  { id: 'split-notes', title: 'Split or join note panes', group: 'App' },
  { id: 'note-page-down', title: 'Scroll note down a page', group: 'App', keys: ['Alt+PageDown'] },
  { id: 'note-page-up', title: 'Scroll note up a page', group: 'App', keys: ['Alt+PageUp'] },
  { id: 'note-top', title: 'Scroll to top of note', group: 'App', keys: ['Alt+Home'] },
  { id: 'note-bottom', title: 'Scroll to bottom of note', group: 'App', keys: ['Alt+End'] },
  { id: 'outline', title: 'Show outline', group: 'App' },
  { id: 'explorer', title: 'Toggle project sidebar', group: 'App' },
  { id: 'sidebar', title: 'Toggle note sidebar', group: 'App' },
  { id: 'present-slides', title: 'Present slides', group: 'App' },
  { id: 'find', title: 'Find in note', group: 'Editor', keys: ['Mod+f'] },
  { id: 'undo', title: 'Undo', group: 'Editor', keys: ['Mod+z'] },
  { id: 'redo', title: 'Redo', group: 'Editor', keys: ['Mod+y', 'Mod+Shift+z'], mac: ['Mod+Shift+z', 'Mod+y'] },
  { id: 'fold', title: 'Fold section', group: 'Editor', keys: ['Mod+Shift+['], mac: ['Mod+Alt+['] },
  { id: 'unfold', title: 'Unfold section', group: 'Editor', keys: ['Mod+Shift+]'], mac: ['Mod+Alt+]'] },
  { id: 'fold-all', title: 'Fold all sections', group: 'Editor', keys: ['Mod+Alt+['], mac: ['Ctrl+Alt+['] },
  { id: 'unfold-all', title: 'Unfold all sections', group: 'Editor', keys: ['Mod+Alt+]'], mac: ['Ctrl+Alt+]'] },
  { id: 'delete-line', title: 'Delete line', group: 'Editor', keys: ['Mod+Shift+k'] },
  { id: 'insert-emoji', title: 'Insert emoji', group: 'Editor', keys: ['Mod+Shift+.'] },
  footnoteShortcut,
  { id: 'insert-named-footnote', title: 'Insert named footnote', group: 'Editor' },
  ...pasteShortcuts,
  { id: 'show-paste-options', title: 'Show paste options', group: 'Editor' },
  { id: 'overwrite', title: 'Toggle overwrite', group: 'Editor', keys: ['Insert'] },
  ...formattingShortcuts,
  ...headingShortcuts,
] as const;

type Shortcut = (typeof shortcutCatalog)[number];
export type ShortcutId = Shortcut['id'];
export type EditorShortcutId = Extract<Shortcut, { group: 'Editor' }>['id'];
export interface CommandShortcut {
  id: string;
  title: string;
  group: 'Commands' | 'Editor commands' | 'Official plugins' | 'Community plugins';
  keywords?: string;
}

export interface ContextualShortcut {
  title: string;
  group: string;
  keys: readonly string[];
}

const pauseCssShortcut = { title: 'Pause community themes and CSS snippets', group: 'Appearance', keys: ['Mod+Shift+F12'] };

export const contextualShortcuts: readonly ContextualShortcut[] = [
  pauseCssShortcut,
  { title: 'Select or open a result', group: 'Command palette', keys: ['ArrowUp', 'ArrowDown', 'Enter'] },
  { title: 'Select multiple file results', group: 'Command palette', keys: ['Shift+Enter'] },
  { title: 'Search note symbols', group: 'Command palette', keys: ['Alt+ArrowRight'] },
  { title: 'Return from note symbols', group: 'Command palette', keys: ['Alt+ArrowLeft'] },
  { title: 'Select or insert an emoji', group: 'Emoji picker', keys: ['ArrowUp', 'ArrowDown', 'Enter'] },
  { title: 'Cut, copy, or select all', group: 'Text editing', keys: ['Mod+x', 'Mod+c', 'Mod+a'] },
  { title: 'Indent or outdent a list branch', group: 'Markdown lists', keys: ['Tab', 'Shift+Tab'] },
  { title: 'Continue a list item or its child', group: 'Markdown lists', keys: ['Enter', 'Shift+Enter'] },
  { title: 'Select item text, then the list', group: 'Markdown lists', keys: ['Mod+a'] },
  { title: 'Fold or unfold a list branch', group: 'Markdown lists', keys: ['Mod+ArrowUp', 'Mod+ArrowDown'] },
  { title: 'Move a list branch up or down', group: 'Markdown lists', keys: ['Mod+Shift+ArrowUp', 'Mod+Shift+ArrowDown'] },
  { title: 'Go to the start of list item text', group: 'Markdown lists', keys: ['Home', 'Shift+Home'] },
  { title: 'Navigate Markdown table cells', group: 'Markdown tables', keys: ['Tab', 'Shift+Tab', 'Enter', 'Shift+Enter'] },
  { title: 'Move a heading section up or down', group: 'Outline', keys: ['Alt+ArrowUp', 'Alt+ArrowDown'] },
  { title: 'Focus another tab on the tab strip', group: 'Note tabs', keys: ['ArrowLeft', 'ArrowRight', 'Home', 'End'] },
  { title: 'Choose a layout by menu number', group: 'Pane layout menu', keys: ['1', '2', '3', '4'] },
  { title: 'Move between Base cells', group: 'Bases tables', keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'] },
  { title: 'Extend a Base cell selection', group: 'Bases tables', keys: ['Shift+ArrowUp', 'Shift+ArrowDown', 'Shift+ArrowLeft', 'Shift+ArrowRight'] },
  { title: 'Open a Base cell action', group: 'Bases tables', keys: ['Enter'] },
  { title: 'Change slides', group: 'Presentation', keys: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] },
  { title: 'End the presentation', group: 'Presentation', keys: ['Escape'] },
  { title: 'Leave distraction-free mode', group: 'Workspace', keys: ['Escape'] },
];
export interface KeyboardSettings {
  overrides: Partial<Record<string, string | null>>;
  vim: boolean;
  vimSystemClipboard?: boolean;
  vimMappings?: string;
  tabSwitch: 'recent' | 'cycle';
}

const modifiers = ['Mod', 'Ctrl', 'Meta', 'Alt', 'Shift'] as const;
const namedKeys = ['Tab', 'Enter', 'Insert', 'Delete', 'Backspace', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'Plus', ...Array.from({ length: 12 }, (_, index) => `F${index + 1}`)];
const shiftedKeys: Record<string, string> = { '{': '[', '}': ']', '<': ',', '>': '.', '?': '/', ':': ';', '"': "'", '|': '\\', '~': '`', '_': '-', '+': '=' };
const punctuationCodes: Record<string, string> = { BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.', Slash: '/',
  Semicolon: ';', Quote: "'", Backslash: '\\', Backquote: '`', Minus: '-', Equal: '=' };
const storageKey = 'lode.keyboard.v1';
export { storageKey as keyboardStorageKey };

export function canBindCommand(id: string) {
  return /^(?:[a-z][a-z\d-]{0,95}|(?:community|community-panel|trusted):[a-z\d][a-z\d.-]{0,95}:[a-z\d][a-z\d-]{0,47})$/.test(id);
}

export function normalizeChord(value: string, platform = keyboardPlatform) {
  const parts = value.split('+');
  const raw = parts.pop();
  if (!raw) return;
  const key = /^[a-z0-9\[\],./;'\\`=_-]$/i.test(raw) ? raw.toLowerCase()
    : namedKeys.find((name) => name.toLowerCase() === raw.toLowerCase());
  if (!key) return;
  const primary = platform === 'mac' ? 'Meta' : 'Ctrl';
  const flags = new Set<string>();
  for (const part of parts) {
    const modifier = modifiers.find((name) => name.toLowerCase() === part.toLowerCase());
    if (!modifier) return;
    flags.add(modifier === primary ? 'Mod' : modifier);
  }
  if (!flags.has('Mod') && !flags.has('Ctrl') && !flags.has('Meta') && !flags.has('Alt') &&
      !(flags.size === 0 && /^(F\d+|Insert)$/.test(key))) return;
  if (flags.size === 1 && flags.has('Mod') && /^[acvx]$/.test(key)) return;
  return [...modifiers.filter((name) => flags.has(name)), key].join('+');
}

export function eventChord(event: KeyboardEvent, platform = keyboardPlatform) {
  if (event.isComposing || event.getModifierState('AltGraph') || event.key === 'Process') return;
  let key = event.key === ' ' ? 'Space' : event.key === '+' ? 'Plus' : event.key;
  if (event.shiftKey && !event.code.startsWith('Numpad')) {
    key = /^Digit\d$/.test(event.code) ? event.code.slice(-1) : shiftedKeys[event.key] ?? key;
  }
  if (platform === 'mac' && event.altKey) {
    key = /^(?:Key[A-Z]|Digit\d)$/.test(event.code) ? event.code.slice(-1) : punctuationCodes[event.code] ?? key;
  }
  const flags = [event.ctrlKey && 'Ctrl', event.metaKey && 'Meta', event.altKey && 'Alt', event.shiftKey && 'Shift'];
  return normalizeChord([...flags.filter(Boolean), key].join('+'), platform);
}

export function bindingsFor(settings: KeyboardSettings, id: string, platform = keyboardPlatform): readonly string[] {
  const override = Object.hasOwn(settings.overrides, id) ? settings.overrides[id] : undefined;
  if (override !== undefined) return override ? [override] : [];
  const item = shortcutCatalog.find((entry) => entry.id === id);
  if (!item) return [];
  if (platform === 'mac' && 'mac' in item && item.mac) return item.mac;
  return 'keys' in item ? item.keys ?? [] : [];
}

function shortcutConflict(settings: KeyboardSettings, id: string, keys: readonly string[], additional: CommandShortcut[], platform: Platform) {
  if (keys.some((key) => ['Mod+Shift+F12', 'Ctrl+Shift+F12', 'Meta+Shift+F12'].includes(key))) return pauseCssShortcut.title;
  const known = [...shortcutCatalog, ...additional];
  const assigned = new Set([...known.map((item) => item.id), ...Object.keys(settings.overrides)]);
  for (const other of assigned) {
    if (other !== id && bindingsFor(settings, other, platform).some((key) => keys.includes(key))) {
      return known.find((item) => item.id === other)?.title ?? 'another command';
    }
  }
}

export function changeShortcut(settings: KeyboardSettings, id: string, binding: string | null | undefined, additional: CommandShortcut[]) {
  const overrides = { ...settings.overrides };
  if (binding === undefined) delete overrides[id];
  else overrides[id] = binding;
  const next = { ...settings, overrides };
  const conflict = shortcutConflict(next, id, bindingsFor(next, id), additional, keyboardPlatform);
  return conflict ? { error: `That shortcut is assigned to ${conflict}.` } : { settings: next };
}

export function shortcutMap(settings: KeyboardSettings = { overrides: {}, vim: false, tabSwitch: 'recent' }, additional: CommandShortcut[] = []) {
  const map = new Map<string, Shortcut | CommandShortcut>();
  for (const item of [...shortcutCatalog, ...additional]) for (const key of bindingsFor(settings, item.id)) map.set(key, item);
  return map;
}

export function formatChord(chord: string, platform = keyboardPlatform) {
  return chord.split('+').map((part) => {
    if (part === 'Mod') return platform === 'mac' ? 'Cmd' : 'Ctrl';
    if (part === 'Meta') return platform === 'mac' ? 'Cmd' : 'Meta';
    if (part === 'Alt' && platform === 'mac') return 'Option';
    return part.length === 1 ? part.toUpperCase() : part;
  }).join('+');
}

export function shortcutLabel(settings: KeyboardSettings, id: string) {
  return bindingsFor(settings, id).map((key) => formatChord(key)).join(' / ') || undefined;
}

export function normalizeKeyboard(value: unknown, platform = keyboardPlatform): KeyboardSettings {
  const candidate = value as Partial<KeyboardSettings> | undefined;
  const settings: KeyboardSettings = { vim: candidate?.vim === true, tabSwitch: candidate?.tabSwitch === 'cycle' ? 'cycle' : 'recent', overrides: {} };
  if (candidate?.vimSystemClipboard === true) settings.vimSystemClipboard = true;
  const { text } = parseVimMappings(candidate?.vimMappings);
  if (text) settings.vimMappings = text;
  for (const [id, value] of Object.entries(candidate?.overrides ?? {})) {
    if (!canBindCommand(id)) continue;
    if (value === null) settings.overrides[id] = null;
    if (typeof value === 'string') {
      const key = normalizeChord(value, platform);
      if (key) settings.overrides[id] = key;
    }
  }
  // Keep custom bindings that predate these defaults.
  const assigned = new Set(Object.values(settings.overrides));
  for (const { id, keys: [key] } of [
    ...headingShortcuts, ...formattingShortcuts, footnoteShortcut, ...paneArrowShortcuts, ...paneNumberShortcuts, paneLayoutShortcut, newTabShortcut,
  ]) {
    if (!Object.hasOwn(settings.overrides, id) && assigned.has(key)) settings.overrides[id] = null;
  }
  let changed: boolean;
  do {
    changed = false;
    for (const id of Object.keys(settings.overrides)) {
      const key = settings.overrides[id];
      if (key && shortcutConflict(settings, id, [key], [], platform)) {
        delete settings.overrides[id];
        changed = true;
      }
    }
  } while (changed);
  return settings;
}

export function loadKeyboard() {
  try { return normalizeKeyboard(JSON.parse(localStorage.getItem(storageKey) ?? 'null')); }
  catch { return normalizeKeyboard(null); }
}

export function saveKeyboard(settings: KeyboardSettings) {
  try { localStorage.setItem(storageKey, JSON.stringify(settings)); }
  catch { /* Bindings still apply for this session. */ }
}
