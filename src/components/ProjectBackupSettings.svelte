<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { onMount, tick } from 'svelte';
  import { language, t } from '../lib/i18n.svelte';
  import { uiErrorMessage } from '../lib/ui-error-message';

  type Archive = { path: string; at: number; excludedCount: number };
  type Schedule = {
    id: string; source: string; destination: string; active: boolean; days: number; keep: number;
    includeAttachments: boolean;
    next: number; retry?: number; missed: number; lastAttempt?: number; error?: string; cleanupError?: string; archives: Archive[];
  };
  type Preview = {
    name: string; paths: string[]; excluded: string[]; excludedCount: number;
    includeAttachments: boolean | null;
    cloudOnly: string[]; cloudReportError?: string;
  };
  type Action = { kind: string; [key: string]: unknown };

  let { root, synced, flush, openRestored, openSync }: {
    root?: string; synced?: boolean; flush: (root: string) => Promise<boolean>;
    openRestored: (path: string) => Promise<void>; openSync: () => void;
  } = $props();

  let schedules = $state<Schedule[]>([]);
  let error = $state('');
  let status = $state('');
  let busy = $state(false);
  let includeAttachments = $state(true);
  let preview = $state<Preview>();
  let restored = $state('');
  let restoreName = $state('');
  let filter = $state('');
  let shown = $state(100);
  let previewFilter = $state<HTMLInputElement>();
  const filtered = $derived(preview?.paths.filter((path) => path.toLowerCase().includes(filter.trim().toLowerCase())) ?? []);
  const date = (at: number) => new Date(at * 1000).toLocaleString(language.current);
  const name = (path: string) => path.split(/[/\\]/).filter(Boolean).at(-1) ?? path;
  const request = <T,>(action: Action) => {
    const dialogTitle = action.kind === 'pickZip' ? t('Open a project ZIP')
      : action.kind === 'restore' ? t('Choose where to restore the new folder')
      : action.kind === 'setUp' || action.kind === 'changeDestination' ? t('Choose a folder for project backups')
      : undefined;
    return invoke<T>('project_backups', { action, dialogTitle, zipFilter: action.kind === 'pickZip' ? t('ZIP archive') : undefined });
  };

  async function refresh() {
    if (busy) return;
    try { schedules = await request<Schedule[]>({ kind: 'list' }); }
    catch (failure) { error = uiErrorMessage(failure); }
  }

  onMount(() => {
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      clearInterval(timer);
      if (preview) void request({ kind: 'closePreview' }).catch(() => {});
    };
  });

  async function perform(action: Action, source?: string) {
    if (busy) return;
    busy = true;
    error = status = '';
    let focusPreview = false;
    try {
      if (source && !await flush(source)) {
        error = t('Save or resolve your open note changes before starting the backup.');
        return;
      }
      if (action.kind === 'pickZip' || action.kind === 'preview') {
        const result = await request<Preview | null>(action);
        if (result) {
          preview = result;
          restoreName = result.name;
          filter = restored = '';
          shown = 100;
          focusPreview = true;
        }
      } else if (action.kind === 'restore') {
        const result = await request<string | null>(action);
        if (result) {
          preview = undefined;
          restored = result;
        }
      } else {
        const result = await request<Schedule[] | null>(action);
        if (result) {
          schedules = result;
          if (action.kind === 'update') status = t('Backup schedule saved.');
        }
      }
    } catch (failure) { error = uiErrorMessage(failure); }
    finally {
      busy = false;
      if (focusPreview) {
        await tick();
        previewFilter?.focus();
      }
    }
  }

  function update(schedule: Schedule, change: Partial<Pick<Schedule, 'days' | 'keep' | 'active' | 'includeAttachments'>>) {
    void perform({ kind: 'update', id: schedule.id, days: schedule.days, keep: schedule.keep, active: schedule.active, ...change });
  }

  function closePreview() {
    preview = undefined;
    void request({ kind: 'closePreview' }).catch(() => {});
  }
</script>

<fieldset class="palette-group">
  <legend>{t('Project ZIP backups')}</legend>
  <p class="muted setting-description">{t('Back up notes and attachments saved on this device, including files Git has never committed. Choose a separate drive or a network folder on another machine to protect against disk loss.')}</p>
  <p class="muted setting-description">{t('Scheduled backups run while Lode is open or running in the tray. If a run is missed, Lode makes one catch-up ZIP when it can.')}</p>
  {#if synced}
    <p class="muted setting-description">{t('ZIPs can only include attachments saved on this device. For cloud-only files, use Download the current cloud copy in Lode Sync.')}
      <button class="secondary" onclick={openSync}>{t('Open Lode Sync')}</button>
    </p>
  {/if}
  <div class="layout-controls">
    {#if root && !schedules.some((schedule) => schedule.source === root)}
      <button class="primary" disabled={busy} onclick={() => root && perform({ kind: 'setUp', root, includeAttachments }, root)}>{t('Choose backup folder…')}</button>
      <label><input type="checkbox" disabled={busy} bind:checked={includeAttachments} /> {t('Include attachments')}</label>
      <span class="muted">{t('Starts with a backup now, then daily. Keeps 7 copies.')}</span>
    {:else if !root && !schedules.length}
      <span class="muted">{t('Open a project to set up scheduled backups.')}</span>
    {/if}
    <button class="secondary" disabled={busy} onclick={() => perform({ kind: 'pickZip' })}>{t('Restore from ZIP…')}</button>
  </div>
  <p class="muted setting-description">{t('Turn off Include attachments to back up only Markdown notes. New ZIPs count toward the same copy limit.')}</p>

  {#if busy}<p role="status">{t('Working…')}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if restored}
    <p role="status">{t('Restored to a new folder:')} <bdi>{restored}</bdi></p>
    <button class="primary" onclick={async () => {
      try { await openRestored(restored); } catch (failure) { error = uiErrorMessage(failure); }
    }}>{t('Open restored folder')}</button>
  {/if}
  {#if preview}
    <fieldset class="palette-group" disabled={busy}>
      <legend>{t('Archive preview')}</legend>
      {#if preview.includeAttachments === false}<p>{t('Markdown notes only. Attachments are not in this ZIP.')}</p>{/if}
      <p>{t('Verified entries:')} {preview.paths.length}</p>
      <label>{t('Filter archive paths')} <input type="search" bind:this={previewFilter} bind:value={filter} oninput={() => shown = 100} /></label>
      <ul>
        {#each filtered.slice(0, shown) as path (path)}<li><bdi>{path}</bdi></li>{/each}
      </ul>
      {#if filtered.length > shown}<button class="secondary" onclick={() => shown += 100}>{t('Show more paths')}</button>{/if}
      {#if preview.excludedCount}
        <details>
          <summary>{t('Excluded by archive rules:')} {preview.excludedCount}</summary>
          <ul>{#each preview.excluded as path (path)}<li><bdi>{path}</bdi></li>{/each}</ul>
          {#if preview.excludedCount > preview.excluded.length}<p>{t('The list is limited to the first 20,000 exclusions.')}</p>{/if}
        </details>
      {/if}
      {#if preview.cloudOnly.length}
        <details>
          <summary>{t('Known cloud-only attachments outside this ZIP:')} {preview.cloudOnly.length}</summary>
          <ul>{#each preview.cloudOnly as path (path)}<li><bdi>{path}</bdi></li>{/each}</ul>
        </details>
      {/if}
      {#if preview.cloudReportError}<p>{t('Could not list cloud-only attachments: {reason}', { reason: uiErrorMessage(preview.cloudReportError) })}</p>{/if}
      <form class="layout-controls" onsubmit={(event) => {
        event.preventDefault();
        void perform({ kind: 'restore', name: restoreName.trim() });
      }}>
        <label>{t('New folder name')} <input bind:value={restoreName} required /></label>
        <button class="primary" type="submit">{t('Restore to a new folder…')}</button>
        <button class="secondary" type="button" onclick={closePreview}>{t('Close preview')}</button>
      </form>
    </fieldset>
  {/if}

  {#each schedules as schedule (schedule.id)}
    {@const last = schedule.archives[0]}
    <fieldset class="palette-group" disabled={busy}>
      <legend>{name(schedule.source)}</legend>
      <p class="muted"><bdi>{schedule.source}</bdi> → <bdi>{schedule.destination}</bdi></p>
      {#if last}
        <p>{t('Last verified ZIP:')} {date(last.at)} · <bdi>{name(last.path)}</bdi>
          {#if last.excludedCount} · {t('Exclusions:')} {last.excludedCount}{/if}
        </p>
      {:else}
        <p>{t('No verified ZIP yet.')}</p>
      {/if}
      <p>
        {#if schedule.active}{t('Next attempt:')} {date(schedule.retry ?? schedule.next)}
        {:else}{t('Schedule paused.')}{/if}
        · {t('Missed runs:')} {schedule.missed}
      </p>
      {#if schedule.error}<p role="status">{t('Latest attempt failed:')} {schedule.lastAttempt ? date(schedule.lastAttempt) : ''} · {uiErrorMessage(schedule.error)}</p>{/if}
      {#if schedule.cleanupError}<p role="status">{uiErrorMessage(schedule.cleanupError)}</p>{/if}
      <div class="layout-controls">
        <button class="primary" onclick={() => perform({ kind: 'run', id: schedule.id }, schedule.source)}>{t('Back up now')}</button>
        <button class="secondary" onclick={() => perform({ kind: 'changeDestination', id: schedule.id }, schedule.source)}>{t('Change destination…')}</button>
        <button class="secondary" onclick={() => update(schedule, { active: !schedule.active })}>
          {schedule.active ? t('Pause schedule') : t('Resume schedule')}
        </button>
        <label>{t('Back up')} <select value={schedule.days} onchange={(event) => update(schedule, { days: Number(event.currentTarget.value) })}>
          <option value={1}>{t('Daily')}</option>
          <option value={7}>{t('Weekly')}</option>
        </select></label>
        <label><input type="checkbox" checked={schedule.includeAttachments}
          onclick={(event) => {
            event.preventDefault();
            update(schedule, { includeAttachments: !schedule.includeAttachments });
          }} /> {t('Include attachments')}</label>
        <label>{t('Verified copies to keep')} <input type="number" min="2" max="99" value={schedule.keep}
          onchange={(event) => {
            const input = event.currentTarget;
            if (input.checkValidity() && input.value) update(schedule, { keep: input.valueAsNumber });
            else input.value = String(schedule.keep);
          }} /></label>
      </div>
      {#if last}
        <details>
          <summary>{t('Browse verified ZIPs')}</summary>
          <ul>
            {#each schedule.archives as archive (archive.path)}
              <li><button class="secondary" onclick={() => perform({ kind: 'preview', id: schedule.id, path: archive.path })}>
                {t('Preview ZIP')} · {date(archive.at)}
              </button> <bdi>{name(archive.path)}</bdi></li>
            {/each}
          </ul>
        </details>
      {/if}
    </fieldset>
  {/each}
</fieldset>
