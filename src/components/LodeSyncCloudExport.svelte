<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { onMount } from 'svelte';

  let { projectId, name, mobile = false, label = 'Download whole project as ZIP', disabled, onbusy }: {
    projectId: string;
    name: string;
    mobile?: boolean;
    label?: string;
    disabled: boolean;
    onbusy: (busy: boolean) => void;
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
    notice = error = '';
    onbusy(true);
    try {
      const saved = await request<string | null>('export_cloud_project');
      if (saved) notice = mobile ? saved : 'Project ZIP saved.';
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
        notice = 'Download paused. Resume to continue from the saved files.';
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
    <button class="secondary" disabled={disabled || busy || progress?.running} onclick={save}>
      {progress?.resumable && !progress.running ? 'Resume ZIP download' : label}
    </button>
    {#if progress?.cancellable}
      <button class="secondary" disabled={pausing} onclick={pause}>Cancel download</button>
    {/if}
  </div>
  {#if progress?.running && progress.resumable}
    {#if progress.totalFiles > 0}
      <progress aria-label="Project files downloaded" max={progress.totalFiles} value={progress.files}></progress>
    {/if}
    <p class="muted">{progress.files} of {progress.totalFiles} files · {size(progress.bytes)} downloaded</p>
  {/if}
  {#if busy || progress?.running || notice}
    <p role="status">{notice || (progress?.saving ? 'Saving the project ZIP…'
      : progress?.resumable ? 'Downloading the project ZIP…' : 'Preparing the project ZIP…')}</p>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</div>
