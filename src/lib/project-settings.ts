import { normalizeCaretPreferences } from './editor-caret';
import { normalizeNewFootnotePlacement } from './footnote-placement';
import { normalizeImageAlignment } from './image-alignment';
import { normalizeKeyboard } from './keyboard';
import { normalizeLinkSettings } from './link-settings';
import { normalizeNewNoteFrontmatter } from './new-note-frontmatter';
import { normalizeOrderedListSettings } from './ordered-list-style';
import { portableProjectPath } from './paths';
import type { SettingsSnapshot } from './settings-transfer';
import { normalizeTheme, type ThemePreferences } from './theme';
import { normalizeTreePreferences, type TreePreferences } from './vault-organization';
import { t } from './i18n.svelte';

export const projectSettingsPath = '.lode';

type ProjectAppearance = Pick<ThemePreferences,
  'mode' | 'colors' | 'presets' | 'presetColors' | 'typography' | 'editorSideDividers' |
  'styles' | 'styleColors' | 'styleTypography' | 'workspaceStyle'>;

export type ProjectSettings = Pick<SettingsSnapshot,
  'caret' | 'keyboard' | 'links' | 'newNoteFrontmatter' | 'orderedLists' | 'imageAlignment' |
  'autoCloseMarkdown' | 'showPasteOptions' | 'newFootnotePlacement' | 'showFootnotePrompt'> & {
    appearance: ProjectAppearance;
    tree?: Omit<TreePreferences, 'attachmentCheckMinutes'>;
  };

export function projectAppearance(theme: ThemePreferences): ProjectAppearance {
  const { mode, colors, presets, presetColors, typography, editorSideDividers,
    styles, styleColors, styleTypography, workspaceStyle } = theme;
  return { mode, colors, presets, presetColors, typography, editorSideDividers,
    styles, styleColors, styleTypography, workspaceStyle };
}

export function projectTree(tree: TreePreferences): NonNullable<ProjectSettings['tree']> {
  const { sort, folders, hidden, attachments, folderNotes, createFolderNotes } = tree;
  return {
    sort, folders, hidden, folderNotes, createFolderNotes,
    attachments: attachments.mode === 'shared' && !portableProjectPath(attachments.folder)
      ? { mode: 'note' }
      : attachments,
  };
}

export function encodeProjectSettings(changes: Partial<ProjectSettings>, previous?: string) {
  if (previous === undefined) {
    return JSON.stringify({ format: 'lode-project-settings', version: 1, settings: changes }, null, 2) + '\n';
  }
  const file = parseProjectSettings(previous);
  if (Object.entries(changes).every(([key, value]) => JSON.stringify(file.settings[key]) === JSON.stringify(value))) {
    return previous;
  }
  return JSON.stringify({ ...file, settings: { ...file.settings, ...changes } }, null, 2) + '\n';
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function parseProjectSettings(text: string) {
  const file: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!record(file) || file.format !== 'lode-project-settings' || file.version !== 1 || !record(file.settings)) {
    throw new Error(t('The .lode file is not a supported project settings file.'));
  }
  return { ...file, settings: file.settings };
}

export function decodeProjectSettings(text: string): ProjectSettings {
  const file = parseProjectSettings(text);
  const settings = file.settings;
  if (!record(settings.appearance) || (settings.appearance.mode !== 'dark' && settings.appearance.mode !== 'light')) {
    throw new Error(t('The .lode file is missing its project appearance settings.'));
  }
  // Do not pass profile-only fields (heading paths, custom style options, or
  // the local style preset library) to the theme loader.
  const { mode, colors, presets, presetColors, typography, editorSideDividers,
    styles, styleColors, styleTypography, workspaceStyle } = settings.appearance;
  return {
    appearance: projectAppearance(normalizeTheme({ mode, colors, presets, presetColors, typography,
      editorSideDividers, styles, styleColors, styleTypography, workspaceStyle })),
    caret: normalizeCaretPreferences(settings.caret),
    keyboard: normalizeKeyboard(settings.keyboard),
    links: normalizeLinkSettings(settings.links),
    newNoteFrontmatter: normalizeNewNoteFrontmatter(settings.newNoteFrontmatter),
    orderedLists: normalizeOrderedListSettings(settings.orderedLists),
    imageAlignment: normalizeImageAlignment(settings.imageAlignment),
    autoCloseMarkdown: settings.autoCloseMarkdown !== false,
    showPasteOptions: settings.showPasteOptions !== false,
    newFootnotePlacement: normalizeNewFootnotePlacement(settings.newFootnotePlacement),
    showFootnotePrompt: settings.showFootnotePrompt !== false,
    tree: record(settings.tree) ? projectTree(normalizeTreePreferences(settings.tree)) : undefined,
  };
}
