<script lang="ts">import { t } from '../lib/i18n.svelte';

  import { untrack } from 'svelte';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import { noteTitle, parentPath } from '../lib/paths';
  import { message } from '../lib/workspace.svelte';
  import type { LocalGraphSnapshot, Workspace } from '../lib/workspace.svelte';

  let { model, path, onopen }: { model: Workspace; path: string; onopen: (path: string) => void } = $props();

  const directions = { incoming: 'Links here', outgoing: 'Linked from here', both: 'Links both ways' };
  let refresh = $state(0);
  let loading = $state(true);
  let error = $state('');
  let snapshot = $state.raw<LocalGraphSnapshot>();

  $effect(() => {
    refresh;
    const selected = path;
    loading = true;
    error = '';
    if (model.indexing) return;
    const run = new AbortController();
    untrack(() => { void load(selected, run.signal); });
    return () => run.abort();
  });

  async function load(selected: string, signal: AbortSignal) {
    try {
      const result = await model.localGraph(selected, signal);
      if (!signal.aborted) snapshot = result;
    } catch (failure) {
      if (!signal.aborted) error = message(failure);
    } finally {
      if (!signal.aborted) loading = false;
    }
  }
</script>

<div class="note-links-toolbar">
  <h3 title={path}>{noteTitle(path)}</h3>
  <button class="icon-button small" aria-label={t("Refresh local graph")} title={t("Refresh local graph")} disabled={model.busy || loading}
    onclick={() => refresh++}><RefreshCw size={15} /></button>
</div>

{#if loading}
  <p class="panel-empty" role="status">{model.indexing ? t('Indexing project…') : t('Loading direct links…')}</p>
{:else if error}
  <p class="panel-empty" role="alert">{error}</p>
{:else if snapshot}
  {#if snapshot.neighbors.length}
    <ul class="backlink-list" aria-label={t("Directly linked notes")}>
      {#each snapshot.neighbors as neighbor (neighbor.path)}
        <li>
          <button class="backlink" disabled={model.busy} title={neighbor.path} onclick={() => onopen(neighbor.path)}>
            <span>
              <strong>{noteTitle(neighbor.path)}</strong>
              <small>{directions[neighbor.direction]}</small>
              <small>{parentPath(neighbor.path) || t('Project root')}</small>
            </span>
          </button>
        </li>
      {/each}
    </ul>
    {#if snapshot.truncated}<p class="panel-empty">{t("Showing the first")} {snapshot.neighbors.length} {t("linked notes.")}</p>{/if}
  {:else}
    <p class="panel-empty">{t("No directly linked notes.")}</p>
  {/if}
  {#if snapshot.skipped}<p class="panel-empty">{t("Some project items could not be indexed.")}</p>{/if}
{/if}

<style>
  h3 { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .9rem; }
  ul { list-style: none; margin: 0; }
</style>
