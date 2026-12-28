import { normalizePanelButtons, type PanelButtons } from './panel-buttons';

export type Panel = 'explorer' | 'details';
export type Side = 'left' | 'right';
export type NoteView = 'live' | 'source' | 'split' | 'read';
export type SplitDirection = 'columns' | 'rows';
export type ReadingWidth = 'narrow' | 'standard' | 'wide';
export type EditorWidth = keyof typeof editorWidths;
export type StatusBarMode = 'off' | 'simple' | 'detailed';
export const writingStatLabels = { readingTime: 'Reading time', characters: 'Characters', lines: 'Lines', sentences: 'Sentences' } as const;
export type WritingStat = keyof typeof writingStatLabels;
export const writingStats = Object.keys(writingStatLabels) as WritingStat[];
export const writingFocusModes = ['off', 'sentence', 'paragraph'] as const;
export type WritingFocus = typeof writingFocusModes[number];
export interface WritingContext {
  linesAbove: number;
  linesBelow: number;
  fadeLines: number;
}
const visibilityModes = ['shown', 'auto', 'hidden'] as const;
export type Visibility = typeof visibilityModes[number];
export const visibilityLabels: Record<Visibility, string> = { shown: 'Show', auto: 'Auto-hide', hidden: 'Hide' };
export type PaneSidebars = Partial<Record<Side, Visibility>>;
export const explorerTabs = ['files', 'search', 'bookmarks', 'tags'] as const;
export const detailsTabs = ['outline', 'backlinks', 'outgoing', 'relationships', 'attachments', 'lookup', 'calendar'] as const;

interface Dock {
  visible: boolean;
  autoHide: boolean;
  side: Side;
  width: number;
}

export interface Layout {
  panels: Record<Panel, Dock>;
  view: NoteView;
  splitDirection: SplitDirection;
  noteSplitDirection: SplitDirection | 'auto';
  splitShare: number;
  readingWidth: ReadingWidth;
  editorWidth: EditorWidth;
  statusBar: StatusBarMode;
  statusBarAutoHide: boolean;
  statusWritingStats: WritingStat[];
  outlineWordCounts: boolean;
  lineNumbers: boolean;
  foldArrows: boolean;
  typewriter: boolean;
  writingFocus: WritingFocus;
  writingContext: WritingContext;
  toolRail: Visibility;
  formattingToolbar: Visibility;
  panelButtons: PanelButtons;
  explorerTab: typeof explorerTabs[number];
  detailsTab: typeof detailsTabs[number];
  hiddenDetailsTabs: Layout['detailsTab'][];
}

export const panelNames: Record<Panel, string> = { explorer: 'Project sidebar', details: 'Note sidebar' };
export const sideLimits = { min: 178, max: 420 };
export const splitLimits = { min: 25, max: 75 };
export const writingContextLimits = { min: 0, max: 100 };

const base: Layout = {
  panels: { explorer: { visible: true, autoHide: false, side: 'left', width: 235 }, details: { visible: true, autoHide: false, side: 'right', width: 260 } },
  view: 'live', splitDirection: 'columns', noteSplitDirection: 'auto', splitShare: 50, readingWidth: 'standard', editorWidth: 'default',
  statusBar: 'simple', statusBarAutoHide: false, statusWritingStats: writingStats, outlineWordCounts: false,
  lineNumbers: false, foldArrows: false, typewriter: false, writingFocus: 'off',
  writingContext: { linesAbove: 3, linesBelow: 3, fadeLines: 3 },
  toolRail: 'shown', formattingToolbar: 'shown', explorerTab: 'files', detailsTab: 'outline',
  hiddenDetailsTabs: [],
  panelButtons: { hidden: [], custom: [] },
};

export const noteViews = ['live', 'source', 'split', 'read'] as const;
export const readingWidths = { narrow: '620px', standard: '790px', wide: '1160px' };
export const editorWidths = { default: undefined, ...readingWidths, full: '100%' };
const editorWidthOptions = Object.keys(editorWidths) as EditorWidth[];

type PresetOptions = Omit<Partial<Layout>, 'panels'> & { explorer?: Partial<Dock>; details?: Partial<Dock> };
type PresetOverrides = Partial<Pick<Layout, 'editorWidth' | 'formattingToolbar' | 'toolRail'>>;

function preset<Name extends string>(name: Name, description: string,
  { explorer, details, ...settings }: PresetOptions = {}, overrides?: PresetOverrides) {
  return { name, description, overrides, layout: {
    ...base, ...settings,
    panels: { explorer: { ...base.panels.explorer, ...explorer }, details: { ...base.panels.details, ...details } },
  } };
}

export const layoutPresets = [
  preset('Balanced', 'Files left, outline right', {}, { editorWidth: base.editorWidth, toolRail: base.toolRail }),
  preset('Focus', 'Just the editor', { explorer: { visible: false }, details: { visible: false }, readingWidth: 'narrow' }),
  preset('Browse', 'Wide project sidebar', { explorer: { width: 310 }, details: { visible: false } }),
  preset('Read', 'Reading view with outline', { view: 'read', explorer: { visible: false }, readingWidth: 'narrow' }),
  preset('Compare', 'Source beside preview', { view: 'split', explorer: { visible: false }, details: { visible: false }, readingWidth: 'wide' }),
  preset('Stacked', 'Source above preview', { view: 'split', splitDirection: 'rows', splitShare: 45, details: { visible: false } }),
  preset('Left dock', 'Both sidebars on the left', { details: { side: 'left' } }),
  preset('Right dock', 'Both sidebars on the right', { explorer: { side: 'right' } }),
  preset('Reference', 'Bookmarks and backlinks', { explorerTab: 'bookmarks', detailsTab: 'backlinks' }),
  preset('Writing', 'One project sidebar and a narrow page', { explorer: { width: 218 }, details: { visible: false }, readingWidth: 'narrow' }),
  preset('Terminal', 'Source editor and a compact file sidebar', { explorer: { width: 200 }, details: { visible: false }, view: 'source' }),
  preset('Drafting', 'Markdown source and preview beside project files', { explorer: { width: 210 }, details: { visible: false }, view: 'split', splitShare: 48 }),
  preset('Field notes', 'One sidebar with tags and a narrow journal page', { explorer: { width: 248 }, details: { visible: false }, explorerTab: 'tags', readingWidth: 'narrow' }),
  preset('Workbench', 'Source editor with files and an auto-hide outline',
    { view: 'source', explorer: { width: 224 }, details: { autoHide: true, width: 228 } },
    { editorWidth: 'full', formattingToolbar: 'hidden' }),
  preset('Manuscript', 'A narrow writing page and one project sidebar',
    { explorer: { width: 204 }, details: { visible: false }, readingWidth: 'narrow' },
    { editorWidth: 'narrow', formattingToolbar: 'auto', toolRail: 'hidden' }),
];

export type LayoutPreset = (typeof layoutPresets)[number];
export type LayoutPresetName = LayoutPreset['name'];

export function layoutWithPreset(current: Layout, { layout: preset, overrides }: LayoutPreset): Layout {
  return { ...preset, noteSplitDirection: current.noteSplitDirection, editorWidth: current.editorWidth,
    statusBar: current.statusBar, statusBarAutoHide: current.statusBarAutoHide, statusWritingStats: current.statusWritingStats,
    outlineWordCounts: current.outlineWordCounts, lineNumbers: current.lineNumbers, foldArrows: current.foldArrows, typewriter: current.typewriter,
    writingFocus: current.writingFocus, writingContext: current.writingContext, toolRail: current.toolRail, formattingToolbar: current.formattingToolbar,
    panelButtons: current.panelButtons, hiddenDetailsTabs: current.hiddenDetailsTabs, ...overrides };
}

export function dockOrder(panels: Layout['panels']): (Panel | 'document')[] {
  const visible = (['explorer', 'details'] as const).filter((id) => panels[id].visible && !panels[id].autoHide);
  return [...visible.filter((id) => panels[id].side === 'left'), 'document', ...visible.reverse().filter((id) => panels[id].side === 'right')];
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function dockWidths(panels: Layout['panels'], viewportWidth: number, railWidth = 56) {
  const visible = (['explorer', 'details'] as const).filter((id) => panels[id].visible && !panels[id].autoHide);
  const minWidth = visible.length * sideLimits.min;
  const extras = visible.reduce((sum, id) => sum + panels[id].width - sideLimits.min, 0);
  const budget = Math.max(0, viewportWidth - railWidth - 364 - minWidth);
  const scale = extras ? Math.min(1, budget / extras) : 1;
  return {
    explorer: Math.floor(sideLimits.min + (panels.explorer.width - sideLimits.min) * scale),
    details: Math.floor(sideLimits.min + (panels.details.width - sideLimits.min) * scale),
  };
}

export const layoutStorageKey = 'lode.layout.v1';

function choice<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && options.includes(value as T) ? value as T : fallback;
}

export function normalizePaneSidebars(value: unknown): PaneSidebars | undefined {
  if (!value || typeof value !== 'object') return;
  const { left, right } = value as PaneSidebars;
  const valid: PaneSidebars = {};
  if (left && visibilityModes.includes(left)) valid.left = left;
  if (right && visibilityModes.includes(right)) valid.right = right;
  if (valid.left || valid.right) return valid;
}

function bounded(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback;
}

function dock(value: Partial<Dock> | undefined, defaults: Dock): Dock {
  return {
    visible: typeof value?.visible === 'boolean' ? value.visible : defaults.visible,
    autoHide: typeof value?.autoHide === 'boolean' ? value.autoHide : defaults.autoHide,
    side: choice(value?.side, ['left', 'right'], defaults.side),
    width: bounded(value?.width, sideLimits.min, sideLimits.max, defaults.width),
  };
}

export function normalizeLayout(value: unknown): Layout {
  const saved = value as (Partial<Omit<Layout, 'formattingToolbar'>> & { formattingToolbar?: unknown }) | null;
  const stats = saved?.statusWritingStats;
  const hiddenDetailsTabs = saved?.hiddenDetailsTabs;
  return {
    panels: { explorer: dock(saved?.panels?.explorer, base.panels.explorer), details: dock(saved?.panels?.details, base.panels.details) },
    view: choice(saved?.view, noteViews, base.view),
    splitDirection: choice(saved?.splitDirection, ['columns', 'rows'], base.splitDirection),
    noteSplitDirection: choice(saved?.noteSplitDirection, ['auto', 'columns', 'rows'], base.noteSplitDirection),
    splitShare: bounded(saved?.splitShare, splitLimits.min, splitLimits.max, base.splitShare),
    readingWidth: choice(saved?.readingWidth, ['narrow', 'standard', 'wide'], base.readingWidth),
    editorWidth: choice(saved?.editorWidth, editorWidthOptions, base.editorWidth),
    statusBar: choice(saved?.statusBar, ['off', 'simple', 'detailed'], base.statusBar),
    statusBarAutoHide: saved?.statusBarAutoHide === true,
    statusWritingStats: Array.isArray(stats) ? writingStats.filter((stat) => stats.includes(stat)) : base.statusWritingStats,
    outlineWordCounts: saved?.outlineWordCounts === true,
    lineNumbers: typeof saved?.lineNumbers === 'boolean' ? saved.lineNumbers : base.lineNumbers,
    foldArrows: saved?.foldArrows === true,
    typewriter: saved?.typewriter === true,
    writingFocus: choice(saved?.writingFocus, writingFocusModes, base.writingFocus),
    writingContext: {
      linesAbove: bounded(saved?.writingContext?.linesAbove, writingContextLimits.min, writingContextLimits.max, base.writingContext.linesAbove),
      linesBelow: bounded(saved?.writingContext?.linesBelow, writingContextLimits.min, writingContextLimits.max, base.writingContext.linesBelow),
      fadeLines: bounded(saved?.writingContext?.fadeLines, writingContextLimits.min, writingContextLimits.max, base.writingContext.fadeLines),
    },
    toolRail: choice(saved?.toolRail, visibilityModes, base.toolRail),
    formattingToolbar: saved?.formattingToolbar === false ? 'hidden'
      : saved?.formattingToolbar === true ? 'shown' : choice(saved?.formattingToolbar, visibilityModes, base.formattingToolbar),
    panelButtons: normalizePanelButtons(saved?.panelButtons),
    explorerTab: choice(saved?.explorerTab, explorerTabs, base.explorerTab),
    detailsTab: choice(saved?.detailsTab, detailsTabs, base.detailsTab),
    hiddenDetailsTabs: Array.isArray(hiddenDetailsTabs) ? detailsTabs.filter((tab) => hiddenDetailsTabs.includes(tab)) : [],
  };
}

export function loadLayout(): Layout {
  try { return normalizeLayout(JSON.parse(localStorage.getItem(layoutStorageKey) ?? 'null')); }
  catch { return layoutPresets[0].layout; }
}

export function saveLayout(layout: Layout) {
  try { localStorage.setItem(layoutStorageKey, JSON.stringify(layout)); }
  catch { /* The layout still applies for this session. */ }
}
