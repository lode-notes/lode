<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import type { DesktopVault } from '../lib/vault';
  import { fileName, isMarkdown, parentPath } from '../lib/paths';
  import { language, t } from '../lib/i18n.svelte';
  import AttachmentThumbnail from './AttachmentThumbnail.svelte';

  let { vault, path, folder, gallery = false, busy, onreveal, onopen, oninfo, onarchive, oncopy }: {
    vault: DesktopVault;
    path: string;
    folder: boolean;
    gallery?: boolean;
    busy: boolean;
    onreveal: (path: string) => void;
    onopen: (path: string) => void;
    oninfo: (path: string) => void;
    onarchive: (path: string) => void;
    oncopy: (value: string) => Promise<void>;
  } = $props();

  const bytes = $derived(new Intl.NumberFormat(language.current, { style: 'unit', unit: 'byte', unitDisplay: 'long' }));
  const date = $derived(new Intl.DateTimeFormat(language.current, { dateStyle: 'medium', timeStyle: 'short' }));
  const formatDate = (value: Date | null) => value && Number.isFinite(value.getTime()) ? date.format(value) : t('Unavailable');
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
  let view = $state<'grid' | 'details'>(untrack(() => gallery ? 'grid' : 'details'));
  let sort = $state<'size' | 'date'>('size');
  let tileSize = $state(144);
  let checksumJob: AbortController | undefined;
  let checking = $state(false);
  let checksum = $state('');
  let checksumStatus = $state('');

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
    const items = hasFilters ? report.attachments.filter(({ size, modifiedAt }) => {
      if (size < minBytes || size > maxBytes) return false;
      if (!filterByDate) return true;
      if (!modifiedAt) return false;
      const time = modifiedAt.getTime();
      return time >= startTime && time < endTime;
    }) : report.attachments;
    if (sort === 'size') return items;
    return [...items].sort((a, b) =>
      (b.modifiedAt?.getTime() ?? -Infinity) - (a.modifiedAt?.getTime() ?? -Infinity) || a.path.localeCompare(b.path));
  });

  function resetPage() {
    limit = pageSize;
  }

  function clearFilters() {
    minSize = maxSize = undefined;
    modifiedFrom = modifiedThrough = '';
    resetPage();
  }

  onMount(() => {
    if (folder) {
      if (gallery) void scanSizes();
      return;
    }
    const job = new AbortController();
    void vault.fileInfo(path, job.signal).then((result) => {
      if (!job.signal.aborted) info = result;
    }).catch(() => {
      if (!job.signal.aborted) error = t('Could not read file information.');
    });
    return () => job.abort();
  });

  onDestroy(() => {
    scan?.abort();
    checksumJob?.abort();
  });

  async function calculateChecksum() {
    const job = checksumJob = new AbortController();
    checking = true;
    checksum = checksumStatus = '';
    try {
      const value = await vault.attachmentChecksum(path, job.signal);
      if (!job.signal.aborted) checksum = value;
    } catch {
      if (!job.signal.aborted) checksumStatus = t('Could not calculate the checksum.');
    } finally {
      if (checksumJob === job) {
        checksumJob = undefined;
        checking = false;
      }
    }
  }

  async function copyChecksum() {
    try {
      await oncopy(checksum);
      checksumStatus = t('Checksum copied.');
    } catch {
      checksumStatus = t('Could not copy the checksum.');
    }
  }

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
    <p class="muted">{t('Browse attachments in this folder and its subfolders.')}</p>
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
      <div class="view-controls">
        <div class="view-buttons" role="group" aria-label={t('Attachment view')}>
          <button class="secondary" aria-pressed={view === 'grid'} onclick={() => { view = 'grid'; resetPage(); }}>{t('Grid')}</button>
          <button class="secondary" aria-pressed={view === 'details'} onclick={() => { view = 'details'; resetPage(); }}>{t('Details')}</button>
        </div>
        <label>{t('Sort by')}
          <select bind:value={sort} onchange={resetPage}>
            <option value="size">{t('Size (largest first)')}</option>
            <option value="date">{t('Modified date (newest first)')}</option>
          </select>
        </label>
        {#if view === 'grid'}
          <label>{t('Tile size')}<input type="range" min="96" max="240" step="12" bind:value={tileSize} /></label>
        {/if}
      </div>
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
        {#key report}
          <ol class:grid={view === 'grid'} style:--tile-size={`${tileSize}px`}
            aria-label={gallery || sort === 'date' || view === 'grid' ? t('Attachments') : t('Largest Attachments')}>
            {#each matches.slice(0, limit) as item (item.path)}
              <li>
                <button class="backlink" disabled={busy} onclick={() => onopen(item.path)} title={item.path}>
                  {#if view === 'grid'}<AttachmentThumbnail {vault} path={item.path} size={item.size} />{/if}
                  <span><strong>{view === 'grid' ? fileName(item.path) : item.path}</strong><small>{bytes.format(item.size)} · {formatDate(item.modifiedAt)}</small></span>
                </button>
                <button class="secondary info-button" disabled={busy} onclick={() => oninfo(item.path)}
                  aria-label={t('File Info for {path}', { path: item.path })}>{t('File Info')}</button>
              </li>
            {/each}
          </ol>
        {/key}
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
    {#if info && !isMarkdown(path)}
      <div class="view-controls">
        {#if vault.storageCapabilities.fingerprintAttachments}
          <button class="secondary" disabled={busy || checking} onclick={calculateChecksum}>{t('Calculate SHA-256')}</button>
        {/if}
        <button class="secondary" disabled={busy} onclick={() => onarchive(path)}>{t('Review archive')}</button>
      </div>
      {#if checking}<p class="muted" role="status">{t('Calculating checksum…')}</p>{/if}
      {#if checksum}
        <p>{t('SHA-256')}: <code>{checksum}</code></p>
        <button class="secondary" onclick={copyChecksum}>{t('Copy checksum')}</button>
      {/if}
      {#if checksumStatus}<p role="status">{checksumStatus}</p>{/if}
    {/if}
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
  li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px; min-width: 0; }
  .view-controls, .view-buttons { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; }
  .view-controls label { display: grid; gap: 4px; }
  [aria-pressed='true'] { border-color: var(--accent); background: var(--highlight); }
  .grid { grid-template-columns: repeat(auto-fill, min(100%, var(--tile-size))); gap: 10px; }
  .grid li { grid-template-columns: minmax(0, 1fr); align-content: start; padding: 4px; border: 1px solid var(--line); border-radius: 7px; }
  .grid .backlink { display: grid; grid-template-columns: minmax(0, 1fr); justify-self: stretch; padding: 0; overflow: hidden; }
  .grid .backlink > span { padding: 4px; }
  .info-button { font-size: 0.85em; }
  button { justify-self: start; }
  .backlink :is(strong, small) { white-space: normal; overflow-wrap: anywhere; }
</style>
