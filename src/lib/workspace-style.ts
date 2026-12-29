import { acceptsStyleValue, styleOptionRules } from './style-settings';
import type { StyleOption, StyleSettingsSource, StyleValues } from './style-settings';
import { t } from './i18n.svelte';

function number(id: string, label: string, min: number, max: number, unit = 'px', property = '--style-workspace-' + id, step = 1): StyleOption {
  return { id, label, type: 'number', min, max, step, unit, property, default: min };
}

function color(id: string, label: string, property = '--' + id): StyleOption {
  return { id, label, type: 'color', property, default: '#808080' };
}

function font(id: string, label: string): StyleOption {
  return { id, label, type: 'text', property: '--font-' + id, default: '' };
}

function group(title: string, settings: StyleOption[]) {
  return { title, settings, collapsed: true };
}

export const workspaceStyleSource = (): StyleSettingsSource => ({
  key: 'workspace', id: 'workspace', name: t('Workspace appearance'), css: '', invalid: false,
  groups: [
    group(t('Note typography'), [
      font('note', t('Note font')), font('heading', t('Heading font')), font('source', t('Source and code font')),
      number('note-size', t('Note text size'), 11, 32, 'px', '--reading-size'),
      number('code-size', t('Source and code size'), 10, 28, 'px', '--source-size'),
      number('note-leading', t('Line height'), 1.2, 2.5, '', '--note-leading', .05),
      number('heading-scale', t('Heading scale'), .7, 1.7, '', '--heading-scale', .05),
      number('title-scale', t('Title scale'), 1, 2, '', '--title-scale', .05),
      number('title-weight', t('Title weight'), 400, 800, '', '--lode-title-weight', 50),
      number('list-spacing', t('List item spacing'), 0, 18),
      { ...number('list-indent', t('Nested list indentation'), 0, 2, 'em', '--style-workspace-list-indent', .05),
        description: t('Extra horizontal space per level in Live Preview and Reading view. The default adds 0.75 em.') },
      number('paragraph-spacing', t('Paragraph spacing in Reading view'), 0, 40),
      { ...number('newsprint-lead-size', t('Newsprint lead paragraph scale'), 1, 1.4, '', '--style-workspace-newsprint-lead-size', .05),
        description: t('Applies to the opening paragraph in Newsprint’s Reading view.') },
      { id: 'folio-title-font', label: t('Folio title face'), type: 'select', property: '--style-workspace-folio-title-font', default: 'var(--lode-folio-typewriter-font)',
        options: [{ label: t('Typewriter'), value: 'var(--lode-folio-typewriter-font)' }, { label: t('Serif'), value: 'var(--font-heading, var(--lode-heading-font))' }] },
    ]),
    group(t('Note page'), [
      number('note-width', t('Note width'), 360, 1600, 'px', '--style-workspace-note-width', 10),
      number('note-gutter', t('Side padding'), 8, 100),
      { ...number('editor-text-inset', t('Editor text inset'), 0, 160),
        description: t('Space between the gutter and text in Source and Live Preview. Overrides centered positioning. Set all three editor gutter controls to 0 for text beside the line numbers.') },
      { ...number('line-number-gap', t('Line number end padding'), 0, 32),
        description: t('Space after the line number, before the fold arrows or editor text.') },
      { ...number('fold-gutter-width', t('Fold arrow gutter width'), 0, 48),
        description: t('Space reserved for fold arrows in Source and Live Preview. Set to 0 to hide gutter arrows; folding commands still work.') },
      number('note-top-padding', t('Top padding'), 0, 120),
      number('note-bottom-padding', t('Bottom padding in Reading view'), 0, 180),
      number('title-rule-width', t('Title rule width'), 0, 180, 'px', '--lode-title-rule'),
      number('title-rule-height', t('Title rule thickness'), 0, 8, 'px', '--lode-title-rule-height'),
      number('page-radius', t('Page corner radius'), 0, 32),
      { id: 'page-finish', label: t('Page finish'), type: 'select', property: '--style-workspace-page-finish',
        options: [{ label: t('Flat'), value: 'none' }, { label: t('Soft shadow'), value: 'shadow' }], default: 'none' },
      number('shadow-blur', t('Page shadow blur'), 0, 60),
      { ...number('lode-green-page-tint', t('Lode Green page tint'), 0, 40, '%'),
        description: t('Blend the tool rail color into Lode Green’s note page.') },
      { ...number('catppuccin-page-warmth', t('Catppuccin page warmth'), 0, 60, '%'),
        description: t('Adjust the warm tint on Catppuccin’s note page.') },
      number('quote-border', t('Quote border thickness'), 0, 8),
      color('caret', t('Caret color'), '--editor-caret'),
    ]),
    group(t('Workspace and tabs'), [
      font('ui', t('Interface font')), number('ui-size', t('Interface size'), 11, 22, 'px', '--ui-size'),
      number('toolbar-height', t('Toolbar height'), 30, 56, 'px', '--lode-toolbar-height'),
      number('status-height', t('Status bar height'), 20, 40, 'px', '--lode-status-height'),
      number('control-radius', t('Control corner radius'), 0, 24, 'px', '--lode-control-radius'),
      number('panel-radius', t('Panel corner radius'), 0, 30, 'px', '--lode-panel-radius'),
      number('menu-radius', t('Dialog corner radius'), 0, 30, 'px', '--lode-menu-radius'),
      number('tab-height', t('Tab height'), 22, 50, 'px', '--lode-tab-height'),
      number('tab-gap', t('Tab gap'), 0, 12, 'px', '--lode-tab-gap'),
      number('tab-radius', t('Tab corner radius'), 0, 24, 'px', '--lode-tab-radius'),
      { id: 'tab-indicator', label: t('Active tab marker'), type: 'select', property: '--lode-tab-indicator', default: 'none',
        options: [{ label: t('None'), value: 'none' }, { label: t('Underline'), value: 'inset 0 -2px var(--accent)' },
          { label: t('Outline'), value: 'inset 0 0 0 1px var(--line)' }] },
      number('rail-gap', t('Tool rail button gap'), 0, 16),
      { ...number('blueprint-grid-size', t('Blueprint grid spacing'), 0, 40),
        description: t('Applies to Blueprint’s toolbar and status bar. Set to 0 to hide the grid.') },
      { ...number('nord-divider-strength', t('Nord divider contrast'), 0, 100, '%', '--style-workspace-nord-divider-strength', 5),
        description: t('Adjust the visibility of the dividers in Nord’s workspace.') },
      { ...number('solarized-dark-sidebar-contrast', t('Solarized Dark sidebar contrast'), 0, 100, '%', '--style-workspace-solarized-dark-sidebar-contrast', 5),
        description: t('Adjust how much the sidebars stand out against Solarized Dark’s editor background.') },
    ]),
    group(t('Shadows and motion'), [
      { id: 'menu-shadow', label: t('Dialog and menu shadow'), type: 'select', property: '--lode-menu-shadow', default: 'none',
        options: [{ label: t('Flat'), value: 'none' }, { label: t('Soft'), value: '0 6px 20px #0004' },
          { label: t('Offset'), value: '4px 4px 0 var(--line)' }] },
      { ...number('drawer-duration', t('Sidebar animation duration'), 0, 400, 'ms', '--lode-drawer-duration', 10),
        description: t('Set to 0 for an instant drawer. Interface animation settings still apply.') },
      { ...number('nocturne-glow', t('Nocturne glow'), 0, 40, '%'),
        description: t('Adjust the tint of Nocturne’s toolbar, note surface, and dialog shadows.') },
      { ...number('dracula-shadow-strength', t('Dracula shadow strength'), 0, 80, '%', '--style-workspace-dracula-shadow-strength', 5),
        description: t('Adjust the opacity of Dracula’s dialog and menu shadows.') },
      { ...number('tokyo-neon-strength', t('Tokyo Night neon strength'), 0, 40, '%'),
        description: t('Adjust the colored light on Tokyo Night’s toolbar and status bar.') },
      { ...number('rose-pine-blush', t('Rosé Pine blush'), 0, 35, '%'),
        description: t('Adjust the pink tint on Rosé Pine’s workspace and note page.') },
      { ...number('strawberry-milk-dot-intensity', t('Strawberry Milk dot intensity'), 0, 35, '%'),
        description: t('Adjust the dots on Strawberry Milk’s toolbar and status bar. Set to 0 to hide them.') },
      { ...number('gruvbox-shadow-offset', t('Gruvbox shadow offset'), 0, 10, 'px'),
        description: t('Adjust the offset of Gruvbox’s square dialog and menu shadows.') },
      { ...number('switchyard-scanline-strength', t('Switchyard scanline strength'), 0, 35, '%'),
        description: t('Adjust the lines across Switchyard’s toolbar and status bar. Set to 0 to hide them.') },
    ]),
    group(t('File explorer'), [
      number('tree-row-height', t('File row height'), 20, 44, 'px', '--lode-tree-row-height'),
      number('tree-gap', t('File row gap'), 0, 10, 'px', '--lode-tree-gap'),
      number('tree-inset', t('File tree side padding'), 0, 24, 'px', '--lode-tree-inset'),
      number('tree-indent', t('Folder indentation'), 6, 30),
      number('file-marker-width', t('Active file marker width (0 hides it)'), 0, 8),
    ]),
    group(t('Surfaces'), [
      color('paper', t('Editor background')), color('sidebar', t('File explorer background')), color('panel', t('Note sidebar background')),
      color('rail', t('Tool rail background')), color('chrome', t('Toolbar and status background')), color('surface', t('Dialog and menu background')),
      color('field', t('Input background')), color('line', t('Borders')), color('quote', t('Quote and code background')),
    ]),
    group(t('Text and accents'), [
      color('text', t('Text color')), color('muted', t('Secondary text color')), color('accent', t('Accent color')),
      color('accent-ink', t('Text on accent')), color('link', t('Link color')), color('code', t('Code color')), color('warning', t('Warning color')),
      color('highlight', t('Hover and active background')), color('selection', t('Text selection background')),
      ...[1, 2, 3, 4, 5, 6].map((level) => color('h' + level, t('Heading {level} color', { level }))),
    ]),
  ],
});

const workspaceStyle = workspaceStyleSource();

export type WorkspaceStylePreset = { id: string; name: string; values: StyleValues };
export const workspaceStylePresetLimit = 64;

export function normalizeWorkspaceStyle(input: unknown): StyleValues {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const values = input as Record<string, unknown>;
  return Object.fromEntries(workspaceStyle.groups.flatMap(({ settings }) => settings.flatMap((option) => {
    const value = Object.hasOwn(values, option.id) ? values[option.id] : undefined;
    return acceptsStyleValue(option, value) && (option.type !== 'text' || value !== '') ? [[option.id, value] as const] : [];
  })));
}

export function normalizeWorkspaceStylePresets(input: unknown): WorkspaceStylePreset[] {
  if (!Array.isArray(input)) return [];
  const ids = new Set<string>();
  const presets: WorkspaceStylePreset[] = [];
  for (const item of input) {
    if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(item.id) || ids.has(item.id) ||
      typeof item.name !== 'string' || !item.name.trim() || item.name.length > 80 || /[\u0000-\u001f\u007f]/.test(item.name)) continue;
    ids.add(item.id);
    presets.push({ id: item.id, name: item.name.trim(), values: normalizeWorkspaceStyle(item.values) });
    if (presets.length === workspaceStylePresetLimit) break;
  }
  return presets;
}

export function workspaceStyleRules(values: StyleValues) {
  const rules = styleOptionRules(workspaceStyle, values, 'dark', new Set(), true);
  const finish = values['page-finish'];
  const shadow = finish === 'none' ? 'none' : '0 12px var(--style-workspace-shadow-blur, 25px) -16px #0008';
  const pages = finish === 'none' || finish === 'shadow' || typeof values['shadow-blur'] === 'number'
    ? `:is([data-lode-part="reading-pane"], [data-lode-part="editor-pane"]) { box-shadow: ${shadow}; }` : '';
  const pageRadius = values['page-radius'];
  const radius = typeof pageRadius === 'number' && pageRadius >= 0 && pageRadius <= 32
    ? `:is([data-lode-part="reading-pane"], [data-lode-part="editor-pane"]) { border-radius: ${pageRadius}px; }` : '';
  const editorInset = typeof values['editor-text-inset'] === 'number'
    ? '.source-editor .cm-content { margin-inline-start: 0; padding-inline-start: var(--style-workspace-editor-text-inset); }' : '';
  const foldGutter = typeof values['fold-gutter-width'] === 'number'
    ? '.source-editor .cm-foldGutter { inline-size: var(--style-workspace-fold-gutter-width); overflow: hidden; }' : '';
  return rules + pages + radius + editorInset + foldGutter;
}
