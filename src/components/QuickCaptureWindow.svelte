<script lang="ts">
  import { onMount } from 'svelte';
  import { emitTo } from '@tauri-apps/api/event';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { t } from '../lib/i18n.svelte';
  import { message, quickCapturePath } from '../lib/workspace.svelte';
  import { captureWindowPrefix, captureWindowReply, captureWindowRequest, type CaptureDestination, type CaptureWindowReply } from '../lib/capture-window';

  const window = getCurrentWindow();
  const owner = window.label.slice(captureWindowPrefix.length);
  let destination = $state<CaptureDestination | null>();
  let text = $state('');
  let pending = $state('');
  let pinned = $state(false);
  let changingPin = $state(false);
  let error = $state('');
  let pinError = $state('');
  let saved = $state('');
  let field: HTMLTextAreaElement;

  onMount(() => {
    field.focus();
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void window.listen<CaptureWindowReply>(captureWindowReply, ({ payload }) => {
      if ('destination' in payload) {
        destination = payload.destination;
      } else if (payload.id === pending) {
        pending = '';
        if ('error' in payload) error = payload.error;
        else {
          saved = payload.path;
          text = '';
        }
      }
    }).then(async (stop) => {
      if (disposed) return stop();
      unlisten = stop;
      await emitTo(owner, captureWindowRequest, null);
    }).catch((cause) => { error = message(cause); });
    return () => { disposed = true; unlisten?.(); };
  });

  async function togglePin() {
    changingPin = true;
    pinError = '';
    try {
      await window.setAlwaysOnTop(!pinned);
      pinned = !pinned;
    } catch (cause) { pinError = message(cause); }
    finally { changingPin = false; }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!destination || !text.trim() || pending) return;
    error = saved = '';
    pending = crypto.randomUUID();
    try {
      await emitTo(owner, captureWindowRequest, { id: pending, project: destination.key, text });
    } catch (cause) {
      pending = '';
      error = message(cause);
    }
  }
</script>

<form class="modal-form capture-window" onsubmit={save}>
  <header>
    <label for="capture-window-text">{t('Capture text')}</label>
    <button type="button" class="secondary" aria-pressed={pinned} disabled={changingPin} onclick={togglePin}>
      {t('Always on top')}
    </button>
  </header>
  <textarea id="capture-window-text" bind:this={field} bind:value={text} placeholder={t('Capture a thought…')} readonly={!!pending} required
    onkeydown={(event) => {
      if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }}></textarea>
  <footer>
    <button type="submit" class="primary" disabled={!destination || !text.trim() || !!pending}>
      {t('Save capture')}
    </button>
    <span class="muted">
      {destination ? `${destination.name} / ${quickCapturePath}` : destination === null ? t('Open a project first.') : t('Connecting to project…')}
    </span>
  </footer>
  {#if pinError || error}<p role="alert">{pinError || error}</p>{/if}
  {#if saved}<p class="muted" role="status">{t('Saved to {path}', { path: saved })}</p>{/if}
</form>

<style>
  .capture-window { height: 100dvh; padding: 12px; display: flex; flex-direction: column; }
  header, footer { display: flex; gap: 10px; justify-content: space-between; align-items: center; }
  footer span { min-width: 0; overflow-wrap: anywhere; }
  button { flex: none; }
  button[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
  textarea { flex: 1; min-height: 4em; resize: none; }
</style>
