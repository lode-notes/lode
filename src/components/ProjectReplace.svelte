<script lang="ts">
  import { onDestroy } from 'svelte';
  import { message } from '../lib/workspace.svelte';
  import type { Workspace } from '../lib/workspace.svelte';
  import type { VaultChange } from '../lib/vault-change';
  import VaultChangeReview from './VaultChangeReview.svelte';

  let { model, onapply }: { model: Workspace; onapply: (change: VaultChange) => void } = $props();
  let find = $state('');
  let replacement = $state('');
  let plan = $state.raw<Awaited<ReturnType<Workspace['previewProjectReplacement']>>>();
  let excluded = $state.raw(new Set<string>());
  let loading = $state(false);
  let error = $state('');
  let task: AbortController | undefined;
  const chosen = $derived(plan?.updates.filter(({ path }) => !excluded.has(path)) ?? []);

  onDestroy(() => task?.abort());

  function invalidate() { plan = undefined; error = ''; }

  async function preview(event: SubmitEvent) {
    event.preventDefault();
    if (!find || loading || model.busy) return;
    invalidate();
    excluded = new Set();
    const controller = task = new AbortController();
    loading = true;
    try {
      const result = await model.previewProjectReplacement(find, replacement, controller.signal);
      if (!controller.signal.aborted) plan = result;
    } catch (failure) {
      if (!controller.signal.aborted) error = message(failure);
    } finally { loading = false; }
  }

  async function apply() {
    if (!plan || !chosen.length || model.busy) return;
    const change = { ...plan, updates: chosen };
    try {
      await model.applyProjectReplacement(change);
      onapply(change);
    } catch (failure) {
      plan = undefined;
      error = message(failure);
    }
  }
</script>

<div class="modal-form">
  <p class="muted">Find literal, case-sensitive text in project Markdown, including frontmatter and code. Leave the replacement blank to remove it.</p>
  <form onsubmit={preview}>
    <label>Find text<input bind:value={find} oninput={invalidate} required disabled={loading || model.busy} /></label>
    <label>Replace with<input bind:value={replacement} oninput={invalidate} disabled={loading || model.busy} /></label>
    <button type="submit" class="secondary" disabled={!find || loading || model.busy}>Preview changes</button>
  </form>
  {#if loading}<p role="status">Checking project notes…</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if plan?.updates.length}
    <VaultChangeReview change={plan} />
    <fieldset disabled={model.busy}>
      <legend>Notes to change</legend>
      <div class="recovery-actions">
        <button class="secondary" onclick={() => excluded = new Set()}>Select all</button>
        <button class="secondary" onclick={() => excluded = new Set(plan?.updates.map(({ path }) => path))}>Clear selection</button>
      </div>
      {#each plan.updates as { path } (path)}
        <label class="choice"><input type="checkbox" checked={!excluded.has(path)} onchange={(event) => {
          const next = new Set(excluded);
          if (event.currentTarget.checked) next.delete(path);
          else next.add(path);
          excluded = next;
        }} />{path}</label>
      {/each}
    </fieldset>
    <button class="primary" disabled={!chosen.length || model.busy} onclick={apply}>Apply to {chosen.length} {chosen.length === 1 ? 'note' : 'notes'}</button>
  {:else if plan}<p role="status">No notes would change.</p>{/if}
</div>

<style>
  form, label, fieldset { display: grid; gap: 6px; min-width: 0; }
  fieldset { max-height: 12rem; overflow: auto; }
  .choice { display: flex; align-items: baseline; overflow-wrap: anywhere; }
</style>
