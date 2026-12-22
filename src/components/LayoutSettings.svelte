<script lang="ts">
  import { clamp, dockOrder, layoutPresets, layoutWithPreset, normalizeLayout, panelNames, sideLimits, splitLimits, visibilityLabels, writingContextLimits, writingStatLabels, writingStats } from '../lib/layout';
  import type { EditorWidth, Layout, LayoutPreset, NoteView, Panel, ReadingWidth, Side, SplitDirection, StatusBarMode, Visibility, WritingContext, WritingStat } from '../lib/layout';

  let { layout, onchange, onpreset }: {
    layout: Layout;
    onchange: (layout: Layout) => void;
    onpreset: (preset: LayoutPreset) => void;
  } = $props();

  const docks = ['explorer', 'details'] as const;
  const viewOptions: Record<NoteView, string> = { live: 'Live Preview', source: 'Source', split: 'Source and preview', read: 'Read' };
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
        <strong>{preset.name}</strong>
        <small>{preset.description}</small>
      </button>
    {/each}
  </div>
{/snippet}

<div class="layout-settings">
  <fieldset class="palette-group">
    <legend>Layout presets</legend>
    {@render presetButtons(layoutPresets.slice(0, 6))}
    <details class="layout-more-presets">
      <summary>More presets</summary>
      {@render presetButtons(layoutPresets.slice(6))}
    </details>
  </fieldset>

  <fieldset class="palette-group">
    <legend>Sidebars</legend>
    <div class="layout-controls">
      <label class="check-label"><input type="checkbox" class="settings-switch" checked={layout.outlineWordCounts}
        onchange={(event) => onchange({ ...layout, outlineWordCounts: event.currentTarget.checked })} /> Word counts in Outline</label>
    </div>
    <div class="layout-controls">
      {#each docks as panel (panel)}
        {@const dock = layout.panels[panel]}
        <div class="layout-dock-control">
          {@render visibilityControl(panelNames[panel], dock.visible ? dock.autoHide ? 'auto' : 'shown' : 'hidden',
            (mode) => changePanel(panel, { visible: mode !== 'hidden', autoHide: mode === 'auto' }))}
          <label>Dock side<select aria-label={`${panelNames[panel]} side`} value={dock.side}
            onchange={(event) => changePanel(panel, { side: event.currentTarget.value as Side })}>
            <option value="left">Left</option><option value="right">Right</option>
          </select></label>
          <label><span>Width <output>{dock.width}px</output></span><input type="range" aria-label={`${panelNames[panel]} width`}
            min={sideLimits.min} max={sideLimits.max} value={dock.width} oninput={(event) => changePanel(panel, { width: event.currentTarget.valueAsNumber })} /></label>
        </div>
      {/each}
    </div>
    {#if docks.some((panel) => layout.panels[panel].visible && layout.panels[panel].autoHide)}
      <p class="muted setting-description">Hover at the docked edge to reveal a sidebar. On a shared edge, use the upper half for Project and the lower half for Note.</p>
    {/if}
  </fieldset>

  <fieldset class="palette-group">
    <legend>Toolbars</legend>
    <div class="layout-controls">
      {@render visibilityControl('Left tool bar', layout.toolRail, (toolRail) => onchange({ ...layout, toolRail }))}
      {@render visibilityControl('Formatting toolbar', layout.formattingToolbar, (formattingToolbar) => onchange({ ...layout, formattingToolbar }))}
    </div>
    {#if layout.toolRail === 'auto' || layout.formattingToolbar === 'auto'}
      <p class="muted setting-description">
        {#if layout.toolRail === 'auto'}Hover at the far left for tools.{/if}
        {#if layout.formattingToolbar === 'auto'}Hover at the top of the editor for formatting.{/if}
      </p>
    {/if}
  </fieldset>

  <fieldset class="palette-group">
    <legend>Note display</legend>
    <div class="layout-controls">
      <label>Note view<select aria-label="Note view" value={layout.view}
        onchange={(event) => onchange({ ...layout, view: event.currentTarget.value as NoteView })}>
        {#each Object.entries(viewOptions) as [id, name] (id)}<option value={id}>{name}</option>{/each}
      </select></label>
      <label>Reading width<select value={layout.readingWidth}
        onchange={(event) => onchange({ ...layout, readingWidth: event.currentTarget.value as ReadingWidth })}>
        <option value="narrow">Narrow</option><option value="standard">Standard</option><option value="wide">Wide</option>
      </select></label>
      {#if layout.view === 'split'}
        <label>Source and preview arrangement<select aria-label="Source and preview arrangement" value={layout.splitDirection}
          onchange={(event) => onchange({ ...layout, splitDirection: event.currentTarget.value as SplitDirection })}>
          <option value="columns">Side by side</option><option value="rows">Top and bottom</option>
        </select></label>
        <label><span>Source size <output>{layout.splitShare}%</output></span><input type="range" aria-label="Source size"
          min={splitLimits.min} max={splitLimits.max} value={layout.splitShare}
          oninput={(event) => onchange({ ...layout, splitShare: event.currentTarget.valueAsNumber })} /></label>
      {/if}
    </div>
  </fieldset>

  <fieldset class="palette-group">
    <legend>Writing controls</legend>
    <div class="layout-controls">
      <label>Editor width<select value={layout.editorWidth} aria-describedby="editor-width-description"
        onchange={(event) => onchange({ ...layout, editorWidth: event.currentTarget.value as EditorWidth })}>
        <option value="default">Default</option><option value="narrow">Narrow</option><option value="standard">Standard</option>
        <option value="wide">Wide</option><option value="full">Full width</option>
      </select></label>
      <label class="check-label"><input type="checkbox" class="settings-switch" checked={layout.lineNumbers}
        onchange={(event) => onchange({ ...layout, lineNumbers: event.currentTarget.checked })} /> Line numbers</label>
      <label class="check-label"><input type="checkbox" class="settings-switch" checked={layout.foldArrows}
        onchange={(event) => onchange({ ...layout, foldArrows: event.currentTarget.checked })} /> Fold arrows</label>
      <label class="check-label"><input type="checkbox" class="settings-switch" checked={layout.typewriter}
        onchange={(event) => onchange({ ...layout, typewriter: event.currentTarget.checked })} /> Typewriter mode</label>
    </div>
    <p id="editor-width-description" class="muted setting-description">Default follows Reading width in Live Preview and fills the pane in Source.</p>
    <p class="muted setting-description">Typewriter mode keeps the cursor near the middle as you write. In distraction-free mode, it limits visible lines around the middle as you scroll.</p>
  </fieldset>

  <fieldset class="palette-group">
    <legend>Distraction-free mode</legend>
    <div class="layout-controls">
      <label>Lines above center<input type="number" {...writingContextLimits} value={layout.writingContext.linesAbove} disabled={!layout.typewriter}
        onchange={(event) => changeContext('linesAbove', event.currentTarget)} /></label>
      <label>Lines below center<input type="number" {...writingContextLimits} value={layout.writingContext.linesBelow} disabled={!layout.typewriter}
        onchange={(event) => changeContext('linesBelow', event.currentTarget)} /></label>
    </div>
    <p class="muted setting-description">All lines are visible by default. Enable Typewriter mode to use these limits. Set both to 0 to show one line at a time.</p>
  </fieldset>

  <fieldset class="palette-group">
    <legend>Status bar</legend>
    <div class="layout-controls">
      <label>Display<select aria-label="Status bar display" value={layout.statusBar}
        onchange={(event) => onchange({ ...layout, statusBar: event.currentTarget.value as StatusBarMode })}>
        <option value="off">Off</option>
        <option value="simple">Simple</option>
        <option value="detailed">Detailed</option>
      </select></label>
      <label class="check-label"><input type="checkbox" class="settings-switch" disabled={layout.statusBar === 'off'} checked={layout.statusBarAutoHide}
        onchange={(event) => onchange({ ...layout, statusBarAutoHide: event.currentTarget.checked })} /> Auto-hide status bar</label>
    </div>
    {#if layout.statusBar !== 'off' && layout.statusBarAutoHide}
      <p class="muted setting-description">Hover at the bottom to show the status bar.</p>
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
