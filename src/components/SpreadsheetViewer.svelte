<script lang="ts">
  import { fileName } from '../lib/paths';
  import type { DesktopVault } from '../lib/vault';
  import { message } from '../lib/workspace.svelte';
  import { t } from '../lib/i18n.svelte';
  import type { WorkbookPreview, WorkbookPreviewReply } from '../lib/xlsx-preview-worker';

  let { vault, path }: { vault: DesktopVault; path: string } = $props();
  const sheetPickerId = $props.id();

  const maxBytes = 32 * 1024 * 1024;
  const rowHeight = 28;
  const columnWidth = 160;
  const rowHeaderWidth = 72;
  let worker: Worker | undefined;
  let sheet = $state.raw<WorkbookPreview>();
  let sheetNames = $state.raw<string[]>([]);
  let selected = $state(0);
  let loading = $state(true);
  let error = $state('');
  let width = $state(0);
  let height = $state(0);
  let scrollTop = $state(0);
  let scrollLeft = $state(0);

  const rowStart = $derived(Math.max(0, Math.floor(scrollTop / rowHeight) - 6));
  const rowEnd = $derived(Math.min(sheet?.rowCount ?? 0, Math.ceil((scrollTop + height) / rowHeight) + 6));
  const columnStart = $derived(Math.max(0, Math.floor(scrollLeft / columnWidth) - 2));
  const columnEnd = $derived(Math.min(sheet?.columnCount ?? 0, Math.ceil((scrollLeft + width) / columnWidth) + 2));
  const rowIndexes = $derived(Array.from({ length: rowEnd - rowStart }, (_, index) => rowStart + index));
  const columnIndexes = $derived(Array.from({ length: columnEnd - columnStart }, (_, index) => columnStart + index));

  function columnLabel(index: number) {
    let label = '';
    for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
      label = String.fromCharCode(65 + ((number - 1) % 26)) + label;
    }
    return label;
  }

  function showError(detail: string) {
    error = detail;
    loading = false;
  }

  function selectSheet(index: number) {
    if (!worker || loading || selected === index) return;
    selected = index;
    sheet = undefined;
    scrollTop = scrollLeft = 0;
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
    scrollTop = scrollLeft = 0;
    error = '';
    loading = true;

    void project.readAttachmentWithin(file, maxBytes, signal).then((bytes) => {
      signal.throwIfAborted();
      reader = new Worker(new URL('../lib/xlsx-preview-worker.ts', import.meta.url), { type: 'module' });
      worker = reader;
      reader.onmessage = ({ data }: MessageEvent<WorkbookPreviewReply>) => {
        if (signal.aborted) return;
        if ('error' in data) { showError(data.error); return; }
        sheet = data;
        sheetNames = data.sheetNames;
        loading = false;
      };
      reader.onerror = () => {
        if (signal.aborted) return;
        reader?.terminate();
        worker = undefined;
        showError('Could not run the spreadsheet reader.');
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
    {@const hasLeft = columnStart > 0}
    {@const hasRight = columnEnd < sheet.columnCount}
    {@const visibleColumns = 1 + columnIndexes.length + Number(hasLeft) + Number(hasRight)}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (Focus allows keyboard scrolling.) -->
    <div class="worksheet-scroll" role="region" aria-label={sheetNames[selected]} tabindex="0"
      bind:clientWidth={width} bind:clientHeight={height} onscroll={(event) => {
        const viewport = event.currentTarget;
        scrollTop = Math.max(0, viewport.scrollTop);
        scrollLeft = Math.max(0, viewport.scrollLeft);
      }}>
      <table aria-label={sheetNames[selected]} aria-rowcount={sheet.rowCount + 1} aria-colcount={sheet.columnCount + 1}
        style:--row-height={`${rowHeight}px`} style:width={`${rowHeaderWidth + sheet.columnCount * columnWidth}px`}>
        <colgroup>
          <col style:width={`${rowHeaderWidth}px`} />
          {#if hasLeft}<col style:width={`${columnStart * columnWidth}px`} />{/if}
          <col span={columnIndexes.length} style:width={`${columnWidth}px`} />
          {#if hasRight}<col style:width={`${(sheet.columnCount - columnEnd) * columnWidth}px`} />{/if}
        </colgroup>
        <thead>
          <tr aria-rowindex="1">
            <th class="row-heading" scope="col" aria-colindex="1">{t('Row')}</th>
            {#if hasLeft}<td class="space" aria-hidden="true"></td>{/if}
            {#each columnIndexes as column (column)}<th scope="col" aria-colindex={column + 2}>{columnLabel(column)}</th>{/each}
            {#if hasRight}<td class="space" aria-hidden="true"></td>{/if}
          </tr>
        </thead>
        <tbody>
          {#if rowStart}<tr aria-hidden="true"><td class="space" colspan={visibleColumns} style:height={`${rowStart * rowHeight}px`}></td></tr>{/if}
          {#each rowIndexes as row (row)}
            <tr aria-rowindex={row + 2}>
              <th class="row-heading" scope="row" aria-colindex="1">{row + 1}</th>
              {#if hasLeft}<td class="space" aria-hidden="true"></td>{/if}
              {#each columnIndexes as column (column)}
                {@const value = sheet.rows[row]?.[column]}
                <td aria-colindex={column + 2} title={value}>{value ?? ''}</td>
              {/each}
              {#if hasRight}<td class="space" aria-hidden="true"></td>{/if}
            </tr>
          {/each}
          {#if rowEnd < sheet.rowCount}
            <tr aria-hidden="true"><td class="space" colspan={visibleColumns} style:height={`${(sheet.rowCount - rowEnd) * rowHeight}px`}></td></tr>
          {/if}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  .spreadsheet-viewer { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; }
  .sheet-picker { display: flex; align-items: center; gap: 8px; align-self: start; max-width: 100%; }
  select { min-width: 0; max-width: 100%; }
  .worksheet-scroll { flex: 1; min-height: 0; overflow: auto; overflow-anchor: none; border: 1px solid var(--line); border-radius: 6px; }
  table { table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size: .875rem; }
  th, td {
    height: var(--row-height); box-sizing: border-box; padding: 0 8px; white-space: pre; overflow: hidden;
    text-overflow: ellipsis; box-shadow: inset -1px -1px var(--line); text-align: left;
  }
  th { background: var(--panel); color: var(--muted); font-variant-numeric: tabular-nums; }
  .row-heading { position: sticky; left: 0; z-index: 1; text-align: right; }
  thead th, thead td { position: sticky; top: 0; z-index: 2; background: var(--panel); }
  thead .row-heading { z-index: 3; }
  .space { padding: 0; box-shadow: none; }
</style>
