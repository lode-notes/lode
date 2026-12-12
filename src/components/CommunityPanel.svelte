<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { PluginPanelView } from '@lode/plugin-sdk';
  import { message } from '../lib/workspace.svelte';

  let { run }: {
    run: (action: string | null, state: string | null, request: AbortController) => Promise<PluginPanelView | null>;
  } = $props();

  let view = $state.raw<PluginPanelView>();
  let pending = $state.raw<AbortController>();
  let error = $state('');
  let content: HTMLDivElement;

  onMount(() => {
    void activate(null);
    return () => { pending?.abort(); pending = undefined; };
  });

  async function activate(action: string | null) {
    if (pending) return;
    const request = new AbortController();
    pending = request;
    error = '';
    try {
      const next = await run(action, view?.state ?? null, request);
      if (pending !== request) return;
      if (!next) throw new Error('The panel stopped or timed out.');
      view = next;
      if (action !== null) {
        await tick();
        if (pending === request) content.focus({ preventScroll: true });
      }
    } catch (problem) {
      if (pending === request) error = message(problem);
    } finally {
      if (pending === request) pending = undefined;
    }
  }
</script>

<div class="modal-form community-panel" bind:this={content} tabindex="-1">
  {#if pending}
    <p class="muted" role="status">{view ? 'Updating panel…' : 'Opening panel…'}</p>
  {/if}
  {#if error}
    <p class="panel-error" role="alert">{error}</p>
    {#if !view}<button type="button" class="secondary" onclick={() => activate(null)}>Retry</button>{/if}
  {/if}
  {#if view}
    {#each view.blocks as block}
      {#if block.type === 'heading'}
        <h3>{block.text}</h3>
      {:else if block.type === 'text'}
        <p class="panel-text">{block.text}</p>
      {:else}
        <button type="button" class="secondary" aria-disabled={!!pending} onclick={() => activate(block.action)}>{block.label}</button>
      {/if}
    {:else}
      <p class="muted">Empty panel.</p>
    {/each}
  {/if}
</div>

<style>
  .community-panel { gap: 12px; overflow-wrap: anywhere; }
  h3 { margin: 0; font-size: 1.1rem; }
  .panel-text { white-space: pre-wrap; }
  .panel-error { color: var(--danger); }
  button[aria-disabled='true'] { opacity: .55; cursor: default; }
</style>
