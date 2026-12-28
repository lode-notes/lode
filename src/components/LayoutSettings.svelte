<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { clamp, dockOrder, layoutPresets, layoutWithPreset, normalizeLayout, sideLimits, splitLimits, writingContextLimits, writingFocusModes, writingStats } from '../lib/layout';
  import type { EditorWidth, Layout, LayoutPreset, NoteView, Panel, ReadingWidth, Side, SplitDirection, StatusBarMode, Visibility, WritingContext, WritingFocus, WritingStat } from '../lib/layout';

  let { layout, onchange, onpreset }: {
    layout: Layout;
    onchange: (layout: Layout) => void;
    onpreset: (preset: LayoutPreset) => void;
  } = $props();

  const docks = ['explorer', 'details'] as const;
  const viewOptions = $derived({ live: t('Live Preview'), source: t('Source'), split: t('Source and preview'), read: t('Read') });
  const panelNames = $derived({ explorer: t('Project sidebar'), details: t('Note sidebar') });
  const visibilityLabels = $derived({ shown: t('Show'), auto: t('Auto-hide'), hidden: t('Hide') });
  const writingStatLabels = $derived({ readingTime: t('Reading time'), characters: t('Characters'), lines: t('Lines'), sentences: t('Sentences') });
  const writingFocusLabels = $derived({ off: t('Off'), sentence: t('Sentence'), paragraph: t('Paragraph') });
  const presetLabels = $derived({
    "Balanced": { name: t("Balanced"), description: t("Files left, outline right") },
    "Focus": { name: t("Focus"), description: t("Just the editor") },
    "Browse": { name: t("Browse"), description: t("Wide project sidebar") },
    "Read": { name: t("Read"), description: t("Reading view with outline") },
    "Compare": { name: t("Compare"), description: t("Source beside preview") },
    "Stacked": { name: t("Stacked"), description: t("Source above preview") },
    "Left dock": { name: t("Left dock"), description: t("Both sidebars on the left") },
    "Right dock": { name: t("Right dock"), description: t("Both sidebars on the right") },
    "Reference": { name: t("Reference"), description: t("Bookmarks and backlinks") },
    "Writing": { name: t("Writing"), description: t("One project sidebar and a narrow page") },
    "Terminal": { name: t("Terminal"), description: t("Source editor and a compact file sidebar") },
    "Drafting": { name: t("Drafting"), description: t("Markdown source and preview beside project files") },
    "Field notes": { name: t("Field notes"), description: t("One sidebar with tags and a narrow journal page") },
    "Workbench": { name: t("Workbench"), description: t("Source editor with files and an auto-hide outline") },
    "Manuscript": { name: t("Manuscript"), description: t("A narrow writing page and one project sidebar") },
  } satisfies Record<LayoutPreset['name'], { name: string; description: string }>);
  const normalized = $derived(JSON.stringify(normalizeLayout(layout)));

  function changePanel(panel: Panel, update: Partial<Layout['panels'][Panel]>) {
    onchange({ ...layout, panels: { ...layout.panels, [panel]: { ...layout.panels[panel], ...update } } });
  }

  function changeContext(field: keyof WritingContext, input: HTMLInputElement) {
    const value = Number.isFinite(input.valueAsNumber)
      ? clamp(input.valueAsNumber, writingContextLimits.min, writingContextLimits.max)
      : layout.writingContext[field];
    input.value = String(value);
    onchange({ ...layout, writingContext: { ...layout.writingContext, [field]: value } });
  }

  function changeStat(stat: WritingStat, checked: boolean) {
    onchange({ ...layout, statusWritingStats: writingStats.filter((item) => item === stat ? checked : layout.statusWritingStats.includes(item)) });
  }
</script>

{#snippet visibilityControl(label: string, value: Visibility, update: (value: Visibility) => void)}
  <label>{label}<select {value} onchange={(event) => update(event.currentTarget.value as Visibility)}>
    {#each Object.entries(visibilityLabels) as [mode, name] (mode)}<option value={mode}>{name}</option>{/each}
  </select></label>
{/snippet}

{#snippet presetButtons(presets: readonly LayoutPreset[])}
  <div class="layout-presets">
    {#each presets as preset (preset.name)}
      <button class="layout-preset" aria-pressed={normalized === JSON.stringify(normalizeLayout(layoutWithPreset(layout, preset)))}
        onclick={() => onpreset(preset)}>
        <span class="layout-preview" aria-hidden="true">
          {#each dockOrder(preset.layout.panels) as item (item)}
            <span class="layout-preview-pane preview-{item}"
              class:mini-split={item === 'document' && preset.layout.view === 'split'}
              class:mini-stacked={preset.layout.splitDirection === 'rows'}></span>
          {/each}
        </span>
        <strong>{presetLabels[preset.name].name}</strong>
        <small>{presetLabels[preset.name].description}</small>
      </button>
    {/each}
  </div>
{/snippet}

<div class="layout-settings">
  <fieldset id="settings-layout-presets" class="palette-group">
    <legend>{t('Layout presets')}</legend>
    {@render presetButtons(layoutPresets.slice(0, 6))}
    <details class="layout-more-presets">
      <summary>{t('More presets')}</summary>
      {@render presetButtons(layoutPresets.slice(6))}
    </details>
  </fieldset>

  <fieldset id="settings-layout-sidebars" class="palette-group">
    <legend>{t('Sidebars')}</legend>
    <div class="layout-controls">
      <label class="check-label"><input id="settings-outline-counts" type="checkbox" class="settings-switch" checked={layout.outlineWordCounts}
        onchange={(event) => onchange({ ...layout, outlineWordCounts: event.currentTarget.checked })} /> {t('Word counts in Outline')}</label>
    </div>
    <div class="layout-controls">
      {#each docks as panel (panel)}
        {@const dock = layout.panels[panel]}
        <div class="layout-dock-control">
          {@render visibilityControl(panelNames[panel], dock.visible ? dock.autoHide ? 'auto' : 'shown' : 'hidden',
            (mode) => changePanel(panel, { visible: mode !== 'hidden', autoHide: mode === 'auto' }))}
          <label>{t('Dock side')}<select aria-label={t('{panel} side', { panel: panelNames[panel] })} value={dock.side}
            onchange={(event) => changePanel(panel, { side: event.currentTarget.value as Side })}>
            <option value="left">{t('Left')}</option><option value="right">{t('Right')}</option>
          </select></label>
          <label><span>{t('Width')} <output>{dock.width}{t("px")}</output></span><input type="range" aria-label={t('{panel} width', { panel: panelNames[panel] })}
            min={sideLimits.min} max={sideLimits.max} value={dock.width} oninput={(event) => changePanel(panel, { width: event.currentTarget.valueAsNumber })} /></label>
        </div>
      {/each}
    </div>
    {#if docks.some((panel) => layout.panels[panel].visible && layout.panels[panel].autoHide)}
      <p class="muted setting-description">{t('Hover at the docked edge to reveal a sidebar. On a shared edge, use the upper half for Project and the lower half for Note.')}</p>
    {/if}
  </fieldset>

  <fieldset id="settings-layout-toolbars" class="palette-group">
    <legend>{t('Toolbars')}</legend>
    <div class="layout-controls">
      {@render visibilityControl(t('Left tool bar'), layout.toolRail, (toolRail) => onchange({ ...layout, toolRail }))}
      {@render visibilityControl(t('Formatting toolbar'), layout.formattingToolbar, (formattingToolbar) => onchange({ ...layout, formattingToolbar }))}
    </div>
    {#if layout.toolRail === 'auto' || layout.formattingToolbar === 'auto'}
      <p class="muted setting-description">
        {#if layout.toolRail === 'auto'}{t("Hover at the far left for tools.")}{/if}
        {#if layout.formattingToolbar === 'auto'}{t("Hover at the top of the editor for formatting.")}{/if}
      </p>
    {/if}
  </fieldset>

  <fieldset class="palette-group">
    <legend>{t('Note display')}</legend>
    <div class="layout-controls">
      <label>{t('Note view')}<select id="settings-note-view" aria-label={t('Note view')} value={layout.view}
        onchange={(event) => onchange({ ...layout, view: event.currentTarget.value as NoteView })}>
        {#each Object.entries(viewOptions) as [id, name] (id)}<option value={id}>{name}</option>{/each}
      </select></label>
      <label>{t('Reading width')}<select id="settings-reading-width" value={layout.readingWidth}
        onchange={(event) => onchange({ ...layout, readingWidth: event.currentTarget.value as ReadingWidth })}>
        <option value="narrow">{t('Narrow')}</option><option value="standard">{t('Standard')}</option><option value="wide">{t('Wide')}</option>
      </select></label>
      {#if layout.view === 'split'}
        <label>{t('Source and preview arrangement')}<select id="settings-split-arrangement" aria-label={t('Source and preview arrangement')} value={layout.splitDirection}
          onchange={(event) => onchange({ ...layout, splitDirection: event.currentTarget.value as SplitDirection })}>
          <option value="columns">{t('Side by side')}</option><option value="rows">{t('Top and bottom')}</option>
        </select></label>
        <label><span>{t('Source size')} <output>{layout.splitShare}%</output></span><input id="settings-source-size" type="range" aria-label={t('Source size')}
          min={splitLimits.min} max={splitLimits.max} value={layout.splitShare}
          oninput={(event) => onchange({ ...layout, splitShare: event.currentTarget.valueAsNumber })} /></label>
      {/if}
    </div>
  </fieldset>

  <fieldset class="palette-group">
    <legend>{t('Writing controls')}</legend>
    <div class="layout-controls">
      <label>{t('Editor width')}<select id="settings-editor-width" value={layout.editorWidth} aria-describedby="editor-width-description"
        onchange={(event) => onchange({ ...layout, editorWidth: event.currentTarget.value as EditorWidth })}>
        <option value="default">{t('Default')}</option><option value="narrow">{t('Narrow')}</option><option value="standard">{t('Standard')}</option>
        <option value="wide">{t('Wide')}</option><option value="full">{t('Full width')}</option>
      </select></label>
      <label class="check-label"><input id="settings-line-numbers" type="checkbox" class="settings-switch" checked={layout.lineNumbers}
        onchange={(event) => onchange({ ...layout, lineNumbers: event.currentTarget.checked })} /> {t('Line numbers')}</label>
      <label class="check-label"><input id="settings-fold-arrows" type="checkbox" class="settings-switch" checked={layout.foldArrows}
        onchange={(event) => onchange({ ...layout, foldArrows: event.currentTarget.checked })} /> {t('Fold arrows')}</label>
      <label class="check-label"><input id="settings-typewriter" type="checkbox" class="settings-switch" checked={layout.typewriter}
        onchange={(event) => onchange({ ...layout, typewriter: event.currentTarget.checked })} /> {t('Typewriter mode')}</label>
      <label>{t('Writing focus')}<select id="settings-writing-focus" value={layout.writingFocus} aria-label={t('Writing focus')} aria-describedby="writing-focus-description"
        onchange={(event) => onchange({ ...layout, writingFocus: event.currentTarget.value as WritingFocus })}>
        {#each writingFocusModes as mode (mode)}<option value={mode}>{writingFocusLabels[mode]}</option>{/each}
      </select></label>
    </div>
    <p id="editor-width-description" class="muted setting-description">{t('Default follows Reading width in Live Preview and fills the pane in Source.')}</p>
    <p class="muted setting-description">{t('Typewriter mode keeps the cursor near the middle as you write. In distraction-free mode, it limits visible lines around the middle as you scroll.')}</p>
    <p id="writing-focus-description" class="muted setting-description">{t('Dim text outside the sentence or paragraph at the cursor. The distraction-free line window takes priority when active.')}</p>
  </fieldset>

  <fieldset id="settings-distraction-free" class="palette-group">
    <legend>{t('Distraction-free mode')}</legend>
    <div class="layout-controls">
      <label>{t('Lines above center')}<input type="number" {...writingContextLimits} value={layout.writingContext.linesAbove} disabled={!layout.typewriter}
        onchange={(event) => changeContext('linesAbove', event.currentTarget)} /></label>
      <label>{t('Lines below center')}<input type="number" {...writingContextLimits} value={layout.writingContext.linesBelow} disabled={!layout.typewriter}
        onchange={(event) => changeContext('linesBelow', event.currentTarget)} /></label>
      <label>{t('Fade-out lines')}<input id="settings-writing-fade" type="number" {...writingContextLimits} value={layout.writingContext.fadeLines} disabled={!layout.typewriter}
        onchange={(event) => changeContext('fadeLines', event.currentTarget)} /></label>
    </div>
    <p class="muted setting-description">{t('Enable Typewriter mode to use the line window. Fade-out lines gradually disappear on either side of the window. Set the fade to 0 for a hard edge.')}</p>
  </fieldset>

  <fieldset class="palette-group">
    <legend>{t('Status bar')}</legend>
    <div class="layout-controls">
      <label>{t('Display')}<select id="settings-status-bar" aria-label={t('Status bar display')} value={layout.statusBar}
        onchange={(event) => onchange({ ...layout, statusBar: event.currentTarget.value as StatusBarMode })}>
        <option value="off">{t('Off')}</option>
        <option value="simple">{t('Simple')}</option>
        <option value="detailed">{t('Detailed')}</option>
      </select></label>
      <label class="check-label"><input id="settings-status-auto-hide" type="checkbox" class="settings-switch" disabled={layout.statusBar === 'off'} checked={layout.statusBarAutoHide}
        onchange={(event) => onchange({ ...layout, statusBarAutoHide: event.currentTarget.checked })} /> {t('Auto-hide status bar')}</label>
    </div>
    {#if layout.statusBar !== 'off' && layout.statusBarAutoHide}
      <p class="muted setting-description">{t('Hover at the bottom to show the status bar.')}</p>
    {/if}
    {#if layout.statusBar !== 'off'}
      <div class="layout-controls">
        {#each (layout.statusBar === 'detailed' ? writingStats : ['readingTime'] as const) as stat (stat)}
          <label class="check-label"><input type="checkbox" class="settings-switch" checked={layout.statusWritingStats.includes(stat)}
            onchange={(event) => changeStat(stat, event.currentTarget.checked)} /> {writingStatLabels[stat]}</label>
        {/each}
      </div>
    {/if}
  </fieldset>

</div>
