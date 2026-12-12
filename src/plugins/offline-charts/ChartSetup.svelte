<script lang="ts">
  import { untrack } from 'svelte';
  import type { DesktopVault } from '../../lib/vault';
  import { isProjectCsvPath } from '../../lib/paths';
  import { chartDraft, chartTypes, csvDataset } from './data';
  import type { ChartEdit, ChartSelection, ChartType, Dataset } from './data';

  let { note, selection, vault, paths, oninsert, oncancel }: {
    note: string;
    selection: ChartSelection;
    vault: DesktopVault | null;
    paths: readonly string[];
    oninsert: (changes: ChartEdit[]) => boolean;
    oncancel: () => void;
  } = $props();
  const draft = untrack(() => chartDraft(note, selection));
  let source = $state<'table' | 'csv'>(draft.table ? 'table' : 'csv');
  let csvPath = $state('');
  let csv = $state.raw<Dataset>();
  let type = $state<ChartType>('bar');
  let x = $state(0);
  let y = $state(1);
  let reading = $state(false);
  let error = $state('');
  const columns = $derived((source === 'table' ? draft.table : csv)?.columns ?? []);
  const labels = { bar: 'Bar', line: 'Line', scatter: 'Scatter' };

  $effect(() => {
    const file = csvPath.trim();
    const project = vault;
    const csvSource = source === 'csv';
    csv = undefined;
    error = '';
    reading = false;
    x = 0;
    y = 1;
    if (!file || !project || !csvSource) return;
    if (!isProjectCsvPath(file)) {
      error = 'Enter a project-relative CSV path, such as Data/spending.csv.';
      return;
    }
    reading = true;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await project.readChartCsv(file);
        if (active && result) csv = csvDataset(result.text);
      } catch (failure) {
        if (active) error = failure instanceof Error ? failure.message : 'Could not read this CSV. Check the path and try again.';
      } finally {
        if (active) reading = false;
      }
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!columns[x] || !columns[y] || x === y) return;
    try {
      if (!oninsert(draft.insert({ type, x: columns[x], y: columns[y] }, source === 'csv' ? csvPath.trim() : undefined))) {
        error = 'The note changed while this dialog was open. Close the dialog and try again.';
      }
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    }
  }
</script>

<form class="modal-form" onsubmit={submit}>
  <label for="chart-source">Data source</label>
  <select id="chart-source" bind:value={source}>
    <option value="table" disabled={!draft.table}>Selected Markdown table</option>
    <option value="csv" disabled={!vault}>Local CSV</option>
  </select>
  {#if source === 'csv' && vault}
    <label for="chart-csv">CSV path in {vault.name}</label>
    <input id="chart-csv" type="text" list="chart-csv-files" bind:value={csvPath} placeholder="Data/spending.csv" autocomplete="off" aria-describedby="chart-csv-help" required />
    <datalist id="chart-csv-files">
      {#each paths as path (path)}<option value={path}></option>{/each}
    </datalist>
    <p id="chart-csv-help" class="muted">Use a UTF-8 CSV with headers. The chart updates when the file changes.</p>
  {:else if draft.table}
    <p class="muted">The chart appears below the table and updates with it.</p>
  {:else}
    <p class="muted">Click inside a Markdown table or open a project with a CSV.</p>
  {/if}
  {#if reading}<p class="muted" role="status">Reading CSV columns…</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if columns.length === 1}<p class="muted">A chart needs at least two columns.</p>{/if}
  <label for="chart-type">Chart type</label>
  <select id="chart-type" bind:value={type}>
    {#each chartTypes as kind (kind)}<option value={kind}>{labels[kind]}</option>{/each}
  </select>
  <div class="chart-axes">
    <label>X axis<select bind:value={x} disabled={columns.length < 2}>
      {#each columns as col, index}<option value={index}>{col.name || `Column ${index + 1}`}{col.occurrence > 1 ? ` (${col.occurrence})` : ''}</option>{/each}
    </select></label>
    <label>Y axis<select bind:value={y} disabled={columns.length < 2}>
      {#each columns as col, index}<option value={index}>{col.name || `Column ${index + 1}`}{col.occurrence > 1 ? ` (${col.occurrence})` : ''}</option>{/each}
    </select></label>
  </div>
  {#if columns.length >= 2 && x === y}<p class="muted">Use a different column for each axis.</p>{/if}
  <p class="muted">{type === 'scatter' ? 'Both axes need numbers.' : 'X follows row order. Y needs numbers.'}</p>
  <footer class="modal-actions">
    <button type="button" class="secondary" onclick={oncancel}>Cancel</button>
    <button type="submit" class="primary" disabled={!columns[x] || !columns[y] || x === y || reading}>Insert chart</button>
  </footer>
</form>

<style>
  .chart-axes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem; }
  .chart-axes label { display: grid; gap: .35rem; min-width: 0; }
</style>
