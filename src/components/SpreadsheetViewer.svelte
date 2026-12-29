<script lang="ts">
  import { fileName } from '../lib/paths';
  import type { DesktopVault } from '../lib/vault';
  import { message } from '../lib/workspace.svelte';
  import { t } from '../lib/i18n.svelte';
  import type { WorkbookPreview, WorkbookPreviewReply } from '../lib/xlsx-preview-worker';
  import WorksheetGrid from './WorksheetGrid.svelte';

  let { vault, path }: { vault: DesktopVault; path: string } = $props();
  const sheetPickerId = $props.id();

  const maxBytes = 32 * 1024 * 1024;
  let worker: Worker | undefined;
  let sheet = $state.raw<WorkbookPreview>();
  let sheetNames = $state.raw<string[]>([]);
  let selected = $state(0);
  let loading = $state(true);
  let error = $state('');

  function showError(detail: string) {
    error = detail;
    loading = false;
  }

  function selectSheet(index: number) {
    if (!worker || loading || selected === index) return;
    selected = index;
    sheet = undefined;
    error = '';
    loading = true;
    worker.postMessage(index);
  }

  $effect(() => {
    const project = vault;
    const file = path;
    const controller = new AbortController();
    const { signal } = controller;
    let reader: Worker | undefined;
    sheet = undefined;
    sheetNames = [];
    selected = 0;
    error = '';
    loading = true;

    void project.readAttachmentWithin(file, maxBytes, signal).then((bytes) => {
      signal.throwIfAborted();
      reader = new Worker(new URL('../lib/xlsx-preview-worker.ts', import.meta.url), { type: 'module' });
      worker = reader;
      reader.onmessage = ({ data }: MessageEvent<WorkbookPreviewReply>) => {
        if (signal.aborted) return;
        if ('error' in data) { showError(message(data.error)); return; }
        sheet = data;
        sheetNames = data.sheetNames;
        loading = false;
      };
      reader.onerror = () => {
        if (signal.aborted) return;
        reader?.terminate();
        worker = undefined;
        showError(t('Could not run the spreadsheet reader.'));
      };
      reader.postMessage(bytes, [bytes.buffer]);
    }).catch((failure) => { if (!signal.aborted) showError(message(failure)); });

    return () => {
      controller.abort();
      reader?.terminate();
      worker = undefined;
    };
  });
</script>

<section class="spreadsheet-viewer" aria-label={fileName(path)}>
  {#if sheetNames.length > 1}
    <div class="sheet-picker">
      <label for={sheetPickerId}>{t('Sheet')}</label>
      <select id={sheetPickerId} value={selected} disabled={loading} onchange={(event) => selectSheet(Number(event.currentTarget.value))}>
        {#each sheetNames as name, index (name)}<option value={index}>{name}</option>{/each}
      </select>
    </div>
  {/if}
  {#if loading}
    <p role="status">{t('Reading workbook…')}</p>
  {:else if error}
    <p role="alert">{error}</p>
  {:else if sheet && !sheet.rowCount}
    <p>{t('This worksheet is empty.')}</p>
  {:else if sheet}
    <WorksheetGrid label={sheetNames[selected]} rowCount={sheet.rowCount} columnCount={sheet.columnCount} rows={sheet.rows} />
  {/if}
</section>

<style>
  .spreadsheet-viewer { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; }
  .sheet-picker { display: flex; align-items: center; gap: 8px; align-self: start; max-width: 100%; }
  select { min-width: 0; max-width: 100%; }
</style>
