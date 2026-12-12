<script lang="ts">
  import { dockOrder, layoutPresets, panelNames, sideLimits, splitLimits, visibilityLabels } from '../lib/layout';
  import type { Layout, NoteView, Panel, ReadingWidth, Side, SplitDirection, StatusBarMode, Visibility } from '../lib/layout';

  let { layout, onchange, onpreset }: {
    layout: Layout;
    onchange: (layout: Layout) => void;
    onpreset: (layout: Layout) => void;
  } = $props();

  const docks = ['explorer', 'details'] as const;
  const viewOptions: Record<NoteView, string> = { live: 'Live Preview', source: 'Source', split: 'Split', read: 'Read' };

  function changePanel(panel: Panel, update: Partial<Layout['panels'][Panel]>) {
    onchange({ ...layout, panels: { ...layout.panels, [panel]: { ...layout.panels[panel], ...update } } });
  }
</script>

{#snippet visibilityControl(label: string, value: Visibility, update: (value: Visibility) => void)}
  <label>{label}<select {value} onchange={(event) => update(event.currentTarget.value as Visibility)}>
    {#each Object.entries(visibilityLabels) as [mode, name] (mode)}<option value={mode}>{name}</option>{/each}
  </select></label>
{/snippet}

<div class="layout-settings">
  <div class="layout-presets" aria-label="Layout presets">
    {#each layoutPresets as preset (preset.name)}
      <button class="layout-preset" aria-pressed={JSON.stringify({ ...layout, statusBar: preset.layout.statusBar, statusBarAutoHide: preset.layout.statusBarAutoHide,
        lineNumbers: preset.layout.lineNumbers, toolRail: preset.layout.toolRail, formattingToolbar: preset.layout.formattingToolbar }) === JSON.stringify(preset.layout)} onclick={() => onpreset(preset.layout)}>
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
    <legend>Writing controls</legend>
    <div class="layout-controls">
      <label class="check-label"><input type="checkbox" class="settings-switch" checked={layout.lineNumbers}
        onchange={(event) => onchange({ ...layout, lineNumbers: event.currentTarget.checked })} /> Line numbers</label>
    </div>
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
  </fieldset>

  <fieldset class="palette-group">
    <legend>Sidebars</legend>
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
    <legend>Note area</legend>
    <div class="layout-controls">
      <label>View<select value={layout.view} onchange={(event) => onchange({ ...layout, view: event.currentTarget.value as NoteView })}>
        {#each Object.entries(viewOptions) as [id, name] (id)}<option value={id}>{name}</option>{/each}
      </select></label>
      <label>Reading width<select value={layout.readingWidth}
        onchange={(event) => onchange({ ...layout, readingWidth: event.currentTarget.value as ReadingWidth })}>
        <option value="narrow">Narrow</option><option value="standard">Standard</option><option value="wide">Wide</option>
      </select></label>
      <label>Split direction<select value={layout.splitDirection}
        onchange={(event) => onchange({ ...layout, splitDirection: event.currentTarget.value as SplitDirection })}>
        <option value="columns">Side by side</option><option value="rows">Stacked</option>
      </select></label>
      <label><span>Source pane <output>{layout.splitShare}%</output></span><input type="range" aria-label="Source pane share"
        min={splitLimits.min} max={splitLimits.max} value={layout.splitShare}
        oninput={(event) => onchange({ ...layout, splitShare: event.currentTarget.valueAsNumber })} /></label>
    </div>
  </fieldset>
</div>
