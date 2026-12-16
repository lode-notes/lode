<script lang="ts">
  import type { ExportLayout, ExportSource } from '../lib/document-export';
  import { previewPageStyle, printSettingsError, type PrintSettings } from '../lib/print-settings';
  import { message } from '../lib/workspace.svelte';

  let { settings = $bindable(), sources, layout, title, busy, windows, separate }: {
    settings: PrintSettings;
    sources: readonly ExportSource[];
    layout: ExportLayout;
    title: string;
    busy: boolean;
    windows: boolean;
    separate: boolean;
  } = $props();

  let showingPreview = $state(false);
  let preview = $state.raw<{ markup: string; stylesheet: string }>();
  let previewHost = $state<HTMLDivElement>();
  let previewError = $state('');
  const invalid = $derived(printSettingsError(settings));

  $effect(() => {
    if (!showingPreview) return;
    const notes = separate ? sources.slice(0, 1) : sources;
    const previewLayout = layout;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    preview = undefined;
    previewError = '';
    void import('../lib/document-export').then(async ({ preparePrintExport, exportStylesheet }) => {
      if (cancelled) return;
      const prepared = await preparePrintExport(notes, previewLayout, false);
      if (cancelled) { prepared.dispose(); return; }
      dispose = prepared.dispose;
      preview = { markup: prepared.markup, stylesheet: exportStylesheet };
    }).catch((error) => { if (!cancelled) previewError = message(error); });
    return () => { cancelled = true; dispose?.(); };
  });

  $effect(() => {
    if (!previewHost || !preview) return;
    const root = previewHost.shadowRoot ?? previewHost.attachShadow({ mode: 'open' });
    const styles = document.createElement('style');
    styles.textContent = `${preview.stylesheet}\n${layout === 'note' ? previewPageStyle(settings) : ''}`;
    const content = document.createElement('div');
    content.className = 'standalone-export';
    content.innerHTML = preview.markup;
    for (const link of content.querySelectorAll('a[href]')) link.removeAttribute('href');
    root.replaceChildren(styles, content);
  });
</script>

{#if layout === 'note'}
  <details class="print-options">
    <summary>Page settings</summary>
    <fieldset disabled={busy} aria-label="Page settings">
      <div class="print-fields">
        <label>Paper size
          <select bind:value={settings.paper}>
            <option value="auto">Printer default</option>
            <option value="a4">A4</option>
            <option value="a5">A5</option>
            <option value="letter">Letter</option>
            <option value="legal">Legal</option>
            <option value="custom">Custom</option>
          </select>
        </label>
        <label>Orientation
          <select bind:value={settings.landscape}>
            <option value={false}>Portrait</option>
            <option value={true}>Landscape</option>
          </select>
        </label>
      </div>
      {#if settings.paper === 'custom'}
        <div class="print-fields">
          <label>Width (mm)<input type="number" min="50" max="1200" step="any" bind:value={settings.width} /></label>
          <label>Height (mm)<input type="number" min="50" max="1200" step="any" bind:value={settings.height} /></label>
        </div>
      {/if}
      <div class="print-fields margins" role="group" aria-label="Margins in millimetres">
        <label>Top (mm)<input type="number" min="0" max="100" step="any" bind:value={settings.top} /></label>
        <label>Right (mm)<input type="number" min="0" max="100" step="any" bind:value={settings.right} /></label>
        <label>Bottom (mm)<input type="number" min="0" max="100" step="any" bind:value={settings.bottom} /></label>
        <label>Left (mm)<input type="number" min="0" max="100" step="any" bind:value={settings.left} /></label>
      </div>
      <label><input type="checkbox" bind:checked={settings.numbers} /> Page numbers</label>
      <label><input type="checkbox" bind:checked={settings.backgrounds} /> Background colors</label>
      {#if windows}<label><input type="checkbox" bind:checked={settings.outline} /> Use headings as PDF bookmarks</label>{/if}
    </fieldset>
  </details>
  {#if invalid}<p class="modal-error" role="alert">{invalid}</p>{/if}
{/if}

<button class="secondary" type="button" aria-expanded={showingPreview} disabled={busy}
  onclick={() => showingPreview = !showingPreview}>{showingPreview ? 'Hide preview' : 'Preview document'}</button>
{#if showingPreview}
  {#if separate}<p class="muted">Previewing {sources[0].title}, the first PDF in the batch.</p>{/if}
  {#if preview}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (make the scrollable preview keyboard accessible) -->
    <div class="print-preview" role="region" aria-label={`Document preview · ${title}`} tabindex="0" bind:this={previewHost}></div>
  {:else if previewError}
    <p class="modal-error" role="alert">{previewError}</p>
  {:else}
    <p class="muted" role="status">Preparing preview…</p>
  {/if}
{/if}

<style>
  .print-options { border: 1px solid var(--line); border-radius: 7px; padding: 8px 10px; }
  summary { cursor: pointer; }
  fieldset { border: 0; padding: 0; margin: 10px 0 0; display: grid; gap: 8px; min-width: 0; }
  .print-fields { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .print-fields label { display: grid; gap: 4px; }
  .margins { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .print-preview { max-height: min(45vh, 380px); overflow: auto; border: 1px solid var(--line); border-radius: 7px; background: #edf1ed; }
</style>
