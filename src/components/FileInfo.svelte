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
      limit = pageSize;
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
      {#if report.attachments.length}
        <ol aria-label={t('Largest Attachments')}>
          {#each report.attachments.slice(0, limit) as item (item.path)}
            <li><button class="backlink" disabled={busy} onclick={() => onopen(item.path)}>
              <span><strong>{item.path}</strong><small>{bytes.format(item.size)}</small></span>
            </button></li>
          {/each}
        </ol>
        {#if limit < report.attachments.length}
          <button class="secondary" onclick={() => { limit += pageSize; }}>{t('Show more')}</button>
        {/if}
      {:else}
        <p class="muted">{t('No attachments found.')}</p>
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
  ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 5px; }
  button { justify-self: start; }
  .backlink :is(strong, small) { white-space: normal; overflow-wrap: anywhere; }
</style>
