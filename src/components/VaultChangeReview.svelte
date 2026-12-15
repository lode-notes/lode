<script lang="ts">
  import type { VaultChange } from '../lib/vault-change';

  let { change }: { change: VaultChange } = $props();
  let file = $state('');
  const update = $derived(change.updates.find(({ path }) => path === file));
  const archive = $derived(change.archives?.find(({ path }) => path === file));
  const count = $derived(change.updates.length + (change.archives?.length ?? 0));

  $effect(() => {
    if (!update && !archive) file = change.updates[0]?.path ?? change.archives?.[0]?.path ?? '';
  });
</script>

{#if count}
  <section class="change-review" aria-label="Affected file preview">
    <label>Review affected files ({count})
      <select bind:value={file}>
        {#each change.updates as { path } (path)}<option value={path}>Edit — {path}</option>{/each}
        {#each change.archives ?? [] as { path } (path)}<option value={path}>Move to trash — {path}</option>{/each}
      </select>
    </label>
    {#if update}
      <div class="change-text">
        <label>Before<textarea rows="8" readonly value={update.previous}></textarea></label>
        <label>After<textarea rows="8" readonly value={update.markdown}></textarea></label>
      </div>
    {:else if archive}
      {#if 'text' in archive}
        <label>Original to be archived<textarea rows="8" readonly value={archive.text}></textarea></label>
      {:else if 'fingerprint' in archive && archive.keep}
        <p>Move <strong>{archive.path}</strong> to Lode Trash. Keep <strong>{archive.keep}</strong>.</p>
      {:else}
        <p>Move <strong>{archive.path}</strong> to Lode Trash.</p>
      {/if}
    {/if}
  </section>
{/if}

<style>
  .change-review, .change-review label { display: grid; gap: 5px; min-width: 0; width: 100%; }
  .change-text { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr)); gap: 8px; }
  select, textarea { width: 100%; min-width: 0; }
  textarea { font-family: var(--mono, monospace); font-size: .8rem; }
  p { overflow-wrap: anywhere; }
</style>
