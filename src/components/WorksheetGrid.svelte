<script lang="ts">
  import { t } from '../lib/i18n.svelte';

  let { label, rowCount, columnCount, rows, headings }: {
    label: string;
    rowCount: number;
    columnCount: number;
    rows: Record<number, Record<number, string>>;
    headings?: Record<number, string>;
  } = $props();

  const rowHeight = 28;
  const columnWidth = 160;
  const rowHeaderWidth = 72;
  let width = $state(0);
  let height = $state(0);
  let scrollTop = $state(0);
  let scrollLeft = $state(0);

  const rowStart = $derived(Math.max(0, Math.floor(scrollTop / rowHeight) - 6));
  const rowEnd = $derived(Math.min(rowCount, Math.ceil((scrollTop + height) / rowHeight) + 6));
  const columnStart = $derived(Math.max(0, Math.floor(scrollLeft / columnWidth) - 2));
  const columnEnd = $derived(Math.min(columnCount, Math.ceil((scrollLeft + width) / columnWidth) + 2));
  const rowIndexes = $derived(Array.from({ length: rowEnd - rowStart }, (_, index) => rowStart + index));
  const columnIndexes = $derived(Array.from({ length: columnEnd - columnStart }, (_, index) => columnStart + index));
  const hasLeft = $derived(columnStart > 0);
  const hasRight = $derived(columnEnd < columnCount);
  const visibleColumns = $derived(1 + columnIndexes.length + Number(hasLeft) + Number(hasRight));

  function columnLabel(index: number) {
    let label = '';
    for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
      label = String.fromCharCode(65 + ((number - 1) % 26)) + label;
    }
    return label;
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (Focus allows keyboard scrolling.) -->
<div class="worksheet-scroll" role="region" aria-label={label} tabindex="0"
  bind:clientWidth={width} bind:clientHeight={height} onscroll={(event) => {
    const viewport = event.currentTarget;
    scrollTop = Math.max(0, viewport.scrollTop);
    scrollLeft = Math.max(0, viewport.scrollLeft);
  }}>
  <table aria-label={label} aria-rowcount={rowCount + 1} aria-colcount={columnCount + 1}
    style:--row-height={`${rowHeight}px`} style:width={`${rowHeaderWidth + columnCount * columnWidth}px`}>
    <colgroup>
      <col style:width={`${rowHeaderWidth}px`} />
      {#if hasLeft}<col style:width={`${columnStart * columnWidth}px`} />{/if}
      <col span={columnIndexes.length} style:width={`${columnWidth}px`} />
      {#if hasRight}<col style:width={`${(columnCount - columnEnd) * columnWidth}px`} />{/if}
    </colgroup>
    <thead>
      <tr aria-rowindex="1">
        <th class="row-heading" scope="col" aria-colindex="1">{t('Row')}</th>
        {#if hasLeft}<td class="space" aria-hidden="true"></td>{/if}
        {#each columnIndexes as column (column)}
          {@const heading = headings?.[column] || columnLabel(column)}
          <th scope="col" aria-colindex={column + 2} title={heading}><span>{heading}</span></th>
        {/each}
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
            {@const value = rows[row]?.[column]}
            <td aria-colindex={column + 2} title={value}><span>{value ?? ''}</span></td>
          {/each}
          {#if hasRight}<td class="space" aria-hidden="true"></td>{/if}
        </tr>
      {/each}
      {#if rowEnd < rowCount}
        <tr aria-hidden="true"><td class="space" colspan={visibleColumns} style:height={`${(rowCount - rowEnd) * rowHeight}px`}></td></tr>
      {/if}
    </tbody>
  </table>
</div>

<style>
  .worksheet-scroll { flex: 1; min-height: 0; overflow: auto; overflow-anchor: none; border: 1px solid var(--line); border-radius: 6px; }
  table { table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size: .875rem; }
  th, td {
    height: var(--row-height); box-sizing: border-box; padding: 0 8px; white-space: pre; overflow: hidden;
    text-overflow: ellipsis; box-shadow: inset -1px -1px var(--line); text-align: left;
  }
  th span, td span { display: block; height: var(--row-height); line-height: var(--row-height); overflow: hidden; text-overflow: ellipsis; }
  th { background: var(--panel); color: var(--muted); font-variant-numeric: tabular-nums; }
  .row-heading { position: sticky; left: 0; z-index: 1; text-align: right; }
  thead th, thead td { position: sticky; top: 0; z-index: 2; background: var(--panel); }
  thead .row-heading { z-index: 3; }
  .space { padding: 0; box-shadow: none; }
</style>
