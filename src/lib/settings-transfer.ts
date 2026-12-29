import { isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { mobileApp, saveMobileExport } from './mobile';
import { backupStorageKey, normalizeBackupSettings } from './backup-settings';
import type { BackupSettings } from './backup-settings';
import { bookmarksStorageKey, normalizeBookmarks } from './bookmarks';
import type { BookmarkEntry } from './bookmarks';
import { downloadBlob } from './browser-download';
import { contextMenuStorageKey } from './context-menu';
import type { ContextMenuMode } from './context-menu';
import { caretStorageKey, normalizeCaretPreferences } from './editor-caret';
import type { CaretPreferences } from './editor-caret';
import { footnotePromptKey, newFootnotePlacementKey, normalizeNewFootnotePlacement } from './footnote-placement';
import type { NewFootnotePlacement } from './footnote-placement';
import { isLanguagePreference, languagePreferenceKey, t } from './i18n.svelte';
import type { LanguagePreference } from './i18n.svelte';
import { layoutStorageKey, normalizeLayout } from './layout';
import type { Layout } from './layout';
import { keyboardStorageKey, normalizeKeyboard } from './keyboard';
import type { KeyboardSettings } from './keyboard';
import { linkSettingsKey, normalizeLinkSettings } from './link-settings';
import type { LinkSettings } from './link-settings';
import { newNoteFrontmatterKey, normalizeNewNoteFrontmatter } from './new-note-frontmatter';
import type { NewNoteFrontmatter } from './new-note-frontmatter';
import { normalizeOrderedListSettings, orderedListStorageKey } from './ordered-list-style';
import { imageAlignmentKey, normalizeImageAlignment, type ImageAlignment } from './image-alignment';
import type { OrderedListSettings } from './ordered-list-style';
import { readStyleFile } from './style-library';
import { normalizePerformanceSettings, performanceStorageKeys } from './performance-settings';
import type { PerformanceSetting, PerformanceSettings } from './performance-settings';
import { normalizeSavedWorkspaces, workspacesStorageKey } from './saved-workspaces';
import type { SavedWorkspace } from './saved-workspaces';
import { appearanceTypography, colorValue, normalizeTheme, palette, themeStorageKey } from './theme';
import type { ThemeDefaults, ThemePreferences } from './theme';
import { normalizeRecentVaults, normalizeTreePreferences, recentVaultsStorageKey, storedTreeVaults, treeStorageKey } from './vault-organization';
import type { TreePreferences } from './vault-organization';

export interface SettingsSnapshot extends PerformanceSettings {
  interfaceLanguage?: LanguagePreference;
  closeToTray: boolean;
  minimizeToTray: boolean;
  showPasteOptions: boolean;
  previewTablePastes: boolean;
  namePastedImages: boolean;
  autoCloseMarkdown: boolean;
  newFootnotePlacement: NewFootnotePlacement;
  showFootnotePrompt: boolean;
  appearance: ThemePreferences;
  layout: Layout;
  caret: CaretPreferences;
  keyboard: KeyboardSettings;
  links: LinkSettings;
  newNoteFrontmatter: NewNoteFrontmatter;
  orderedLists: OrderedListSettings;
  imageAlignment: ImageAlignment;
  contextMenu: ContextMenuMode;
  backups: BackupSettings;
  fileTrees: { vault: string | null; preferences: TreePreferences }[];
  bookmarks: BookmarkEntry[];
  workspaces: SavedWorkspace[];
  recentVaults: string[];
}

export const closeToTrayStorageKey = 'lode.close-to-tray.v1';
export const minimizeToTrayStorageKey = 'lode.minimize-to-tray.v1';
export const pasteOptionsStorageKey = 'lode.paste-options.v1';
export const previewTablePastesKey = 'lode.preview-table-pastes.v1';
export const namePastedImagesKey = 'lode.name-pasted-images.v1';
export const autoCloseMarkdownKey = 'lode.auto-close-markdown.v1';

export type SettingsFileKind = 'settings' | 'theme';
type TransferFileKind = SettingsFileKind | 'style-preset';
type ImportFileKind = TransferFileKind | 'Obsidian bookmarks';
type ShareableTheme = Pick<ThemePreferences, 'mode' | 'colors' | 'typography'>;
const version = 1;
const filters = [{ name: 'JSON', extensions: ['json'] }];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readPayload(text: string, kind: SettingsFileKind) {
  let file: unknown;
  try { file = JSON.parse(text); }
  catch { throw new Error('The selected file is not valid JSON.'); }
  if (!isRecord(file) || file.format !== `lode-${kind}`) throw new Error(`Choose a Lode ${kind} export file.`);
  if (file.version !== version) throw new Error(`This Lode ${kind} file uses an unsupported version.`);
  if (!isRecord(file[kind])) throw new Error(`The Lode ${kind} file is incomplete.`);
  return file[kind];
}

function hasAppearance(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && (value.mode === 'dark' || value.mode === 'light') && isRecord(value.colors) &&
    isRecord(value.colors.dark) && isRecord(value.colors.light) && isRecord(value.typography);
}

export function encodeSettings(settings: SettingsSnapshot) {
  return JSON.stringify({ format: 'lode-settings', version, settings }, null, 2) + '\n';
}

export function encodeTheme(theme: ThemePreferences, defaults?: ThemeDefaults) {
  const { mode } = theme;
  const typography = defaults ? { ...defaults.typography, ...appearanceTypography(theme) } : theme.typography;
  // Imported palette snapshots accept one font name per field, not CSS font stacks.
  if (defaults) for (const key of ['interfaceFont', 'bodyFont', 'headingFont', 'sourceFont'] as const) {
    typography[key] = appearanceTypography(theme)[key];
  }
  const colors = { ...theme.colors };
  for (const variant of ['dark', 'light'] as const) {
    const variantDefaults = variant === mode ? defaults : undefined;
    if (!variantDefaults && !theme.presets[variant]) continue;
    const effective = variantDefaults ? theme : { ...theme, styles: {} };
    colors[variant] = Object.fromEntries(palette.flatMap((group) =>
      group.colors.map(([key]) => [key, colorValue(effective, key, variant, variantDefaults)]),
    ));
  }
  return JSON.stringify({ format: 'lode-theme', version, theme: { mode, colors, typography } }, null, 2) + '\n';
}

export function decodeTheme(text: string): ShareableTheme {
  const theme = readPayload(text, 'theme');
  if (!hasAppearance(theme)) throw new Error('The Lode theme file is incomplete or contains invalid appearance settings.');
  const { mode, colors, typography } = normalizeTheme({ mode: theme.mode, colors: theme.colors, typography: theme.typography });
  return { mode, colors, typography };
}

export function storeImportedTheme(current: ThemePreferences, imported: ShareableTheme): ThemePreferences {
  const theme = { ...current, ...imported, presets: {}, styles: {} };
  localStorage.setItem(themeStorageKey, JSON.stringify(theme));
  return theme;
}

export function decodeSettings(text: string): SettingsSnapshot {
  const payload = readPayload(text, 'settings');
  const { appearance, layout, caret, keyboard, contextMenu, backups, fileTrees, bookmarks, workspaces, recentVaults } = payload;
  if (!hasAppearance(appearance) || !isRecord(appearance.headings) || !isRecord(layout) || !isRecord(layout.panels) ||
    !isRecord(caret) || (contextMenu !== 'simple' && contextMenu !== 'advanced') ||
    !isRecord(backups) || !isRecord(backups.small) || !isRecord(backups.large) ||
    !Array.isArray(fileTrees) || !Array.isArray(bookmarks) || !Array.isArray(workspaces) || !Array.isArray(recentVaults)) {
    throw new Error('The Lode settings file is incomplete or contains invalid settings.');
  }
  const trees = new Map<string | null, TreePreferences>();
  for (const tree of fileTrees) {
    if (!isRecord(tree) || (tree.vault !== null && typeof tree.vault !== 'string') || !isRecord(tree.preferences)) {
      throw new Error('The Lode settings file contains invalid file tree preferences.');
    }
    trees.set(tree.vault, normalizeTreePreferences(tree.preferences));
  }
  return {
    interfaceLanguage: isLanguagePreference(payload.interfaceLanguage) ? payload.interfaceLanguage : undefined,
    closeToTray: payload.closeToTray === true,
    minimizeToTray: payload.minimizeToTray === true,
    showPasteOptions: payload.showPasteOptions !== false,
    previewTablePastes: payload.previewTablePastes === true,
    namePastedImages: payload.namePastedImages === true,
    autoCloseMarkdown: payload.autoCloseMarkdown !== false,
    newFootnotePlacement: normalizeNewFootnotePlacement(payload.newFootnotePlacement),
    showFootnotePrompt: payload.showFootnotePrompt !== false,
    appearance: normalizeTheme(appearance), layout: normalizeLayout(layout), caret: normalizeCaretPreferences(caret),
    keyboard: normalizeKeyboard(keyboard), links: normalizeLinkSettings(payload.links),
    newNoteFrontmatter: normalizeNewNoteFrontmatter(payload.newNoteFrontmatter),
    orderedLists: normalizeOrderedListSettings(payload.orderedLists), contextMenu, ...normalizePerformanceSettings(payload),
    imageAlignment: normalizeImageAlignment(payload.imageAlignment),
    backups: normalizeBackupSettings(backups), fileTrees: [...trees].map(([vault, preferences]) => ({ vault, preferences })),
    bookmarks: normalizeBookmarks(bookmarks), workspaces: normalizeSavedWorkspaces(workspaces), recentVaults: normalizeRecentVaults(recentVaults),
  };
}

export function storeSettings(settings: SettingsSnapshot) {
  const trees = new Map(settings.fileTrees.map(({ vault, preferences }) => [treeStorageKey(vault), JSON.stringify(preferences)]));
  const writes = new Map<string, string | null>(storedTreeVaults().map((vault) => [treeStorageKey(vault), null]));
  for (const [key, value] of trees) writes.set(key, value);
  writes.set(themeStorageKey, JSON.stringify(settings.appearance));
  writes.set(layoutStorageKey, JSON.stringify(settings.layout));
  writes.set(caretStorageKey, JSON.stringify(settings.caret));
  writes.set(keyboardStorageKey, JSON.stringify(settings.keyboard));
  writes.set(linkSettingsKey, JSON.stringify(settings.links));
  writes.set(newNoteFrontmatterKey, JSON.stringify(settings.newNoteFrontmatter));
  writes.set(orderedListStorageKey, JSON.stringify(settings.orderedLists));
  writes.set(imageAlignmentKey, settings.imageAlignment);
  writes.set(contextMenuStorageKey, settings.contextMenu);
  writes.set(closeToTrayStorageKey, String(settings.closeToTray));
  writes.set(minimizeToTrayStorageKey, String(settings.minimizeToTray));
  writes.set(pasteOptionsStorageKey, String(settings.showPasteOptions));
  writes.set(previewTablePastesKey, String(settings.previewTablePastes));
  writes.set(namePastedImagesKey, String(settings.namePastedImages));
  writes.set(autoCloseMarkdownKey, String(settings.autoCloseMarkdown));
  writes.set(newFootnotePlacementKey, settings.newFootnotePlacement);
  writes.set(footnotePromptKey, String(settings.showFootnotePrompt));
  if (settings.interfaceLanguage !== undefined) writes.set(languagePreferenceKey, settings.interfaceLanguage);
  for (const setting of Object.keys(performanceStorageKeys) as PerformanceSetting[]) {
    writes.set(performanceStorageKeys[setting], String(settings[setting]));
  }
  writes.set(backupStorageKey, JSON.stringify(settings.backups));
  writes.set(bookmarksStorageKey, JSON.stringify(settings.bookmarks));
  writes.set(workspacesStorageKey, JSON.stringify(settings.workspaces));
  writes.set(recentVaultsStorageKey, JSON.stringify(settings.recentVaults));

  const applied = new Map<string, string | null>();
  try {
    for (const [key, value] of writes) {
      const previous = localStorage.getItem(key);
      if (previous === value) continue;
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      applied.set(key, previous);
    }
  } catch (error) {
    // Free space occupied by successful writes before restoring the old values.
    for (const key of applied.keys()) localStorage.removeItem(key);
    for (const [key, value] of applied) if (value !== null) localStorage.setItem(key, value);
    throw error;
  }
}

export async function exportSettingsFile(kind: TransferFileKind, text: string) {
  const name = `lode-${kind}.json`;
  if (mobileApp) return saveMobileExport({ type: 'text', name, text });
  if (isTauri()) {
    const title = kind === 'settings' ? t('Export settings') : kind === 'theme' ? t('Export theme') : t('Export style preset');
    const path = await save({ title, defaultPath: name, filters });
    if (!path) return false;
    await writeTextFile(path, text);
  } else downloadBlob(new Blob([text], { type: 'application/json' }), name);
  return true;
}

export async function importSettingsFile(kind: ImportFileKind, limit?: number, defaultPath?: string) {
  if (isTauri() && !mobileApp) {
    const title = kind === 'Obsidian bookmarks' ? t('Import Obsidian bookmarks')
      : kind === 'settings' ? t('Import settings') : kind === 'theme' ? t('Import theme') : t('Import style preset');
    const path = await open({ title, filters, defaultPath });
    if (path && limit !== undefined) return readStyleFile(path, limit);
    if (path) return new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path));
    return;
  }
  const file = await new Promise<File | undefined>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => resolve(input.files?.[0]), { once: true });
    input.addEventListener('cancel', () => resolve(undefined), { once: true });
    input.click();
  });
  if (file && limit !== undefined && file.size > limit) throw new Error(t('Choose a file under {size} KB.', { size: Math.floor(limit / 1024) }));
  return file?.text();
}
