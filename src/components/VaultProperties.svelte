<script lang="ts">
  import { onDestroy } from 'svelte';
  import { baseRows, propertyInventory } from '../lib/bases/model';
  import type { BaseRow } from '../lib/bases/model';
  import type { PropertyChange, Workspace } from '../lib/workspace.svelte';
  import { propertyTypes } from '../lib/frontmatter';
  import type { PropertyChangeRequest, PropertyType } from '../lib/frontmatter';
  import { noteTitle } from '../lib/paths';
  import VaultChangeReview from './VaultChangeReview.svelte';

  interface MigrationStep {
    id: number;
    name: string;
    newName: string;
    mode: 'rename' | 'convert';
    type: PropertyType;
  }

  let { model, migrations, onopen }: { model: Workspace; migrations: boolean; onopen: (path: string) => void } = $props();
  let cache = new Map<string, BaseRow>();
  const inventory = $derived.by(() => {
    cache = baseRows(model.searchCorpus, cache);
    return propertyInventory(cache.values());
  });
  let filter = $state('');
  let selected = $state('');
  let nextStep = 0;
  let steps = $state<MigrationStep[]>([]);
  const propertyOptionsId = $props.id();
  let plan = $state.raw<PropertyChange>();
  let feedback = $state('');
  let error = $state('');
  let checking = $state(false);
  let more = $state(60);
  let task: AbortController | undefined;
  const matching = $derived(inventory.filter(({ name }) => name.toLowerCase().includes(filter.trim().toLowerCase())));
  const active = $derived(inventory.find(({ name }) => name === selected));
  const multiple = $derived(steps.length > 1);
  const canPreview = $derived(steps.length > 0 && steps.every(({ name, mode, newName }) =>
    name && (mode === 'convert' || newName.trim() && newName.trim() !== name)));
  const suggestions = $derived(multiple ? new Set([
    ...inventory.map(({ name }) => name),
    ...steps.filter(({ mode, newName }) => mode === 'rename' && newName.trim()).map(({ newName }) => newName.trim()),
  ]) : undefined);
  onDestroy(() => task?.abort());

  function newStep(name = ''): MigrationStep {
    return { id: nextStep++, name, newName: name, mode: 'rename', type: 'text' };
  }

  function resetPreview() {
    plan = undefined;
    error = feedback = '';
  }

  function select(name: string) {
    selected = name;
    if (multiple) return;
    const step = newStep(name);
    if (steps[0]) {
      step.mode = steps[0].mode;
      step.type = steps[0].type;
    }
    steps = [step];
    resetPreview();
  }

  function removeStep(id: number) {
    steps = steps.filter((step) => step.id !== id);
    resetPreview();
  }

  function addStep() {
    steps.push(newStep());
    resetPreview();
  }

  async function preview(event: SubmitEvent) {
    event.preventDefault();
    if (checking || model.busy || !canPreview) return;
    const controller = new AbortController();
    task = controller;
    checking = true;
    resetPreview();
    try {
      const requests = steps.map(({ name, mode, newName, type }): PropertyChangeRequest =>
        mode === 'rename' ? { name, to: newName.trim() } : { name, type });
      const result = await model.previewPropertyChange(requests, controller.signal);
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
      const [request] = pending.steps;
      const rename = 'to' in request;
      const migrated = pending.steps.length > 1;
      resetPreview();
      if (migrated) {
        selected = pending.steps.reduce((name, step) => 'to' in step && step.name === name ? step.to : name, selected);
        steps = selected ? [newStep(selected)] : [];
      } else select(rename ? request.to : request.name);
      feedback = (migrated ? 'Migrated frontmatter in ' : rename ? 'Renamed the property in ' : 'Converted the property in ')
        + changed + (changed === 1 ? ' note.' : ' notes.');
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
      {#if active}<h3>{active.name}</h3>{/if}
      {#if model.vault && steps.length}
        <form onsubmit={preview}>
          {#if suggestions}
            <p class="muted">Steps run from top to bottom.</p>
            <datalist id={propertyOptionsId}>
              {#each suggestions as name (name)}<option value={name}></option>{/each}
            </datalist>
          {/if}
          {#each steps as step, index (step.id)}
            <fieldset disabled={checking || model.busy}>
              {#if multiple}<legend>Step {index + 1}</legend>{/if}
              <label>Property name <input bind:value={step.name} oninput={resetPreview} list={multiple ? propertyOptionsId : undefined} required /></label>
              <label>Property change <select bind:value={step.mode} onchange={resetPreview}>
                <option value="rename">Rename property</option><option value="convert">Convert type</option>
              </select></label>
              {#if step.mode === 'rename'}
                <label>New property name <input bind:value={step.newName} oninput={resetPreview} maxlength="180" required /></label>
              {:else}
                <label>New property type <select bind:value={step.type} onchange={resetPreview}>
                  {#each propertyTypes as option (option)}<option value={option}>{option}</option>{/each}
                </select></label>
              {/if}
              {#if multiple}<button class="secondary" type="button" onclick={() => removeStep(step.id)}>Remove step {index + 1}</button>{/if}
            </fieldset>
          {/each}
          <div class="migration-actions">
            {#if migrations}<button class="secondary" type="button" disabled={checking || model.busy} onclick={addStep}>Add step</button>{/if}
            <button class="secondary" type="submit" disabled={checking || model.busy || !canPreview}>
              {checking ? 'Checking notes…' : multiple ? 'Preview migration' : steps[0].mode === 'rename' ? 'Preview rename' : 'Preview conversion'}
            </button>
          </div>
        </form>
      {:else if model.vault && migrations}
        <button class="secondary" type="button" disabled={model.busy} onclick={addStep}>Add step</button>
      {/if}
      {#if plan}
        <div class="migration-preview">
          <p role="status">{plan.updates.length} {plan.updates.length === 1 ? 'note' : 'notes'} would change.</p>
          {#if plan.conflicts.length}
            <p class="modal-error" role="alert">Resolve the conflicts in {plan.conflicts.length} {plan.conflicts.length === 1 ? 'note' : 'notes'} before applying.</p>
            <ul>
              {#each plan.conflicts as { path, step } (path)}
                {@const request = plan.steps[step]}
                <li>{path} · {#if multiple}Step {step + 1} · {/if}
                  {'to' in request ? `“${request.to}” already exists.` : `“${request.name}” cannot be converted to ${request.type}.`}
                </li>
              {/each}
            </ul>
          {/if}
          {#if plan.invalid.length}<details><summary>{plan.invalid.length} {plan.invalid.length === 1 ? 'note has' : 'notes have'} invalid YAML and will be skipped.</summary>
            <ul>{#each plan.invalid as path (path)}<li>{path}</li>{/each}</ul></details>{/if}
          {#if plan.updates.length}<VaultChangeReview change={plan} />{/if}
          {#if plan.updates.length && !plan.conflicts.length}
            {#if plan.steps.some((step) => 'to' in step)}<p class="muted">Saved queries that use renamed properties need updating.</p>{/if}
            <button class="primary" disabled={model.busy} onclick={apply}>{multiple ? 'Migrate frontmatter' : 'to' in plan.steps[0] ? 'Rename' : 'Convert'} in {plan.updates.length} {plan.updates.length === 1 ? 'note' : 'notes'}</button>
          {/if}
        </div>
      {/if}
      {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
      {#if feedback}
        <p role="status">{feedback}</p>
        <p class="muted">Use <strong>Undo last project change</strong> to revert.</p>
      {/if}
      {#if active}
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
  form p { margin: 0; }
  fieldset { display: grid; gap: 6px; justify-items: start; width: 100%; min-width: 0; margin: 0; border: 0; padding: 0; }
  fieldset:has(legend) { border: 1px solid var(--line); padding: 6px; }
  .migration-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  h3 { margin: 0 0 6px; font-size: 1rem; overflow-wrap: anywhere; }
  .migration-preview, details { margin-top: 8px; overflow-wrap: anywhere; }
  .note-link { color: var(--accent); }
</style>
