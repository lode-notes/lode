<script lang="ts">
  import { untrack } from 'svelte';
  import { loadBuiltInSettings, saveBuiltInSettings } from '../lib/built-in-settings';
  import type { SettingsKind } from '../lib/built-in-settings';

  let { kind, project, onsave }: {
    kind: SettingsKind; project: string | null; onsave: () => void;
  } = $props();
  const initial = untrack(() => project);
  let journal = $state(loadBuiltInSettings(initial, 'journal'));
  let relationships = $state(loadBuiltInSettings(initial, 'relationships'));
  let status = $state('');
  let error = $state('');

  function run(action: () => void) {
    status = error = '';
    try { action(); onsave(); status = 'Settings saved.'; }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    run(() => {
      if (kind === 'journal') saveBuiltInSettings(project, kind, journal);
      if (kind === 'relationships') {
        const fields = new Set(['up', 'down', 'prev', 'next', 'same']);
        for (const field of ['up', 'down', 'prev', 'next', 'same'] as const) {
          const name = relationships[field].trim().toLowerCase();
          if (!name || /[\r\n\0]/u.test(name) || (name !== field && fields.has(name))) {
            throw new Error('Use a distinct property name for each relationship.');
          }
          fields.add(name);
          relationships[field] = name;
        }
        saveBuiltInSettings(project, kind, relationships);
      }
    });
  }
</script>

<form class="plugin-fields" onsubmit={save}>
  {#if kind === 'journal'}
    {#each ['daily', 'weekly'] as period (period)}
      {@const key = period as 'daily' | 'weekly'}
      <fieldset class="plugin-fields">
        <legend>{key === 'daily' ? 'Daily notes' : 'Weekly notes'}</legend>
        <label>Folder <input bind:value={journal[key].folder} maxlength="240" placeholder="Project root" /></label>
        <label>Filename pattern <input bind:value={journal[key].pattern} maxlength="120" required /></label>
        <small>Use {key === 'daily' ? '{year}, {month}, and {day}' : '{year} and {week}'}.</small>
        <label>Template path <input bind:value={journal[key].template} maxlength="240" placeholder="Use the default template" /></label>
      </fieldset>
    {/each}
  {:else if kind === 'relationships'}
    <label>Parent property <input bind:value={relationships.up} maxlength="120" required /></label>
    <label>Child property <input bind:value={relationships.down} maxlength="120" required /></label>
    <label>Previous note property <input bind:value={relationships.prev} maxlength="120" required /></label>
    <label>Next note property <input bind:value={relationships.next} maxlength="120" required /></label>
    <label>Peer property <input bind:value={relationships.same} maxlength="120" required /></label>
  {/if}
  <button type="submit" class="primary">Save settings</button>
</form>

{#if error}<p class="modal-error" role="alert">{error}</p>{/if}
{#if status}<p role="status">{status}</p>{/if}

<style>
  .plugin-fields { display: grid; gap: 8px; min-width: 0; }
  .plugin-fields label { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .plugin-fields input { max-width: 100%; }
  .plugin-fields fieldset { padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
</style>
