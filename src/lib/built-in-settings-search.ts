import { t } from './i18n.svelte';
import { palette, fontFields, sizeFields, typingOptions } from './theme';
import { localizedThemeLabel } from './theme-labels.svelte';
import type { SettingsSearchResult } from './settings-search';

type Availability = {
  desktop: boolean;
  windows: boolean;
  updater: boolean;
  project: boolean;
  vim: boolean;
  frontmatter: boolean;
  customLists: boolean;
  split: boolean;
};

export function builtInSettingsSearch(options: Availability): SettingsSearchResult[] {
  return [
    { page: 'settings', label: t('Interface language'), target: 'interface-language' },
    { page: 'settings', label: t('Offline mode'), target: 'offline-mode', description: t('Network') },
    { page: 'settings', label: t('Allow remote media'), target: 'remote-media' },
    { page: 'settings', label: t('Right-click menu'), target: 'settings-context-menu' },
    { page: 'settings', label: t('Interface animations'), target: 'setting-animations' },
    { page: 'settings', label: t('Blur behind dialogs'), target: 'setting-popupBlur' },
    { page: 'settings', label: t('Hover previews'), target: 'setting-hoverPreviews' },
    { page: 'settings', label: t('Smooth navigation scrolling'), target: 'setting-smoothScrolling' },
    { page: 'settings', label: t('Accelerate graph rendering'), target: 'setting-graphAcceleration' },
    { page: 'settings', label: t('Accelerate Canvas pan and zoom'), target: 'setting-canvasAcceleration' },
    ...(options.windows ? [{ page: 'settings', label: t('Hardware acceleration'), target: 'setting-hardware-acceleration' }] as const : []),
    ...(options.desktop ? [
      { page: 'settings', label: t('PDF viewer'), target: 'default-pdf-viewer', description: t('System default') },
      { page: 'settings', label: t('Automatic updates'), target: 'update-mode', description: options.updater ? t('Automatically install updates') : t('Automatically check for updates') },
      { page: 'settings', label: t('Close to tray'), target: 'close-to-tray' },
      { page: 'settings', label: t('Minimize to tray'), target: 'minimize-to-tray' },
    ] as const : []),
    { page: 'settings', label: t('Guided tour'), target: 'start-settings-tour' },
    { page: 'editor-settings', label: t('New footnote placement'), target: 'new-footnote-placement' },
    { page: 'editor-settings', label: t('Show footnote editing prompt'), target: 'footnote-prompt' },
    { page: 'editor-settings', label: t('Show paste options'), target: 'paste-options-setting' },
    { page: 'editor-settings', label: t('Preview table pastes'), target: 'preview-table-pastes' },
    { page: 'editor-settings', label: t('Enter in table cells'), target: 'table-Enter' },
    { page: 'editor-settings', label: t('Tab in table cells'), target: 'table-Tab' },
    { page: 'editor-settings', label: t('Add a row when moving past the end of a table'), target: 'table-append' },
    { page: 'editor-settings', label: t('Name pasted images before saving'), target: 'name-pasted-images', description: t('Preview a pasted screenshot before saving it as an attachment.') },
    { page: 'editor-settings', label: t('Auto-close Markdown pairs'), target: 'auto-close-markdown' },
    { page: 'editor-settings', label: t('Remember folded sections'), target: 'remember-folded-sections' },
    { page: 'editor-settings', label: t('Markdown linting'), target: 'markdown-lint' },
    { page: 'editor-settings', label: t('Numbered list style'), target: 'ordered-list-style' },
    ...(options.customLists ? [{ page: 'editor-settings', label: t('Custom level order'), target: 'ordered-list-pattern' }] as const : []),
    { page: 'editor-settings', label: t('Date formats'), target: 'configure-date-formats' },
    { page: 'editor-settings', label: t('Insert caret'), target: 'settings-caret-shape' },
    { page: 'editor-settings', label: t('Typing mode'), target: 'settings-caret-mode' },
    { page: 'editor-settings', label: t('Blink caret'), target: 'settings-caret-blink' },
    { page: 'editor-settings', label: t('Caret color'), target: 'settings-caret-color' },
    { page: 'editor-settings', label: t('Vim caret color'), target: 'settings-caret-vimColor' },
    { page: 'appearance', label: t('Color mode'), appearance: 'colors', target: 'settings-color-mode' },
    { page: 'appearance', label: t('Built-in themes'), appearance: 'themes', target: 'settings-built-in-themes' },
    { page: 'appearance', label: t('Saved styles'), appearance: 'styles', target: 'settings-saved-styles' },
    ...palette.flatMap(({ label: group, colors }) => colors.map(([key, label]) => ({
      page: 'appearance' as const, label: localizedThemeLabel(label), description: localizedThemeLabel(group),
      appearance: 'colors' as const, target: `settings-color-${key}`,
    }))),
    ...[...sizeFields, ...fontFields, ...typingOptions].map(([key, label]) => ({
      page: 'appearance' as const, label: localizedThemeLabel(label), description: t('Typography'),
      appearance: 'typography' as const, target: `typography-${key}`,
    })),
    { page: 'layout', label: t('Layout presets'), target: 'settings-layout-presets' },
    { page: 'layout', label: t('Sidebars'), target: 'settings-layout-sidebars' },
    { page: 'layout', label: t('Toolbars'), target: 'settings-layout-toolbars' },
    { page: 'layout', label: t('Word counts in Outline'), target: 'settings-outline-counts' },
    { page: 'layout', label: t('Note view'), target: 'settings-note-view' },
    { page: 'layout', label: t('Reading width'), target: 'settings-reading-width' },
    { page: 'layout', label: t('Editor width'), target: 'settings-editor-width' },
    { page: 'layout', label: t('Line numbers'), target: 'settings-line-numbers' },
    { page: 'layout', label: t('Fold arrows'), target: 'settings-fold-arrows' },
    { page: 'layout', label: t('Typewriter mode'), target: 'settings-typewriter' },
    { page: 'layout', label: t('Writing focus'), target: 'settings-writing-focus' },
    { page: 'layout', label: t('Distraction-free mode'), target: 'settings-distraction-free' },
    { page: 'layout', label: t('Fade-out lines'), target: 'settings-writing-fade' },
    { page: 'layout', label: t('Status bar display'), target: 'settings-status-bar' },
    { page: 'layout', label: t('Auto-hide status bar'), target: 'settings-status-auto-hide' },
    ...(options.split ? [
      { page: 'layout', label: t('Source and preview arrangement'), target: 'settings-split-arrangement' },
      { page: 'layout', label: t('Source size'), target: 'settings-source-size' },
    ] as const : []),
    { page: 'keyboard', label: t('Vim-style editing'), target: 'shortcut-vim' },
    { page: 'keyboard', label: t('Switch note tab behavior'), target: 'shortcut-tab-switch' },
    ...(options.vim ? [
      { page: 'keyboard', label: t('Use system clipboard for Vim'), target: 'shortcut-vim-clipboard' },
      { page: 'keyboard', label: t('Custom Vim bindings'), target: 'vim-mappings' },
    ] as const : []),
    { page: 'project-files', label: t('Add YAML frontmatter'), target: 'new-note-frontmatter' },
    ...(options.frontmatter ? [{ page: 'project-files', label: t('Frontmatter fields'), target: 'new-note-fields' }] as const : []),
    { page: 'project-files', label: t('New wiki link paths'), target: 'settings-wiki-link-paths' },
    { page: 'project-files', label: t('Update links after file changes'), target: 'update-file-links' },
    { page: 'project-files', label: t('Folder notes'), target: 'folder-notes' },
    { page: 'project-files', label: t('Automatically create folder notes'), target: 'create-folder-notes' },
    ...(options.desktop ? [{ page: 'project-files', label: t('Show Git sync status in Files'), target: 'git-sync-status' }] as const : []),
    ...(options.project ? [
      { page: 'project-files', label: t('Save new attachments'), target: 'attachment-location' },
      { page: 'project-files', label: t('Use a subfolder for each note'), target: 'attachment-per-note' },
      { page: 'project-files', label: t('Attachment inspector'), target: 'open-attachment-inspector' },
    ] as const : []),
    { page: 'advanced', label: t('Keep snapshots for (days)'), target: 'settings-snapshot-retention', description: t('Backups') },
    ...(['small', 'large'] as const).map((tier) => ({
      page: 'advanced' as const, label: t('Copies to keep'), target: `settings-backup-copies-${tier}`,
      group: tier === 'small' ? t('Notes smaller than 1 MB') : t('Notes 1 MB or larger'),
      description: t('Backups'),
    })),
    { page: 'advanced', label: t('Export settings'), target: 'settings-export-settings' },
    { page: 'advanced', label: t('Import settings'), target: 'settings-import-settings' },
  ];
}
