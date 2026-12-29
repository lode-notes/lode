import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createServer } from 'vite';
import { buildTheme } from './pack-theme.mjs';
import { validateThemeCss } from '../src/lib/theme-css.ts';

const server = await createServer({
  configFile: false,
  plugins: [svelte()],
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
test.after(() => server.close());
const { decodeStylePackage, installStyle, emptyLibrary } = await server.ssrLoadModule('/src/lib/style-library.ts');
const { normalizeTheme, setPaletteOverrides, colorValue, selectThemeFamily, setAppearanceTypography, migrateBundledThemes } = await server.ssrLoadModule('/src/lib/theme.ts');
const { themeFamilies, themeFamilyLayouts, themePresets } = await server.ssrLoadModule('/src/lib/theme-presets.ts');
const { layoutPresets, layoutWithPreset, normalizeLayout } = await server.ssrLoadModule('/src/lib/layout.ts');
const { normalizeWorkspaceStyle, workspaceStyleRules } = await server.ssrLoadModule('/src/lib/workspace-style.ts');
const { styleSettingsSource, styleOptionRules, encodeStylePreset, decodeStylePreset } = await server.ssrLoadModule('/src/lib/style-settings.ts');

test('sanitized packages rebuild palette CSS and reject broader styling', () => {
  const manifest = { id: 'test.palette', name: 'Palette', author: 'Test', description: 'A palette theme.', version: '1.0.0', modes: ['dark', 'light'] };
  const pack = (css, extra = {}) => JSON.stringify({ format: 1, manifest, css, ...extra });
  const theme = decodeStylePackage(pack("/* palette */ :root { --paper: #AABBCC; } :root[data-theme='dark'] { --paper: #123456; }"), 'sanitized');
  assert.equal(theme.css, ':root { --paper: #aabbcc; }\n:root[data-theme="dark"] { --paper: #123456; }');
  for (const css of [
    'button { --paper: #123456; }',
    ':root { display: none; }',
    ':root { --unlisted: #123456; }',
    ':root { --paper: var(--accent); }',
    ':root { --paper: #123456 !important; }',
    '@media (prefers-color-scheme: dark) { :root { --paper: #123456; } }',
    '/* palette only */',
  ]) assert.throws(() => decodeStylePackage(pack(css), 'sanitized'));
  assert.throws(() => decodeStylePackage(pack(theme.css, { image: 'data:image/png;base64,YQ==' }), 'sanitized'));
  assert.throws(() => decodeStylePackage(pack(theme.css, { manifest: { ...manifest, layout: 'Focus' } }), 'sanitized'));
  assert.equal(decodeStylePackage(pack('button { border-radius: 0; }'), 'advanced').css, 'button { border-radius: 0; }');
});
test('reference themes pack and validate with both modes', async () => {
  for (const name of ['folio', 'switchyard']) {
    const built = await buildTheme(`templates/themes/${name}`);
    const theme = decodeStylePackage(built.content);
    assert.equal(theme.id, `lode.${name}`);
    assert.equal(theme.modes.length, 2);
    assert.match(theme.css, /data-lode-part/);
    assert.match(built.sha256, /^[0-9a-f]{64}$/);
    const controls = styleSettingsSource('theme', theme);
    assert.equal(controls.groups[0].settings.length, 2);
    assert.equal(controls.invalid, false);
  }
});

test('stylesheet controls validate metadata, saved overrides, and presets before emitting CSS', () => {
  const metadata = (title, settings) => `/* @lode-settings\n${JSON.stringify({ title, settings })}\n*/`;
  const css = `a { content: '/* @lode-settings {} */'; }\n/* @lode-settings broken JSON */\n` + metadata('Controls', [
    { type: 'text', id: 'font', label: 'Font', property: '--style-test-font', default: '"Times New Roman", serif' },
    { type: 'color', id: 'tint', label: 'Tint', property: '--style-test-tint', default: { dark: '#112233', light: '#ffffff80' } },
    { type: 'range', id: 'width', label: 'Width', property: '--style-test-width', default: 20, min: 10, max: 30, step: 1, unit: 'px' },
    { type: 'toggle', id: 'marker', label: 'Marker', default: false, flag: 'test-marker' },
    { type: 'text', id: 'restricted', label: 'Reserved property', property: '--paper', default: 'red' },
    { type: 'select', id: 'unsafe', label: 'Unsafe choice', property: '--style-test-unsafe', default: 'red', options: [{ label: 'Unsafe', value: 'url(https://example.com/a)' }] },
    { type: 'text', id: 'font', label: 'Duplicate', property: '--style-test-duplicate', default: 'serif' },
  ]);
  const source = styleSettingsSource('snippet', { id: 'test', name: 'Test', css });
  assert.equal(source.invalid, true);
  assert.deepEqual(source.groups.map((group) => group.settings.map(({ id }) => id)), [['font', 'tint', 'width', 'marker']]);
  const flags = new Set();
  assert.equal(styleOptionRules(source, { font: 'red; } body { display: none', 'tint.dark': '#556677', width: 11.5, marker: true }, 'dark', flags),
    ':root { --style-test-font: "Times New Roman", serif; --style-test-tint: #556677; --style-test-width: 20px; }');
  assert.deepEqual([...flags], ['test-marker']);
  const preset = encodeStylePreset(source, { 'tint.light': '#11223380', width: 23, marker: true });
  assert.deepEqual(decodeStylePreset(source, preset), { 'tint.light': '#11223380', width: 23, marker: true });
  assert.throws(() => decodeStylePreset(source, preset.replace('"width": 23', '"width": 31')), /invalid value for Width/);
  assert.deepEqual(normalizeTheme({ styleSettings: { [source.key]: { ...JSON.parse(preset).values, ignored: {} } } }).styleSettings[source.key], JSON.parse(preset).values);
});

test('offline asset packaging preserves embedded URLs and bounds reads to the source folder', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lode-theme-'));
  try {
    await writeFile(join(root, 'manifest.json'), JSON.stringify({ id: 'test.assets', name: 'Assets', author: 'Test', description: 'Test assets', version: '1.0.0', modes: ['dark'] }));
    await writeFile(join(root, 'mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"/>');
    const path = join(root, 'theme.css');
    await writeFile(path, `:root { --icon: url(mark.svg); --icon2: image-set('mark.svg' 1x); }`);
    const { css } = decodeStylePackage((await buildTheme(root)).content);
    assert.equal(css.match(/data:image\/svg\+xml;base64,/g).length, 2);
    await writeFile(path, `a { background: url('https://example.com/remote.png'); }`);
    await assert.rejects(buildTheme(root), /relative to the theme folder/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('unsafe and malformed stylesheet inputs fail before a theme replaces the current one', () => {
  for (const css of [
    '@import "https://example.com";', '@\\69mport "https://example.com";',
    'a { background: url(https://example.com/a); }', 'a { background: image-set("https://example.com" 1x); }',
    'a { color: red; }} b { color: blue; }', 'a { background: url("data:text/html;base64,AAAA"); }',
  ]) assert.throws(() => validateThemeCss(css), undefined, css);
  assert.doesNotThrow(() => validateThemeCss('@media (min-width: 600px) { a { content: "url(ignored)"; filter: url(#effect); } }'));
  assert.throws(() => decodeStylePackage(JSON.stringify({ format: 1, manifest: {}, css: '' })), /theme ID/);
});

test('updates keep a rollback release and preserve palette and typography overrides by identity', async () => {
  const original = decodeStylePackage((await buildTheme('templates/themes/folio')).content);
  const old = { theme: original, origin: { repository: 'lode/catalog', source: 'lode/folio', sha256: 'one' } };
  const next = { theme: { ...original, version: '1.1.0' }, origin: { ...old.origin, sha256: 'two' } };
  let library = installStyle(emptyLibrary, old);
  library = installStyle(library, next);
  assert.deepEqual(library.installed[0], { current: next, previous: old });
  assert.throws(() => installStyle(library, { ...next, origin: { ...next.origin, source: 'someone/else' } }), /another source/);
  const theme = normalizeTheme({ styles: { dark: original.id }, colors: { dark: { accent: '#bca8ee' } } });
  const customized = setAppearanceTypography(setPaletteOverrides(theme, { accent: '#123456' }), { bodySize: 20, smartDashes: false });
  assert.equal(colorValue(customized, 'accent'), '#123456');
  assert.equal(customized.styleTypography[original.id].bodySize, 20);
  assert.equal(customized.styleTypography[original.id].smartDashes, undefined);
  const defaults = { colors: { accent: '#445566' } };
  assert.equal(colorValue(setPaletteOverrides(customized, {}), 'accent', 'dark', defaults), '#445566');
  assert.equal(colorValue(selectThemeFamily(customized, 'classic'), 'accent'), '#bca8ee');
});

test('every built-in palette has exactly one family and a companion of the opposite mode', () => {
  const paired = [];
  for (const [family, { dark, light }] of Object.entries(themeFamilies)) {
    if (family === 'classic') continue; // The defaults have no stored preset IDs.
    assert.equal(themePresets[dark]?.mode, 'dark', family);
    assert.equal(themePresets[light]?.mode, 'light', family);
    paired.push(dark, light);
  }
  assert.deepEqual(paired.sort(), Object.keys(themePresets).sort());
});

test('theme layout suggestions preserve writing controls and select a suitable workspace', () => {
  const layouts = new Map(layoutPresets.map((preset) => [preset.name, preset]));
  for (const [family, recommendation] of Object.entries(themeFamilyLayouts)) {
    for (const name of typeof recommendation === 'string' ? [recommendation] : Object.values(recommendation)) {
      assert.ok(layouts.has(name), family);
    }
  }
  const defaults = normalizeLayout(null);
  assert.equal(defaults.lineNumbers, false);
  assert.equal(defaults.foldArrows, false);
  const current = normalizeLayout({ lineNumbers: true, foldArrows: true, statusBar: 'detailed' });
  for (const preset of layouts.values()) {
    assert.equal(layoutWithPreset(defaults, preset).lineNumbers, false, preset.name);
    assert.equal(layoutWithPreset(current, preset).lineNumbers, true, preset.name);
    assert.equal(layoutWithPreset(defaults, preset).foldArrows, false, preset.name);
    assert.equal(layoutWithPreset(current, preset).foldArrows, true, preset.name);
  }
  const folio = layoutWithPreset(current, layouts.get(themeFamilyLayouts.folio));
  assert.equal(folio.panels.explorer.visible, true);
  assert.equal(folio.panels.details.visible, false);
  assert.equal(folio.readingWidth, 'narrow');
  assert.equal(folio.editorWidth, 'narrow');
  assert.equal(folio.toolRail, 'hidden');
  assert.equal(folio.statusBar, 'detailed');
  const switchyard = layoutWithPreset({ ...defaults, statusBar: 'detailed' }, layouts.get(themeFamilyLayouts.switchyard));
  assert.equal(switchyard.view, 'source');
  assert.equal(switchyard.editorWidth, 'full');
  assert.equal(switchyard.panels.details.autoHide, true);
  assert.equal(switchyard.formattingToolbar, 'hidden');
  assert.equal(switchyard.statusBar, 'detailed');
  const terminal = layoutWithPreset(current, layouts.get(themeFamilyLayouts.terminal));
  assert.equal(terminal.view, 'source');
  assert.equal(terminal.statusBar, 'detailed');
  const blueprint = layoutWithPreset(current, layouts.get(themeFamilyLayouts.blueprint));
  assert.equal(blueprint.view, 'split');
  assert.equal(blueprint.panels.explorer.visible, true);
  assert.equal(blueprint.panels.details.visible, false);
  const newsprint = layoutWithPreset(current, layouts.get(themeFamilyLayouts.newsprint));
  assert.equal(newsprint.view, 'read');
  assert.equal(newsprint.readingWidth, 'narrow');
  const fieldNotes = layoutWithPreset(current, layouts.get(themeFamilyLayouts['lode-green']));
  assert.equal(fieldNotes.explorerTab, 'tags');
  assert.equal(fieldNotes.panels.explorer.visible, true);
  assert.equal(fieldNotes.panels.details.visible, false);
  const nocturne = layoutWithPreset(current, layouts.get(themeFamilyLayouts.nocturne));
  assert.equal(nocturne.panels.explorer.visible, false);
  assert.equal(nocturne.panels.details.visible, false);
});

test('Balanced restores the standard writing width after Workbench', () => {
  const workbench = layoutPresets.find((preset) => preset.name === 'Workbench');
  const balanced = layoutPresets.find((preset) => preset.name === 'Balanced');
  const fullWidth = layoutWithPreset(normalizeLayout(null), workbench);
  assert.equal(fullWidth.editorWidth, 'full');

  const restored = layoutWithPreset(fullWidth, balanced);
  assert.equal(restored.view, 'live');
  assert.equal(restored.readingWidth, 'standard');
  assert.equal(restored.editorWidth, 'default');
});

test('editor gutter spacing supports zero, persists presets, and leaves defaults untouched', () => {
  assert.equal(workspaceStyleRules({}), '');
  for (const size of [0, 12]) {
    const values = { 'editor-text-inset': size, 'line-number-gap': size, 'fold-gutter-width': size };
    const theme = normalizeTheme({ workspaceStyle: values, workspaceStylePresets: [{ id: 'compact', name: 'Compact', values }] });
    assert.deepEqual(theme.workspaceStyle, values);
    assert.deepEqual(theme.workspaceStylePresets[0].values, values);
    const css = workspaceStyleRules(theme.workspaceStyle);
    for (const id of Object.keys(values)) assert.ok(css.includes(`--style-workspace-${id}: ${size}px;`));
    assert.match(css, /margin-inline-start: 0; padding-inline-start: var\(--style-workspace-editor-text-inset\)/);
    assert.match(css, /\.cm-foldGutter \{ inline-size: var\(--style-workspace-fold-gutter-width\); overflow: hidden;/);
  }
  assert.deepEqual(normalizeWorkspaceStyle({ 'editor-text-inset': -1, 'line-number-gap': 33, 'fold-gutter-width': 49 }), {});
});

test('Blueprint and Newsprint styling controls round-trip valid overrides', () => {
  const values = { 'blueprint-grid-size': 0, 'newsprint-lead-size': 1.25 };
  const theme = normalizeTheme({ workspaceStyle: values, workspaceStylePresets: [{ id: 'print', name: 'Print', values }] });
  assert.deepEqual(theme.workspaceStylePresets[0].values, values);
  assert.match(workspaceStyleRules(theme.workspaceStyle), /--style-workspace-blueprint-grid-size: 0px;/);
  assert.match(workspaceStyleRules(theme.workspaceStyle), /--style-workspace-newsprint-lead-size: 1\.25;/);
  assert.deepEqual(normalizeWorkspaceStyle({ 'blueprint-grid-size': -1, 'newsprint-lead-size': 1.23 }), {});
});

test('Nocturne and Lode Green allow zero and nonzero color treatments', () => {
  const values = { 'nocturne-glow': 0, 'lode-green-page-tint': 18 };
  assert.deepEqual(normalizeWorkspaceStyle(values), values);
  assert.match(workspaceStyleRules(values), /--style-workspace-nocturne-glow: 0%;/);
  assert.match(workspaceStyleRules(values), /--style-workspace-lode-green-page-tint: 18%;/);
  assert.deepEqual(normalizeWorkspaceStyle({ 'nocturne-glow': 41, 'lode-green-page-tint': -1 }), {});
});

test('Nord and Dracula preserve flat dividers and shadow settings', () => {
  const values = { 'nord-divider-strength': 0, 'dracula-shadow-strength': 35 };
  assert.deepEqual(normalizeWorkspaceStyle(values), values);
  assert.match(workspaceStyleRules(values), /--style-workspace-nord-divider-strength: 0%;/);
  assert.match(workspaceStyleRules(values), /--style-workspace-dracula-shadow-strength: 35%;/);
  assert.deepEqual(normalizeWorkspaceStyle({ 'nord-divider-strength': 105, 'dracula-shadow-strength': 81 }), {});
  assert.equal(themeFamilyLayouts.nord, 'Balanced');
  assert.equal(themeFamilyLayouts.dracula, 'Focus');
});

test('Tokyo Night and Catppuccin preserve lighting and warmth overrides', () => {
  const values = { 'tokyo-neon-strength': 0, 'catppuccin-page-warmth': 45 };
  const theme = normalizeTheme({ workspaceStyle: values, workspaceStylePresets: [{ id: 'evening', name: 'Evening', values }] });
  assert.deepEqual(theme.workspaceStylePresets[0].values, values);
  assert.match(workspaceStyleRules(theme.workspaceStyle), /--style-workspace-tokyo-neon-strength: 0%;/);
  assert.match(workspaceStyleRules(theme.workspaceStyle), /--style-workspace-catppuccin-page-warmth: 45%;/);
  assert.deepEqual(normalizeWorkspaceStyle({ 'tokyo-neon-strength': -1, 'catppuccin-page-warmth': 61 }), {});
});

test('Solarized Dark and Rosé Pine preserve sidebar contrast and blush overrides', () => {
  const values = { 'solarized-dark-sidebar-contrast': 0, 'rose-pine-blush': 25 };
  assert.deepEqual(normalizeWorkspaceStyle(values), values);
  assert.match(workspaceStyleRules(values), /--style-workspace-solarized-dark-sidebar-contrast: 0%;/);
  assert.match(workspaceStyleRules(values), /--style-workspace-rose-pine-blush: 25%;/);
  assert.deepEqual(normalizeWorkspaceStyle({ 'solarized-dark-sidebar-contrast': 105, 'rose-pine-blush': 36 }), {});
  assert.equal(themePresets['solarized-dark'].colors.paper, '#002b36');
  assert.equal(themePresets['solarized-dark'].colors.sidebar, '#073642');
});

test('retired Cloud Blue and Mint Green selections open Strawberry Milk in the same mode', () => {
  for (const [dark, light] of [['cloud-blue-dark', 'cloud-blue'], ['mint-green-dark', 'mint-green']]) {
    const theme = normalizeTheme({
      mode: 'light',
      presets: { dark, light },
      presetColors: { [dark]: { accent: '#c4b6ec' }, [light]: { accent: '#944163' } },
      workspaceStyle: { 'note-size': 19 },
    });
    assert.equal(theme.mode, 'light');
    assert.deepEqual(theme.presets, themeFamilies['strawberry-milk']);
    assert.equal(colorValue(theme, 'accent', 'dark'), '#c4b6ec');
    assert.equal(colorValue(theme, 'accent', 'light'), '#944163');
    assert.deepEqual(theme.workspaceStyle, { 'note-size': 19 });
    assert.deepEqual(normalizeTheme(theme), theme);
  }
  const existing = normalizeTheme({
    presets: { dark: 'cloud-blue-dark', light: 'mint-green-dark' },
    presetColors: { 'cloud-blue-dark': { accent: '#c4b6ec' }, 'strawberry-milk-dark': { accent: '#f6a8ce' } },
  });
  assert.deepEqual(existing.presets, { dark: 'strawberry-milk-dark' });
  assert.equal(colorValue(existing, 'accent'), '#f6a8ce');
  assert.equal(Object.hasOwn(themeFamilies, 'cloud-blue'), false);
  assert.equal(Object.hasOwn(themeFamilies, 'mint-green'), false);
});

test('Gruvbox and Strawberry Milk preserve shadow and dot overrides', () => {
  const values = { 'gruvbox-shadow-offset': 6, 'strawberry-milk-dot-intensity': 0 };
  assert.deepEqual(normalizeWorkspaceStyle(values), values);
  assert.match(workspaceStyleRules(values), /--style-workspace-gruvbox-shadow-offset: 6px;/);
  assert.match(workspaceStyleRules(values), /--style-workspace-strawberry-milk-dot-intensity: 0%;/);
  assert.deepEqual(normalizeWorkspaceStyle({ 'gruvbox-shadow-offset': 11, 'strawberry-milk-dot-intensity': 36 }), {});
});

test('Switchyard and Folio preserve scanline and title styling overrides', () => {
  const values = { 'switchyard-scanline-strength': 0, 'folio-title-font': 'var(--lode-folio-typewriter-font)' };
  assert.deepEqual(normalizeWorkspaceStyle(values), values);
  assert.match(workspaceStyleRules(values), /--style-workspace-switchyard-scanline-strength: 0%;/);
  assert.match(workspaceStyleRules(values), /--style-workspace-folio-title-font: var\(--lode-folio-typewriter-font\);/);
  assert.deepEqual(normalizeWorkspaceStyle({ 'switchyard-scanline-strength': 36, 'folio-title-font': 'url(test)' }), {});
});

test('shared styles keep explicit flat shadows and instant drawers as valid overrides', () => {
  const values = { 'tab-indicator': 'inset 0 -2px var(--accent)', 'menu-shadow': 'none', 'drawer-duration': 0 };
  assert.deepEqual(normalizeWorkspaceStyle({ ...values, 'tab-radius': -1 }), values);
  assert.match(workspaceStyleRules(values), /--lode-menu-shadow: none; --lode-drawer-duration: 0ms;/);
  assert.match(workspaceStyleRules(values), /--lode-tab-indicator: inset 0 -2px var\(--accent\);/);
  assert.deepEqual(normalizeWorkspaceStyle({ 'menu-shadow': 'url(test)', 'drawer-duration': 401 }), {});
});

test('shared styles validate serialized values and preserve bundled theme choices', () => {
  const values = { accent: '#33aa66', 'page-finish': 'none', 'file-marker-width': 0, 'note-size': 20 };
  const theme = normalizeTheme({
    styles: { dark: 'lode.folio', light: 'lode.switchyard' },
    styleColors: { 'lode.folio': { dark: { paper: '#232323' } } },
    styleSettings: { 'theme:lode.folio': { 'shadow-blur': 35, 'page-finish': 'folio-flat-page' } },
    workspaceStyle: { ...values, 'note': 'invalid; color: red', 'toolbar-height': 2000 },
    workspaceStylePresets: [{ id: 'writing', name: 'Writing', values }, { id: 'writing', name: 'Duplicate', values }],
  });
  assert.deepEqual(theme.workspaceStyle, values);
  assert.deepEqual(theme.workspaceStylePresets, [{ id: 'writing', name: 'Writing', values }]);
  const migrated = migrateBundledThemes(theme, (id) => id === 'lode.switchyard');
  assert.deepEqual(migrated.presets, { dark: 'folio-dark' });
  assert.equal(migrated.styles.light, 'lode.switchyard');
  assert.equal(colorValue(migrated, 'paper'), '#232323');
  assert.deepEqual(migrated.workspaceStyle, { ...values, 'shadow-blur': 35 });
  assert.equal(migrateBundledThemes(migrated, () => true), migrated);
});
