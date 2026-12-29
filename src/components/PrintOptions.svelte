<script lang="ts">
  import type { ExportLayout, ExportSource } from '../lib/document-export';
  import { previewPageStyle, printSettingsError, type PrintSettings } from '../lib/print-settings';
  import { message } from '../lib/workspace.svelte';
  import { t } from '../lib/i18n.svelte';

  let { settings = $bindable(), sources, layout, title, busy, windows, separate }: {
    settings: PrintSettings;
    sources: readonly ExportSource[];
    layout: ExportLayout;
    title: string;
    busy: boolean;
    windows: boolean;
    separate: boolean;
  } = $props();

  let showingPreview = $state(true);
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
    <summary>{t('Page settings')}</summary>
    <fieldset disabled={busy} aria-label={t('Page settings')}>
      <div class="print-fields">
        <label>{t('Paper size')}
          <select bind:value={settings.paper}>
            <option value="auto">{t('Printer default')}</option>
            <option value="a4">{t("A4")}</option>
            <option value="a5">{t("A5")}</option>
            <option value="letter">{t('Letter')}</option>
            <option value="legal">{t('Legal')}</option>
            <option value="custom">{t('Custom')}</option>
          </select>
        </label>
        <label>{t('Orientation')}
          <select bind:value={settings.landscape}>
            <option value={false}>{t('Portrait')}</option>
            <option value={true}>{t('Landscape')}</option>
          </select>
        </label>
      </div>
      {#if settings.paper === 'custom'}
        <div class="print-fields">
          <label>{t('Width (mm)')}<input type="number" min="50" max="1200" step="any" bind:value={settings.width} /></label>
          <label>{t('Height (mm)')}<input type="number" min="50" max="1200" step="any" bind:value={settings.height} /></label>
        </div>
      {/if}
      <div class="print-fields margins" role="group" aria-label={t('Margins in millimetres')}>
        <label>{t('Top (mm)')}<input type="number" min="0" max="100" step="any" bind:value={settings.top} /></label>
        <label>{t('Right (mm)')}<input type="number" min="0" max="100" step="any" bind:value={settings.right} /></label>
        <label>{t('Bottom (mm)')}<input type="number" min="0" max="100" step="any" bind:value={settings.bottom} /></label>
        <label>{t('Left (mm)')}<input type="number" min="0" max="100" step="any" bind:value={settings.left} /></label>
      </div>
      <label><input type="checkbox" bind:checked={settings.numbers} /> {t('Page numbers')}</label>
      <label><input type="checkbox" bind:checked={settings.backgrounds} /> {t('Background colors')}</label>
      {#if windows}<label><input type="checkbox" bind:checked={settings.outline} /> {t('Use headings as PDF bookmarks')}</label>{/if}
    </fieldset>
  </details>
  {#if invalid}<p class="modal-error" role="alert">{invalid}</p>{/if}
{/if}

<button class="secondary" type="button" aria-expanded={showingPreview} disabled={busy}
  onclick={() => showingPreview = !showingPreview}>{showingPreview ? t('Hide preview') : t('Preview document')}</button>
{#if showingPreview}
  {#if separate}<p class="muted">{t('Previewing {title}, the first PDF in the batch.', { title: sources[0].title })}</p>{/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (make the scrollable preview keyboard accessible) -->
  <div class="print-preview" role="region" aria-label={t('Document preview · {title}', { title })} tabindex="0">
    {#if preview}
      <div bind:this={previewHost}></div>
    {:else if previewError}
      <p class="modal-error preview-message" role="alert">{previewError}</p>
    {:else}
      <p class="muted preview-message" role="status">{t('Preparing preview…')}</p>
    {/if}
  </div>
{/if}

<style>
  .print-options { border: 1px solid var(--line); border-radius: 7px; padding: 8px 10px; }
  summary { cursor: pointer; }
  fieldset { border: 0; padding: 0; margin: 10px 0 0; display: grid; gap: 8px; min-width: 0; }
  .print-fields { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .print-fields label { display: grid; gap: 4px; }
  .margins { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .print-preview { height: min(40vh, 380px); min-width: 0; overflow: auto; border: 1px solid var(--line); border-radius: 7px; }
  .print-preview:has(> div) { background: #edf1ed; }
  .preview-message { padding: 12px; }
</style>
