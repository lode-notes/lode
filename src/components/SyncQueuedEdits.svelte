<script lang="ts">
  import { onMount, type Snippet } from 'svelte';

  let { load, children }: { load: () => Promise<string[] | null>; children: Snippet<[boolean]> } = $props();
  let paths = $state.raw<string[] | null>();
  let failed = $state(false);

  onMount(() => {
    let mounted = true;
    void load().then((result) => {
      if (mounted) paths = result;
    }).catch(() => {
      if (mounted) failed = true;
    });
    return () => { mounted = false; };
  });
</script>

<div role="group" aria-label="Queued local edits">
  {#if failed}
    <p class="muted">Couldn’t check queued local edits. See Sync activity before continuing.</p>
  {:else if paths === null}
    <p class="muted">Open the linked local project to check for queued edits on this device.</p>
  {:else if paths === undefined}
    <p class="muted" role="status">Checking for queued local edits…</p>
  {:else if paths.length}
    <p>These local edits are still waiting to sync:</p>
    <ul aria-label="Edits waiting to sync">
      {#each paths as path (path)}<li>{path}</li>{/each}
    </ul>
  {:else}
    <p class="muted">No local edits are waiting to sync on this device.</p>
  {/if}
</div>
{@render children(!failed && paths === undefined)}
