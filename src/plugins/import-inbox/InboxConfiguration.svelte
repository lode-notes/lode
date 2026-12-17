<script lang="ts">
  import { untrack } from 'svelte';
  import InboxRules from './InboxRules.svelte';
  import type { InboxSession } from './session.svelte';

  let { session, configuring = $bindable(false), showRules = false }: {
    session: InboxSession; configuring?: boolean; showRules?: boolean;
  } = $props();
  let folder = $state(untrack(() => session.settings.folder || 'Import Inbox'));
  let rulesOpen = $state(untrack(() => showRules));
  let error = $state('');
  const locked = $derived(session.busy || Boolean(session.activePath) || session.batch || configuring);

  async function watch(event: SubmitEvent) {
    event.preventDefault();
    configuring = true;
    error = '';
    try {
      await session.watch(folder);
      folder = session.settings.folder;
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { configuring = false; }
  }

  function togglePause() {
    error = '';
    try { session.setPaused(!session.settings.paused); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<form class="inbox-tools" onsubmit={watch}>
  <label>Watched folder <input bind:value={folder} placeholder="Project-relative path" required disabled={locked} /></label>
  <button type="submit" class="primary" disabled={locked || !folder.trim()}>{session.settings.folder ? 'Update folder' : 'Watch folder'}</button>
  {#if session.settings.folder}
    <button type="button" class="secondary" disabled={locked} onclick={togglePause}>
      {session.settings.paused ? 'Resume watching' : 'Pause watching'}
    </button>
  {/if}
  {#if !showRules}
    <button type="button" class="secondary" aria-expanded={rulesOpen} onclick={() => rulesOpen = !rulesOpen}>Conversion rules</button>
  {/if}
</form>
{#if session.error}<p class="modal-error" role="alert">{session.error}</p>{/if}
{#if error}<p class="modal-error" role="alert">{error}</p>{/if}
{#if rulesOpen}<InboxRules {session} />{/if}

<style>
  .inbox-tools { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; }
  label { display: grid; gap: 4px; min-width: 0; }
  input { max-width: 100%; }
</style>
