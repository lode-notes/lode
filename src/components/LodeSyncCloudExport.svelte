<script lang="ts">import { t } from '../lib/i18n.svelte';

  import { invoke } from '@tauri-apps/api/core';
  import { onMount } from 'svelte';
  import SettingsBackButton from './SettingsBackButton.svelte';
  import SyncQueuedEdits from './SyncQueuedEdits.svelte';
  import { downloadCloudCopy } from '../lib/sync-recovery';

  let { projectId, name, mobile = false, disabled, onbusy, queuedEdits }: {
    projectId: string;
    name: string;
    mobile?: boolean;
    disabled: boolean;
    onbusy: (busy: boolean) => void;
    queuedEdits: () => Promise<string[] | null>;
  } = $props();

  type Progress = {
    running: boolean;
    resumable: boolean;
    cancellable: boolean;
    saving: boolean;
    files: number;
    totalFiles: number;
    bytes: number;
  };

  let progress = $state.raw<Progress | null>();
  let busy = $state(false);
  let pausing = $state(false);
  let reviewing = $state(false);
  let notice = $state('');
  let error = $state('');
  let mounted = true;
  let statusRequest = 0;

  const format = new Intl.NumberFormat();
  const size = (bytes: number) => `${format.format(bytes)} ${bytes === 1 ? 'byte' : 'bytes'}`;
  const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : typeof error === 'string' ? error : fallback;

  function request<T>(type: 'export_cloud_project' | 'cloud_export_status' | 'cancel_cloud_export') {
    return invoke<T>(mobile ? 'lode_sync_mobile' : 'lode_sync_project', {
      action: { type, ...(mobile ? { project: projectId } : { projectId }), ...(type === 'export_cloud_project' ? { name } : {}) },
    });
  }

  async function refresh() {
    const current = ++statusRequest;
    try {
      const next = await request<Progress | null>('cloud_export_status');
      if (mounted && current === statusRequest) progress = next;
    } catch {
      // Status is optional while a request is pending; the download reports its own errors.
    }
  }

  onMount(() => {
    void refresh();
    return () => {
      mounted = false;
      if (busy) onbusy(false);
    };
  });

  $effect(() => {
    if (!busy && !progress?.running) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function poll() {
      await refresh();
      if (!stopped) timer = setTimeout(poll, 300);
    }
    timer = setTimeout(poll, 300);
    return () => { stopped = true; clearTimeout(timer); };
  });

  async function save() {
    if (disabled || busy || progress?.running) return;
    busy = true;
    reviewing = false;
    notice = error = '';
    onbusy(true);
    try {
      const saved = await request<string | null>('export_cloud_project');
      if (saved) notice = mobile ? saved : t('Project ZIP saved.');
    } catch (failure) {
      error = message(failure, 'Lode Sync could not download this project.');
    } finally {
      if (mounted) {
        progress = null;
        busy = false;
        pausing = false;
        onbusy(false);
        await refresh();
      }
    }
  }

  async function pause() {
    if (pausing) return;
    pausing = true;
    try {
      if (await request<boolean>('cancel_cloud_export')) {
        notice = t('Download paused. Resume to continue from the saved files.');
      }
    } catch (failure) {
      error = message(failure, 'Lode Sync could not pause this download.');
    } finally {
      await refresh();
      pausing = false;
    }
  }
</script>

<div class="modal-form">
  <div class="actions">
    {#if !reviewing}
      <button class="secondary" disabled={disabled || busy || progress?.running} onclick={() => { reviewing = true; notice = error = ''; }}>
        {progress?.resumable && !progress.running ? t('Resume ZIP download') : downloadCloudCopy}
      </button>
    {/if}
    {#if progress?.cancellable}
      <button class="secondary" disabled={pausing} onclick={pause}>{t("Cancel download")}</button>
    {/if}
  </div>
  {#if reviewing}
    <section class="modal-form" aria-label={downloadCloudCopy}>
      <p><strong>{name}</strong> · {progress?.resumable ? t('Resume the saved cloud snapshot.') : t('Download the latest files saved to Sync.')}</p>
      <p>{t('The ZIP contains synced notes, folders, and attachments, including files not stored on this device. Queued local edits stay in the original project and aren’t included.')}</p>
      <p class="muted">{t("Requires an internet connection.")} {mobile ? t('Choose where to save the ZIP when the download is ready.') : t('Choose the ZIP name and location in the save dialog.')}</p>
      <SyncQueuedEdits load={queuedEdits}>
        {#snippet children(checking)}
          <div class="actions">
            <button class="primary" disabled={disabled || busy || checking || progress?.running} onclick={save}>
              {mobile ? progress?.resumable ? t('Resume download') : t('Download ZIP') : t('Choose where to save the ZIP')}
            </button>
            <SettingsBackButton label={t("Cancel download review")} onclick={() => { reviewing = false; }} />
          </div>
        {/snippet}
      </SyncQueuedEdits>
    </section>
  {/if}
  {#if progress?.running && progress.resumable}
    {#if progress.totalFiles > 0}
      <progress aria-label={t('Project files downloaded')} max={progress.totalFiles} value={progress.files}></progress>
    {/if}
    <p class="muted">{progress.files} {t("of")} {progress.totalFiles} {t("files ·")} {size(progress.bytes)} {t("downloaded")}</p>
  {/if}
  {#if busy || progress?.running || notice}
    <p role="status">{notice || (progress?.saving ? t('Saving the project ZIP…')
      : progress?.resumable ? t('Downloading the project ZIP…') : t('Preparing the project ZIP…'))}</p>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</div>
