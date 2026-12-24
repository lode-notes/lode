<script lang="ts">
  import { onDestroy } from 'svelte';
  import { baseRows, propertyInventory } from '../lib/bases/model';
  import type { BaseRow } from '../lib/bases/model';
  import type { PropertyChange, Workspace } from '../lib/workspace.svelte';
  import { propertyTypes } from '../lib/frontmatter';
  import type { PropertyChangeRequest, PropertyType } from '../lib/frontmatter';
  import { noteTitle } from '../lib/paths';
  import VaultChangeReview from './VaultChangeReview.svelte';
  import { t } from '../lib/i18n.svelte';

  interface MigrationStep {
    id: number;
    name: string;
    newName: string;
    mode: 'rename' | 'convert';
    type: PropertyType;
  }

  let { model, onopen }: { model: Workspace; onopen: (path: string) => void } = $props();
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
      const unit = changed === 1 ? t('note') : t('notes');
      feedback = migrated ? t('Migrated frontmatter in {count} {unit}.', { count: changed, unit })
        : rename ? t('Renamed the property in {count} {unit}.', { count: changed, unit })
          : t('Converted the property in {count} {unit}.', { count: changed, unit });
    } catch (failure) {
      plan = undefined;
      error = failure instanceof Error ? failure.message : String(failure);
    }
  }
</script>

<div class="property-inventory">
  <label>{t('Find a property')} <input type="search" bind:value={filter} oninput={() => more = 60} /></label>
  <p class="muted" role="status">{t('{count} {unit}', { count: matching.length, unit: matching.length === 1 ? t('property') : t('properties') })}{model.indexing ? ` · ${t('Indexing…')}` : ''}</p>
  <div class="inventory-columns">
    <ul aria-label={t('Project properties')}>
      {#each matching.slice(0, more) as entry (entry.name)}
        <li>
          <button class="property-select" aria-pressed={entry.name === selected} disabled={checking || model.busy} onclick={() => select(entry.name)}>
            <strong>{entry.name}</strong>
            <small class="muted">{entry.paths.length} · {[...entry.types].join(', ')}</small>
          </button>
        </li>
      {/each}
      {#if more < matching.length}<li><button class="secondary" onclick={() => more += 60}>{t('Show more properties')}</button></li>{/if}
    </ul>
    <section aria-label={t('Property details')}>
      {#if active}<h3>{active.name}</h3>{/if}
      {#if model.vault && steps.length}
        <form onsubmit={preview}>
          {#if suggestions}
            <p class="muted">{t('Steps run from top to bottom.')}</p>
            <datalist id={propertyOptionsId}>
              {#each suggestions as name (name)}<option value={name}></option>{/each}
            </datalist>
          {/if}
          {#each steps as step, index (step.id)}
            <fieldset disabled={checking || model.busy}>
              {#if multiple}<legend>{t('Step {step}', { step: index + 1 })}</legend>{/if}
              <label>{t('Property name')} <input bind:value={step.name} oninput={resetPreview} list={multiple ? propertyOptionsId : undefined} required /></label>
              <label>{t('Property change')} <select bind:value={step.mode} onchange={resetPreview}>
                <option value="rename">{t('Rename property')}</option><option value="convert">{t('Convert type')}</option>
              </select></label>
              {#if step.mode === 'rename'}
                <label>{t('New property name')} <input bind:value={step.newName} oninput={resetPreview} maxlength="180" required /></label>
              {:else}
                <label>{t('New property type')} <select bind:value={step.type} onchange={resetPreview}>
                  {#each propertyTypes as option (option)}<option value={option}>{option}</option>{/each}
                </select></label>
              {/if}
              {#if multiple}<button class="secondary" type="button" onclick={() => removeStep(step.id)}>{t('Remove step {step}', { step: index + 1 })}</button>{/if}
            </fieldset>
          {/each}
          <div class="migration-actions">
            <button class="secondary" type="button" disabled={checking || model.busy} onclick={addStep}>{t('Add step')}</button>
            <button class="secondary" type="submit" disabled={checking || model.busy || !canPreview}>
              {checking ? t('Checking notes…') : multiple ? t('Preview migration') : steps[0].mode === 'rename' ? t('Preview rename') : t('Preview conversion')}
            </button>
          </div>
        </form>
      {:else if model.vault}
        <button class="secondary" type="button" disabled={model.busy} onclick={addStep}>{t('Add step')}</button>
      {/if}
      {#if plan}
        <div class="migration-preview">
          <p role="status">{t('{count} {unit} would change.', { count: plan.updates.length, unit: plan.updates.length === 1 ? t('note') : t('notes') })}</p>
          {#if plan.conflicts.length}
            <p class="modal-error" role="alert">{t('Resolve the conflicts in {count} {unit} before applying.', { count: plan.conflicts.length, unit: plan.conflicts.length === 1 ? t('note') : t('notes') })}</p>
            <ul>
              {#each plan.conflicts as { path, step } (path)}
                {@const request = plan.steps[step]}
                <li>{path} · {#if multiple}{t("Step")} {step + 1} · {/if}
                  {'to' in request ? `“${request.to}” already exists.` : `“${request.name}” cannot be converted to ${request.type}.`}
                </li>
              {/each}
            </ul>
          {/if}
          {#if plan.invalid.length}<details><summary>{t('{count} {unit} invalid YAML and will be skipped.', { count: plan.invalid.length, unit: plan.invalid.length === 1 ? t('note has') : t('notes have') })}</summary>
            <ul>{#each plan.invalid as path (path)}<li>{path}</li>{/each}</ul></details>{/if}
          {#if plan.updates.length}<VaultChangeReview change={plan} />{/if}
          {#if plan.updates.length && !plan.conflicts.length}
            {#if plan.steps.some((step) => 'to' in step)}<p class="muted">{t('Saved queries that use renamed properties need updating.')}</p>{/if}
            <button class="primary" disabled={model.busy} onclick={apply}>{multiple ? t('Migrate frontmatter') : 'to' in plan.steps[0] ? t('Rename') : t('Convert')} {t('in {count} {unit}', { count: plan.updates.length, unit: plan.updates.length === 1 ? t('note') : t('notes') })}</button>
          {/if}
        </div>
      {/if}
      {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
      {#if feedback}
        <p role="status">{feedback}</p>
        <p class="muted">{t('Use')} <strong>{t('Undo last project change')}</strong> {t('to revert.')}</p>
      {/if}
      {#if active}
        <details>
          <summary>{t('Notes using this property ({count})', { count: active.paths.length })}</summary>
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
