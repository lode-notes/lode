import { formerBundledThemes, legacyDarkColors, themeFamilies, themeFamily, themePresetIds, themePresets } from './theme-presets';
import type { ThemeFamilyId, ThemePresetId } from './theme-presets';
import { StyleModule } from 'style-mod';
import { isStyleId } from './theme-manifest';
import { normalizeStyleSettings, styleOptionRules } from './style-settings';
import type { StyleSettingsSource, StyleValues } from './style-settings';
import { normalizeWorkspaceStyle, normalizeWorkspaceStylePresets, workspaceStyleRules } from './workspace-style';
import type { WorkspaceStylePreset } from './workspace-style';

export const palette = [
  { label: 'Surfaces', colors: [
    ['paper', 'Editor', '#1e1e1e', '#faf9f5'],
    ['sidebar', 'File explorer', '#252525', '#f2f0e9'],
    ['rail', 'Tool rail', '#212121', '#eeece4'],
    ['panel', 'Right panel', '#252525', '#f5f3ed'],
    ['chrome', 'Toolbar and status', '#252525', '#f2f0e9'],
    ['surface', 'Dialogs and menus', '#2b2b2b', '#faf9f5'],
    ['field', 'Input fields', '#202020', '#fffefa'],
    ['line', 'Borders', '#363636', '#dad7cc'],
  ] },
  { label: 'Text and accents', colors: [
    ['text', 'Text', '#dedede', '#342e25'],
    ['muted', 'Secondary text', '#a6a6a6', '#655e50'],
    ['accent', 'Accent', '#66b58a', '#52663c'],
    ['accent-ink', 'Text on accent', '#142119', '#fffefa'],
    ['highlight', 'Hover and active items', '#303030', '#e9ecdf'],
    ['selection', 'Text selection', '#424242', '#dfe7d2'],
    ['link', 'Links', '#90c7a7', '#52663c'],
    ['quote', 'Quotes and code background', '#262626', '#f0eee6'],
    ['code', 'Inline code', '#d4d4d4', '#765234'],
    ['warning', 'Warnings and broken links', '#e4ad7b', '#914e35'],
  ] },
  { label: 'Headings', colors: [
    ['h1', 'Heading 1', '#f0f0f0', '#302a21'],
    ['h2', 'Heading 2', '#e9e9e9', '#40372b'],
    ['h3', 'Heading 3', '#e2e2e2', '#4c4133'],
    ['h4', 'Heading 4', '#dadada', '#574b3a'],
    ['h5', 'Heading 5', '#cdcdcd', '#5f5343'],
    ['h6', 'Heading 6', '#bfbfbf', '#6b5e4e'],
  ] },
] as const;

type ColorEntry = (typeof palette)[number]['colors'][number];
export type ColorKey = ColorEntry[0];
export type ThemeMode = 'dark' | 'light';
export type AppearanceSection = 'colors' | 'typography' | 'styles' | 'themes';
type PaletteColors = Partial<Record<ColorKey, string>>;

export const systemUiFont = 'System UI';
export const primaryFont = 'Calibri';
const defaultInterfaceSize = 14;

export const fontFields = [
  ['interfaceFont', 'Interface font', '--font-ui', primaryFont],
  ['bodyFont', 'Note font', '--font-note', primaryFont],
  ['headingFont', 'Heading font', '--font-heading', ''],
  ['sourceFont', 'Code and source font', '--font-source', 'Monospace'],
] as const;

export const sizeFields = [
  ['interfaceSize', 'Interface size', '--ui-size', 12, 20, 1, defaultInterfaceSize, 'px'],
  ['bodySize', 'Note text size', '--reading-size', 12, 28, 1, 16, 'px'],
  ['sourceSize', 'Code and source size', '--source-size', 11, 24, 1, 13, 'px'],
  ['titleScale', 'Title size', '--title-scale', 110, 170, 5, 130, '%'],
  ['headingScale', 'Heading size', '--heading-scale', 75, 150, 5, 100, '%'],
  ['lineHeight', 'Note line height', '--note-leading', 1.35, 2.1, .05, 1.7, ''],
] as const;

export const typingOptions = [
  ['smartQuotes', 'Curly quotes and apostrophes', true],
  ['smartDashes', 'En and em dashes (-- and ---)', true],
  ['smartEllipses', 'Ellipses (...)', true],
  ['smartArrows', 'Arrows (-> and <-)', false],
] as const;

export type TypingPreferences = Partial<Record<(typeof typingOptions)[number][0], boolean>>;
export type Typography = Partial<Record<(typeof fontFields)[number][0], string> &
  Record<(typeof sizeFields)[number][0], number>> & TypingPreferences;

export type ThemePreferences = {
  mode: ThemeMode;
  colors: Record<ThemeMode, PaletteColors>;
  presets: Partial<Record<ThemeMode, ThemePresetId>>;
  presetColors: Partial<Record<ThemePresetId, PaletteColors>>;
  headings: Record<string, Record<string, string>>;
  typography: Typography;
  editorSideDividers: boolean;
  styles: Partial<Record<ThemeMode, string>>;
  styleColors: Record<string, Partial<Record<ThemeMode, PaletteColors>>>;
  styleTypography: Record<string, Typography>;
  styleSettings: Record<string, StyleValues>;
  workspaceStyle: StyleValues;
  workspaceStylePresets: WorkspaceStylePreset[];
};

export const themeStorageKey = 'lode.appearance.v1';
const colors = palette.flatMap<ColorEntry>(({ colors }) => colors);
export const styleTokens = new Set([...colors.map(([key]) => `--${key}`), ...fontFields.map(([, , key]) => key), ...sizeFields.map(([, , key]) => key)]);

function cleanFont(value: unknown) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200) : '';
}

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function paletteOverrides(theme: ThemePreferences, mode = theme.mode) {
  const id = theme.styles[mode];
  if (id) return theme.styleColors[id]?.[mode];
  const preset = theme.presets[mode];
  return preset ? theme.presetColors[preset] : theme.colors[mode];
}

export function setPaletteOverrides(theme: ThemePreferences, overrides: PaletteColors): ThemePreferences {
  const id = theme.styles[theme.mode];
  if (id) return { ...theme, styleColors: { ...theme.styleColors, [id]: { ...theme.styleColors[id], [theme.mode]: overrides } } };
  const preset = theme.presets[theme.mode];
  return preset ? { ...theme, presetColors: { ...theme.presetColors, [preset]: overrides } }
    : { ...theme, colors: { ...theme.colors, [theme.mode]: overrides } };
}

export function selectThemeFamily(theme: ThemePreferences, family: ThemeFamilyId): ThemePreferences {
  return { ...theme, styles: {}, presets: { ...themeFamilies[family] } };
}

export function switchThemeMode(theme: ThemePreferences, mode: ThemeMode, installed?: { id: string; modes: readonly ThemeMode[] }): ThemePreferences {
  if (mode === theme.mode) return theme;
  const selected = theme.styles[theme.mode];
  if (selected && installed?.id === selected) {
    return installed.modes.includes(mode) ? { ...theme, mode, styles: { ...theme.styles, [mode]: selected } } : { ...theme, mode };
  }
  return selectThemeFamily({ ...theme, mode }, themeFamily(theme.presets[theme.mode]));
}

export function builtInPreset(theme: ThemePreferences) {
  return theme.presets[theme.mode] ?? (theme.mode === 'dark' ? 'graphite' : 'paper');
}

export function migrateBundledThemes(theme: ThemePreferences, isInstalled: (id: string, mode: ThemeMode) => boolean) {
  let next = theme;
  for (const mode of ['dark', 'light'] as const) {
    const id = next.styles[mode];
    if (!id || !Object.hasOwn(formerBundledThemes, id) || isInstalled(id, mode)) continue;
    const family = formerBundledThemes[id as keyof typeof formerBundledThemes];
    const preset = themeFamilies[family][mode];
    const appearance = next.styleSettings['theme:' + id];
    const overrides = family === 'switchyard' ? {
      'file-marker-width': appearance?.['hide-file-marker'] === true ? 0 : appearance?.['file-marker-width'],
    } : {
      'shadow-blur': appearance?.['shadow-blur'],
      'page-finish': appearance?.['page-finish'] === 'folio-flat-page' ? 'none' : undefined,
    };
    next = {
      ...next,
      styles: { ...next.styles, [mode]: undefined },
      presets: { ...next.presets, [mode]: preset },
      presetColors: { ...next.presetColors, [preset]: { ...next.styleColors[id]?.[mode], ...next.presetColors[preset] } },
      workspaceStyle: mode === theme.mode ? { ...normalizeWorkspaceStyle(overrides), ...next.workspaceStyle } : next.workspaceStyle,
    };
  }
  return next;
}

export function colorValue(theme: ThemePreferences, key: ColorKey, mode = theme.mode, defaults?: ThemeDefaults) {
  const color = paletteOverrides(theme, mode)?.[key];
  if (isHexColor(color)) return color;
  return defaults?.colors[key] ?? baseColor(theme, key, mode, !!theme.styles[mode]);
}

function baseColor(theme: ThemePreferences, key: ColorKey, mode: ThemeMode, custom: boolean) {
  const preset = custom ? undefined : theme.presets[mode];
  if (preset) return themePresets[preset].colors[key];
  if (custom && mode === 'dark') return legacyDarkColors[key];
  const entry = colors.find(([name]) => name === key);
  return entry?.[mode === 'dark' ? 2 : 3] ?? '#000000';
}

const graphiteTypography: Typography = { interfaceFont: systemUiFont, bodySize: 16, lineHeight: 1.6, titleScale: 135 };

const builtInTypography: Partial<Record<ThemeFamilyId, Typography>> = {
  switchyard: { interfaceFont: 'Monospace', interfaceSize: 13, bodySize: 15, sourceSize: 14, headingScale: 85, titleScale: 115, lineHeight: 1.55 },
  folio: { bodyFont: 'Georgia', bodySize: 19, lineHeight: 1.75, titleScale: 125 },
  terminal: { interfaceFont: 'Monospace', interfaceSize: 13, bodySize: 14, sourceSize: 14, lineHeight: 1.6, headingScale: 85, titleScale: 115 },
  blueprint: { interfaceSize: 13, bodySize: 15, sourceSize: 14, lineHeight: 1.55, headingScale: 95, titleScale: 120 },
  newsprint: { bodyFont: 'Georgia', headingFont: 'Georgia', bodySize: 18, lineHeight: 1.65, titleScale: 155 },
  nocturne: { bodySize: 17, lineHeight: 1.85, titleScale: 150 },
  'lode-green': { bodyFont: 'Georgia', bodySize: 17, lineHeight: 1.75, titleScale: 140 },
  nord: graphiteTypography,
  dracula: { headingScale: 105, titleScale: 150 },
  tokyo: { interfaceFont: 'Segoe UI', bodySize: 17, sourceSize: 14, lineHeight: 1.7, titleScale: 135 },
  catppuccin: { bodySize: 17, lineHeight: 1.75, titleScale: 140 },
  solarized: { bodySize: 16, lineHeight: 1.65, titleScale: 120 },
  'rose-pine': { bodyFont: 'Georgia', bodySize: 18, lineHeight: 1.8, titleScale: 150 },
  gruvbox: { interfaceSize: 13, bodySize: 16, sourceSize: 14, lineHeight: 1.65, titleScale: 135 },
  'strawberry-milk': { interfaceFont: systemUiFont, bodySize: 17, lineHeight: 1.7, titleScale: 145 },
};

export function builtInTypographyDefaults(theme: ThemePreferences) {
  const preset = builtInPreset(theme);
  if (preset === 'graphite') return graphiteTypography;
  if (preset === 'catppuccin-mocha') return { ...builtInTypography.catppuccin, bodyFont: 'Georgia', bodySize: 18 };
  return builtInTypography[themeFamily(theme.presets[theme.mode])];
}

function typographyStyleId(theme: ThemePreferences) {
  return theme.styles[theme.mode] ?? Object.entries(formerBundledThemes)
    .find(([, family]) => family === themeFamily(theme.presets[theme.mode]))?.[0];
}

export function appearanceTypography(theme: ThemePreferences) {
  const id = typographyStyleId(theme);
  return id ? theme.styleTypography[id] ?? {} : theme.typography;
}

export function setAppearanceTypography(theme: ThemePreferences, typography: Typography): ThemePreferences {
  const id = typographyStyleId(theme);
  if (!id) return { ...theme, typography };
  const visual = { ...typography };
  for (const [key] of typingOptions) delete visual[key];
  return { ...theme, styleTypography: { ...theme.styleTypography, [id]: visual } };
}

function normalizeColors(saved?: PaletteColors): PaletteColors {
  const normalized: PaletteColors = {};
  for (const [key] of colors) {
    const value = saved?.[key];
    if (isHexColor(value)) normalized[key] = value;
  }
  return normalized;
}

function normalizeTypography(saved?: Typography, typing = true): Typography {
  const result: Typography = {};
  for (const [key] of fontFields) {
    const value = cleanFont(saved?.[key]);
    if (value) result[key] = value;
  }
  for (const [key, , , min, max] of sizeFields) {
    const value = saved?.[key];
    if (typeof value === 'number' && value >= min && value <= max) result[key] = value;
  }
  if (typing) for (const [key] of typingOptions) {
    const value = saved?.[key];
    if (typeof value === 'boolean') result[key] = value;
  }
  return result;
}

const retiredPresets = {
  dark: ['cloud-blue-dark', 'mint-green-dark'],
  light: ['cloud-blue', 'mint-green'],
} satisfies Record<ThemeMode, string[]>;

export function normalizeTheme(value: unknown): ThemePreferences {
  const saved = value as (Partial<Omit<ThemePreferences, 'presets' | 'presetColors'>> & {
    presets?: Partial<Record<ThemeMode, string>>;
    presetColors?: Record<string, PaletteColors | undefined>;
  }) | null;
  const theme: ThemePreferences = {
    mode: 'dark', colors: { dark: {}, light: {} }, presets: {}, presetColors: {}, headings: {}, typography: {},
    editorSideDividers: saved?.editorSideDividers === true,
    styles: {}, styleColors: {}, styleTypography: {}, styleSettings: normalizeStyleSettings(saved?.styleSettings),
    workspaceStyle: normalizeWorkspaceStyle(saved?.workspaceStyle), workspaceStylePresets: normalizeWorkspaceStylePresets(saved?.workspaceStylePresets),
  };
  if (!saved) return theme;
  if (saved.mode === 'light') theme.mode = 'light';
  for (const mode of ['dark', 'light'] as const) {
    theme.colors[mode] = normalizeColors(saved.colors?.[mode]);
    const selected = saved.presets?.[mode];
    const id = themePresetIds.find((preset) => preset === selected && themePresets[preset].mode === mode);
    if (id) theme.presets[mode] = id;
    else if (selected && retiredPresets[mode].includes(selected)) {
      const replacement = themeFamilies['strawberry-milk'][mode];
      theme.presets[mode] = replacement;
      if (saved.presetColors?.[replacement] === undefined) {
        const overrides = normalizeColors(saved.presetColors?.[selected]);
        if (Object.keys(overrides).length) theme.presetColors[replacement] = overrides;
      }
    }
    const style = saved.styles?.[mode];
    if (isStyleId(style)) theme.styles[mode] = style;
  }
  for (const id of themePresetIds) {
    const overrides = normalizeColors(saved.presetColors?.[id]);
    if (Object.keys(overrides).length) theme.presetColors[id] = overrides;
  }
  for (const [id, values] of Object.entries(saved.styleColors ?? {})) {
    if (isStyleId(id)) theme.styleColors[id] = { dark: normalizeColors(values?.dark), light: normalizeColors(values?.light) };
  }
  for (const [id, values] of Object.entries(saved.styleTypography ?? {})) {
    if (isStyleId(id)) theme.styleTypography[id] = normalizeTypography(values, false);
  }
  for (const [note, values] of Object.entries(saved.headings ?? {})) {
    if (!note.startsWith('[') || !values || typeof values !== 'object') continue;
    theme.headings[note] = Object.fromEntries(Object.entries(values).filter(([key, value]) => key.startsWith('[') && isHexColor(value)));
  }
  theme.typography = normalizeTypography(saved.typography);
  return theme;
}

export function loadTheme(): ThemePreferences {
  try { return normalizeTheme(JSON.parse(localStorage.getItem(themeStorageKey) ?? 'null')); }
  catch { return normalizeTheme(null); }
}

export const layerOrder = 'lode-editor, lode-app, lode-defaults, lode-theme, lode-theme-options, lode-personal, lode-snippets, lode-workspace-style';

export function initThemeLayers() {
  const order = document.createElement('style');
  order.textContent = `@layer ${layerOrder};`;
  document.head.prepend(order);
  // CodeMirror's generated stylesheet otherwise outranks all named layers.
  const rules = StyleModule.prototype.getRules;
  StyleModule.prototype.getRules = function () { return `@layer lode-editor {\n${rules.call(this)}\n}`; };
}

export type ThemeDefaults = { colors: PaletteColors; rawColors: PaletteColors; typography: Typography; rawSizes: Partial<Record<(typeof sizeFields)[number][0], string>> };
const slotNames = ['defaults', 'theme', 'theme-options', 'personal', 'snippets', 'snippet-options', 'workspace-style'] as const;
let slots: Record<(typeof slotNames)[number], HTMLStyleElement> | undefined;
let renderedSnippets: readonly StyleSettingsSource[] | undefined;
let cached: { key: string; value: ThemeDefaults } | undefined;

function setStyle(style: HTMLStyleElement, css: string) {
  if (style.textContent !== css) style.textContent = css;
}

function tokenRules(style: HTMLStyleElement, layer: string, values: Map<string, string>) {
  // Use CSSOM for user-entered font family names rather than interpolating a stylesheet.
  const sheet = style.sheet!;
  if (!sheet.cssRules.length) sheet.insertRule(`@layer ${layer} { :root {} }`);
  const rule = (sheet.cssRules[0] as CSSGroupingRule).cssRules[0] as CSSStyleRule;
  for (const token of styleTokens) {
    const value = values.get(token);
    if (value !== undefined) rule.style.setProperty(token, value);
    else rule.style.removeProperty(token);
  }
}

function readDefaults(theme: ThemePreferences): ThemeDefaults {
  const probe = document.createElement('span');
  probe.hidden = true;
  document.body.append(probe);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const style = getComputedStyle(document.documentElement);
  const result: ThemeDefaults = { colors: {}, rawColors: {}, typography: {}, rawSizes: {} };
  for (const [key] of colors) {
    const raw = style.getPropertyValue(`--${key}`).trim();
    if (raw) result.rawColors[key] = raw;
    if (isHexColor(raw)) result.colors[key] = raw;
    else if (ctx && CSS.supports('color', raw)) {
      probe.style.color = raw;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = getComputedStyle(probe).color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      if (a) result.colors[key] = '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');
    }
    result.colors[key] ??= baseColor(theme, key, theme.mode, true);
  }
  for (const [key, , token] of fontFields) {
    const value = style.getPropertyValue(token).trim();
    if (value) result.typography[key] = value;
  }
  for (const [key, , token, , , , , unit] of sizeFields) {
    const raw = style.getPropertyValue(token).trim();
    if (raw) result.rawSizes[key] = raw;
    if (/^(?:\d+\.?\d*|\.\d+)(?:px)?$/.test(raw) && (unit === 'px') === raw.endsWith('px')) {
      result.typography[key] = Number.parseFloat(raw) * (unit === '%' ? 100 : 1);
    }
  }
  probe.remove();
  return result;
}

export function applyTheme(theme: ThemePreferences, active?: StyleSettingsSource, snippets: readonly StyleSettingsSource[] = [], viewport?: number) {
  slots ??= Object.fromEntries(slotNames.map((key) => {
    const style = document.createElement('style');
    style.dataset.lodeStylesheet = key;
    document.head.append(style);
    return [key, style];
  })) as NonNullable<typeof slots>;
  const root = document.documentElement;
  root.dataset.theme = theme.mode;
  if (active) {
    root.dataset.lodeTheme = active.id;
    delete root.dataset.lodePreset;
    delete root.dataset.lodeFamily;
  } else {
    delete root.dataset.lodeTheme;
    root.dataset.lodePreset = builtInPreset(theme);
    root.dataset.lodeFamily = themeFamily(theme.presets[theme.mode]);
  }
  const defaults = new Map<string, string>(colors.map(([key]) => [`--${key}`, baseColor(theme, key, theme.mode, !!active)]));
  const personal = new Map<string, string>();
  const effective = active ? { ...theme, styles: { ...theme.styles, [theme.mode]: active.id } }
    : { ...theme, styles: {} };
  const typography = appearanceTypography(effective);
  const builtIn = active ? undefined : builtInTypographyDefaults(theme);
  for (const [key, value] of Object.entries(paletteOverrides(effective) ?? {})) {
    if (isHexColor(value)) personal.set(`--${key}`, value);
  }
  for (const [key, , variable] of fontFields) {
    const fallback = builtIn?.[key];
    if (fallback === systemUiFont) defaults.set(variable, 'system-ui');
    else if (fallback === 'Monospace') defaults.set(variable, 'var(--mono)');
    else if (fallback) defaults.set(variable, `"${fallback}", ${fallback === 'Georgia' ? 'serif' : 'system-ui'}`);
    const font = cleanFont(typography[key]);
    if (!font) continue;
    if (/^system[ -]ui$/i.test(font)) personal.set(variable, 'system-ui');
    else if (font.toLowerCase() === primaryFont.toLowerCase()) personal.set(variable, `${primaryFont}, system-ui`);
    else personal.set(variable, `"${font.replace(/["\\]/g, '\\$&')}"`);
  }
  for (const [key, , variable, min, max, , fallback, unit] of sizeFields) {
    const base = builtIn?.[key] ?? fallback;
    defaults.set(variable, unit === '%' ? String(base / 100) : `${base}${unit}`);
    const value = typography[key];
    if (value !== undefined) {
      const size = Math.min(max, Math.max(min, value));
      personal.set(variable, unit === '%' ? String(size / 100) : `${size}${unit}`);
    }
  }
  tokenRules(slots.defaults, 'lode-defaults', defaults);
  setStyle(slots.theme, active?.css ? `@layer lode-theme {\n${active.css}\n}` : '');
  const flags = new Set<string>();
  const themeOptions = active ? styleOptionRules(active, theme.styleSettings[active.key] ?? {}, theme.mode, flags) : '';
  setStyle(slots['theme-options'], themeOptions && `@layer lode-theme-options { ${themeOptions} }`);
  const themeFlags = [...flags].join(' ');
  const key = active && `${theme.mode}\0${viewport}\0${active.id}\0${active.css}\0${themeOptions}\0${themeFlags}`;
  if (key && cached?.key !== key) {
    if (themeFlags) root.dataset.lodeStyle = themeFlags;
    else delete root.dataset.lodeStyle;
    slots.personal.disabled = slots.snippets.disabled = slots['snippet-options'].disabled = slots['workspace-style'].disabled = true;
    try { cached = { key, value: readDefaults(theme) }; }
    finally { slots.personal.disabled = slots.snippets.disabled = slots['snippet-options'].disabled = slots['workspace-style'].disabled = false; }
  }
  tokenRules(slots.personal, 'lode-personal', personal);
  // Give each snippet its own sublayer so reordering wins over specificity, and
  // keep its controls above its authored CSS and below later snippets.
  if (renderedSnippets !== snippets) {
    setStyle(slots.snippets, snippets.length ? `@layer lode-snippets {\n${snippets.map(({ css }, i) =>
      `@layer snippet-${i} {\n@layer authored {\n${css}\n}\n}`).join('\n')}\n}` : '');
    renderedSnippets = snippets;
  }
  const snippetOptions = snippets.map((source, i) => {
    const rule = styleOptionRules(source, theme.styleSettings[source.key] ?? {}, theme.mode, flags);
    return rule && `@layer snippet-${i} { ${rule} }`;
  }).filter(Boolean).join('\n');
  setStyle(slots['snippet-options'], snippetOptions && `@layer lode-snippets {\n${snippetOptions}\n}`);
  const shared = workspaceStyleRules(theme.workspaceStyle);
  setStyle(slots['workspace-style'], shared && `@layer lode-workspace-style { ${shared} }`);
  if (flags.size) root.dataset.lodeStyle = [...flags].join(' ');
  else delete root.dataset.lodeStyle;
  const result = key && cached?.key === key ? cached.value : undefined;
  const interfaceSize = Number.parseFloat(getComputedStyle(root).fontSize) || defaultInterfaceSize;
  const interfaceScale = interfaceSize / defaultInterfaceSize;
  root.style.setProperty('--lode-interface-scale', String(interfaceScale));
  const paper = theme.workspaceStyle.paper;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', isHexColor(paper) ? paper : colorValue(effective, 'paper', theme.mode, result));
  return { defaults: result, interfaceScale };
}

export function saveTheme(theme: ThemePreferences) {
  try { localStorage.setItem(themeStorageKey, JSON.stringify(theme)); }
  catch { /* Allow appearance changes for the current session. */ }
}

export function headingColorKey(level: number) {
  return `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
}
