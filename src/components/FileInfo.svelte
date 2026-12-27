<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { DesktopVault } from '../lib/vault';
  import { parentPath } from '../lib/paths';
  import { t } from '../lib/i18n.svelte';

  let { vault, path, folder, busy, onreveal, onopen }: {
    vault: DesktopVault;
    path: string;
    folder: boolean;
    busy: boolean;
    onreveal: (path: string) => void;
    onopen: (path: string) => void;
  } = $props();

  const bytes = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'byte', unitDisplay: 'long' });
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const formatDate = (value: Date | null) => value ? date.format(value) : t('Unavailable');
  const pageSize = 50;
  let info = $state.raw<Awaited<ReturnType<DesktopVault['fileInfo']>>>();
  let report = $state.raw<Awaited<ReturnType<DesktopVault['scanFolderSizes']>>>();
  let scan = $state.raw<AbortController>();
  let error = $state('');
  let cancelled = $state(false);
  let limit = $state(pageSize);
  let minSize = $state<number>();
  let maxSize = $state<number>();
  let modifiedFrom = $state('');
  let modifiedThrough = $state('');

  const minBytes = $derived((minSize ?? 0) * 1024);
  const maxBytes = $derived((maxSize ?? Infinity) * 1024);
  const startTime = $derived(modifiedFrom ? new Date(`${modifiedFrom}T00:00:00`).getTime() : -Infinity);
  const endTime = $derived(modifiedThrough ? new Date(`${modifiedThrough}T00:00:00`).setHours(24) : Infinity);
  const filterByDate = $derived(Boolean(modifiedFrom || modifiedThrough));
  const hasFilters = $derived(minSize !== undefined || maxSize !== undefined || filterByDate);
  const invalidSize = $derived(minBytes < 0 || maxBytes < 0 || maxBytes < minBytes);
  const invalidDates = $derived(startTime >= endTime);
  const matches = $derived.by(() => {
    if (!report || invalidSize || invalidDates) return [];
    if (!hasFilters) return report.attachments;
    return report.attachments.filter(({ size, modifiedAt }) => {
      if (size < minBytes || size > maxBytes) return false;
      if (!filterByDate) return true;
      if (!modifiedAt) return false;
      const time = modifiedAt.getTime();
      return time >= startTime && time < endTime;
    });
  });

  function resetPage() {
    limit = pageSize;
  }

  function clearFilters() {
    minSize = maxSize = undefined;
    modifiedFrom = modifiedThrough = '';
    resetPage();
  }

  $effect(() => {
    if (folder) return;
    const job = new AbortController();
    void vault.fileInfo(path, job.signal).then((result) => {
      if (!job.signal.aborted) info = result;
    }).catch(() => {
      if (!job.signal.aborted) error = t('Could not read file information.');
    });
    return () => job.abort();
  });

  onDestroy(() => scan?.abort());

  async function scanSizes() {
    const job = scan = new AbortController();
    error = '';
    cancelled = false;
    try {
      const result = await vault.scanFolderSizes(path, job.signal);
      job.signal.throwIfAborted();
      report = result;
      resetPage();
    } catch {
      if (!job.signal.aborted) error = t('Could not scan folder sizes.');
    } finally {
      if (scan === job) scan = undefined;
    }
  }

  function cancelScan() {
    scan?.abort();
    scan = undefined;
    cancelled = true;
  }
</script>

<div class="modal-form file-info">
  <p><strong>{path || vault.name}</strong></p>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if folder}
    <p class="muted">{t('Scan project files in this folder and its subfolders. Attachments are listed largest first.')}</p>
    {#if scan}
      <p role="status">{t('Scanning folder sizes…')}</p>
      <button class="secondary" onclick={cancelScan}>{t('Cancel scan')}</button>
    {:else}
      {#if cancelled}<p role="status">{t('Scan cancelled.')}</p>{/if}
      <button class="secondary" disabled={busy} onclick={scanSizes}>{report ? t('Scan again') : t('Scan folder')}</button>
    {/if}
    {#if report}
      <p role="status">{t('Total size of scanned files: {size}', { size: bytes.format(report.size) })}</p>
      {#if report.skippedFolders || report.skippedFiles}
        <p role="status">{t('Partial results: {folders} folders and {files} files could not be scanned.', {
          folders: report.skippedFolders, files: report.skippedFiles,
        })}</p>
      {/if}
      <fieldset class="attachment-filters">
        <legend>{t('Filter attachments')}</legend>
        <label>{t('Minimum size (KiB)')}
          <input type="number" min="0" step="any" bind:value={minSize} oninput={resetPage} aria-invalid={invalidSize} />
        </label>
        <label>{t('Maximum size (KiB)')}
          <input type="number" min="0" step="any" bind:value={maxSize} oninput={resetPage} aria-invalid={invalidSize} />
        </label>
        <label>{t('Modified from')}
          <input type="date" bind:value={modifiedFrom} oninput={resetPage} aria-invalid={invalidDates} />
        </label>
        <label>{t('Modified through')}
          <input type="date" bind:value={modifiedThrough} oninput={resetPage} aria-invalid={invalidDates} />
        </label>
        <button class="secondary" disabled={!hasFilters} onclick={clearFilters}>{t('Clear filters')}</button>
      </fieldset>
      {#if invalidSize || invalidDates}
        <div role="status">
          {#if invalidSize}<p class="modal-error">{t('Enter non-negative sizes, with the minimum no larger than the maximum.')}</p>{/if}
          {#if invalidDates}<p class="modal-error">{t('The end date must be on or after the start date.')}</p>{/if}
        </div>
      {:else if matches.length}
        <ol aria-label={t('Largest Attachments')}>
          {#each matches.slice(0, limit) as item (item.path)}
            <li><button class="backlink" disabled={busy} onclick={() => onopen(item.path)}>
              <span><strong>{item.path}</strong><small>{bytes.format(item.size)} · {formatDate(item.modifiedAt)}</small></span>
            </button></li>
          {/each}
        </ol>
        {#if limit < matches.length}
          <button class="secondary" onclick={() => { limit += pageSize; }}>{t('Show more')}</button>
        {/if}
      {:else}
        <p class="muted" role="status">{hasFilters ? t('No attachments match these filters.') : t('No attachments found.')}</p>
      {/if}
    {/if}
  {:else}
    <dl>
      <dt>{t('Containing folder')}</dt>
      <dd><button class="secondary" disabled={busy} onclick={() => onreveal(parentPath(path))}>{parentPath(path) || t('Project root')}</button></dd>
      {#if info}
        <dt>{t('Size')}</dt><dd>{bytes.format(info.size)}</dd>
        <dt>{t('Created')}</dt><dd>{formatDate(info.birthtime)}</dd>
        <dt>{t('Modified')}</dt><dd>{formatDate(info.mtime)}</dd>
        <dt>{t('Last accessed')}</dt><dd>{formatDate(info.atime)}</dd>
        <dt>{t('Read-only')}</dt><dd>{info.readonly ? t('Yes') : t('No')}</dd>
      {/if}
    </dl>
    {#if !info && !error}<p class="muted" role="status">{t('Reading file information…')}</p>{/if}
  {/if}
</div>

<style>
  .file-info { overflow-wrap: anywhere; }
  dl { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px 16px; margin: 0; }
  dd { margin: 0; }
  .attachment-filters { margin: 0; min-width: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr)); gap: 8px; border: 1px solid var(--line); }
  .attachment-filters label { display: grid; gap: 4px; min-width: 0; }
  .attachment-filters button { grid-column: 1 / -1; }
  ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 5px; }
  button { justify-self: start; }
  .backlink :is(strong, small) { white-space: normal; overflow-wrap: anywhere; }
</style>
