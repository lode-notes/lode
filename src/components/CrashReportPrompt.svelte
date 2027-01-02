<script lang="ts">
  import { onMount } from 'svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { t } from '../lib/i18n.svelte';

  type Pending = { id: string; report: { app_version: string; os: string; os_version: string; category: string; stack: string[] } };
  let pending = $state<Pending | null>(null);
  let busy = $state(false);
  let error = $state(false);
  let dialog: HTMLDialogElement;

  async function refresh() {
    pending = await invoke<Pending | null>('crash_report_pending');
    if (pending && !dialog.open) dialog.showModal();
    else if (!pending) dialog.close();
  }
  async function decide(consent: boolean) {
    if (!pending || busy) return;
    busy = true;
    error = false;
    try {
      await invoke('crash_report_decide', { id: pending.id, consent });
      if (consent) void invoke('crash_report_send').catch(() => {});
      await refresh();
    } catch { error = true; }
    finally { busy = false; }
  }
  onMount(() => {
    void refresh().catch(() => {});
    // Retry only records with persisted, explicit consent, including after restart.
    const retry = () => { void invoke('crash_report_send').catch(() => {}); };
    retry();
    window.addEventListener('online', retry);
    const timer = window.setInterval(retry, 300_000);
    return () => { window.clearInterval(timer); window.removeEventListener('online', retry); };
  });
</script>

<dialog bind:this={dialog} aria-labelledby="crash-report-title" oncancel={(event) => { event.preventDefault(); }}>
  <header class="modal-heading"><h2 id="crash-report-title">{t('Lode stopped unexpectedly')}</h2></header>
  <div class="modal-form">
    <p>{t('Send this crash report to support@lodenotes.com? Nothing is sent unless you choose Send report.')}</p>
    <p>{t('The report includes only the app version, operating system version, error category and stack frame categories. It excludes filenames, folder paths, note contents, project names, URLs, credentials, recovery keys and memory dumps.')}</p>
    <p>{t('Sending this report is allowed even in Offline mode. If there is no connection, it stays on this device and retries when Lode is open. This permission applies only to this report.')}</p>
    {#if pending}<details><summary>{t('Report data')}</summary><pre>{JSON.stringify(pending.report, null, 2)}</pre></details>{/if}
    {#if error}<p role="alert">{t('Could not save your crash report choice. Please try again.')}</p>{/if}
    <div class="actions">
      <button disabled={busy} onclick={() => decide(false)}>{t('Do not send')}</button>
      <button class="primary" disabled={busy} onclick={() => decide(true)}>{t('Send report')}</button>
    </div>
  </div>
</dialog>

<style>
  dialog { max-width: 36rem; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; }
  .actions { display: flex; justify-content: flex-end; gap: .75rem; }
</style>
