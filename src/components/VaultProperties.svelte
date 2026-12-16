<script lang="ts">
  import { onDestroy } from 'svelte';
  import { baseRows, propertyInventory } from '../lib/bases/model';
  import type { BaseRow } from '../lib/bases/model';
  import type { PropertyChange, Workspace } from '../lib/workspace.svelte';
  import { propertyTypes } from '../lib/frontmatter';
  import type { PropertyType } from '../lib/frontmatter';
  import { noteTitle } from '../lib/paths';
  import VaultChangeReview from './VaultChangeReview.svelte';

  let { model, onopen }: { model: Workspace; onopen: (path: string) => void } = $props();
  let cache = new Map<string, BaseRow>();
  const inventory = $derived.by(() => {
    cache = baseRows(model.searchCorpus, cache);
    return propertyInventory(cache.values());
  });
  let filter = $state('');
  let selected = $state('');
  let newName = $state('');
  let mode = $state<'rename' | 'convert'>('rename');
  let type = $state<PropertyType>('text');
  let plan = $state.raw<PropertyChange>();
  let feedback = $state('');
  let error = $state('');
  let checking = $state(false);
  let more = $state(60);
  let task: AbortController | undefined;
  const matching = $derived(inventory.filter(({ name }) => name.toLowerCase().includes(filter.trim().toLowerCase())));
  const active = $derived(inventory.find(({ name }) => name === selected));
  onDestroy(() => task?.abort());

  function select(name: string) {
    selected = newName = name;
    plan = undefined;
    error = feedback = '';
  }

  async function preview(event: SubmitEvent) {
    event.preventDefault();
    if (checking || model.busy) return;
    const controller = new AbortController();
    task = controller;
    checking = true;
    plan = undefined;
    error = feedback = '';
    try {
      const request = mode === 'rename' ? { name: selected, to: newName.trim() } : { name: selected, type };
      const result = await model.previewPropertyChange(request, controller.signal);
      if (!controller.signal.aborted) plan = result;
    } catch (failure) {
      if (!controller.signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    } finally { checking = false; }
  }

  async function apply() {
    if (!plan || model.busy) return;
    const pending = plan;
    error = '';
    try {
      const changed = await model.applyPropertyChange(pending);
      const request = pending.request;
      const rename = 'to' in request;
      select(rename ? request.to : request.name);
      feedback = (rename ? 'Renamed the property in ' : 'Converted the property in ') + changed + (changed === 1 ? ' note.' : ' notes.');
    } catch (failure) {
      plan = undefined;
      error = failure instanceof Error ? failure.message : String(failure);
    }
  }
</script>

<div class="property-inventory">
  <label>Find a property <input type="search" bind:value={filter} oninput={() => more = 60} /></label>
  <p class="muted" role="status">{matching.length} {matching.length === 1 ? 'property' : 'properties'}{model.indexing ? ' · Indexing…' : ''}</p>
  <div class="inventory-columns">
    <ul aria-label="Project properties">
      {#each matching.slice(0, more) as entry (entry.name)}
        <li>
          <button class="property-select" aria-pressed={entry.name === selected} disabled={checking || model.busy} onclick={() => select(entry.name)}>
            <strong>{entry.name}</strong>
            <small class="muted">{entry.paths.length} · {[...entry.types].join(', ')}</small>
          </button>
        </li>
      {/each}
      {#if more < matching.length}<li><button class="secondary" onclick={() => more += 60}>Show more properties</button></li>{/if}
    </ul>
    <section aria-label="Property details">
      {#if active}
        <h3>{active.name}</h3>
        {#if model.vault}
          <form onsubmit={preview}>
            <label>Property change <select bind:value={mode} onchange={() => { plan = undefined; error = ''; }} disabled={checking || model.busy}>
              <option value="rename">Rename property</option><option value="convert">Convert type</option>
            </select></label>
            {#if mode === 'rename'}
              <label>New property name <input bind:value={newName} oninput={() => { plan = undefined; error = ''; }} disabled={checking || model.busy} maxlength="180" required /></label>
            {:else}
              <label>New property type <select bind:value={type} onchange={() => { plan = undefined; error = ''; }} disabled={checking || model.busy}>
                {#each propertyTypes as option (option)}<option value={option}>{option}</option>{/each}
              </select></label>
            {/if}
            <button class="secondary" type="submit" disabled={checking || model.busy || mode === 'rename' && (!newName.trim() || newName.trim() === selected)}>
              {checking ? 'Checking notes…' : mode === 'rename' ? 'Preview rename' : 'Preview conversion'}
            </button>
          </form>
        {/if}
        {#if plan}
          <div class="rename-preview">
            <p role="status">{plan.updates.length} {plan.updates.length === 1 ? 'note' : 'notes'} would change.</p>
            {#if plan.conflicts.length}
              <p class="modal-error" role="alert">{'to' in plan.request ? 'The new name is already used in' : 'The selected type cannot represent the value in'} {plan.conflicts.length} affected {plan.conflicts.length === 1 ? 'note' : 'notes'}.</p>
              <ul>{#each plan.conflicts as path (path)}<li>{path}</li>{/each}</ul>
            {/if}
            {#if plan.invalid.length}<details><summary>{plan.invalid.length} {plan.invalid.length === 1 ? 'note has' : 'notes have'} invalid YAML and will be skipped.</summary>
              <ul>{#each plan.invalid as path (path)}<li>{path}</li>{/each}</ul></details>{/if}
            {#if plan.updates.length && !plan.conflicts.length}
              <VaultChangeReview change={plan} />
              {#if 'to' in plan.request}<p class="muted">Saved queries that use the old name need updating.</p>{/if}
              <button class="primary" disabled={model.busy} onclick={apply}>{'to' in plan.request ? 'Rename' : 'Convert'} in {plan.updates.length} {plan.updates.length === 1 ? 'note' : 'notes'}</button>
            {/if}
          </div>
        {/if}
        {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
        {#if feedback}<p role="status">{feedback}</p>{/if}
        <details>
          <summary>Notes using this property ({active.paths.length})</summary>
          <ul>
            {#each active.paths.slice(0, 50) as path (path)}
              <li><button class="note-link" title={path} disabled={model.busy || checking} onclick={() => onopen(path)}>{noteTitle(path)}</button></li>
            {/each}
          </ul>
        </details>
      {/if}
    </section>
  </div>
</div>

<style>
  .property-inventory { padding: 0 15px 15px; min-height: 0; overflow: auto; }
  .inventory-columns { display: grid; grid-template-columns: minmax(115px, 1fr) minmax(0, 2fr); gap: 10px; align-items: start; }
  ul { padding: 0; margin: 0; list-style: none; }
  .property-select { display: grid; padding: 5px; text-align: start; width: 100%; overflow-wrap: anywhere; }
  .property-select[aria-pressed='true'], .property-select:hover { background: var(--highlight); }
  section { min-width: 0; border: 1px solid var(--line); padding: 8px; }
  section:empty { display: none; }
  form { display: grid; gap: 6px; justify-items: start; }
  h3 { margin: 0 0 6px; font-size: 1rem; overflow-wrap: anywhere; }
  .rename-preview, details { margin-top: 8px; overflow-wrap: anywhere; }
  .note-link { color: var(--accent); }
</style>
