<script lang="ts">
  import type { VaultChange } from '../lib/vault-change';
  import { t } from '../lib/i18n.svelte';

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
  <section class="change-review" aria-label={t('Affected file preview')}>
    <label>{t('Review affected files ({count})', { count })}
      <select bind:value={file}>
        {#each change.updates as { path } (path)}<option value={path}>{t('Edit — {path}', { path })}</option>{/each}
        {#each change.archives ?? [] as { path } (path)}<option value={path}>{t('Move to trash — {path}', { path })}</option>{/each}
      </select>
    </label>
    {#if update}
      <div class="change-text">
        <label>{t('Before')}<textarea rows="8" readonly value={update.previous}></textarea></label>
        <label>{t('After')}<textarea rows="8" readonly value={update.markdown}></textarea></label>
      </div>
    {:else if archive}
      {#if 'text' in archive}
        <label>{t('Original to be archived')}<textarea rows="8" readonly value={archive.text}></textarea></label>
      {:else if 'fingerprint' in archive && archive.keep}
        <p>{t('Move {path} to Lode Trash. Keep {keep}.', { path: archive.path, keep: archive.keep })}</p>
      {:else}
        <p>{t('Move {path} to Lode Trash.', { path: archive.path })}</p>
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
