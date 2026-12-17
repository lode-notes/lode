<script lang="ts">
  import { tick } from 'svelte';
  import { noteProperties, propertyTypes, removeNoteProperty, setNoteProperty } from '../lib/frontmatter';
  import type { PropertyType, PropertyValue } from '../lib/frontmatter';
  import { footnotePlacement, footnotePlacementProperty, footnotePlacements, setFootnotePlacement } from '../lib/footnote-placement';
  import type { FootnotePlacement } from '../lib/footnote-placement';

  let { source, disabled, onchange, ontag }: {
    source: string;
    disabled: boolean;
    onchange: (next: string) => void;
    ontag: (tag: string) => void;
  } = $props();

  const labels: Record<PropertyType, string> = { text: 'Text', number: 'Number', checkbox: 'Checkbox', date: 'Date', list: 'List' };
  const properties = $derived(noteProperties(source));
  const fields = $derived(properties.fields.filter(({ name }) => name !== footnotePlacementProperty));
  const placement = $derived(footnotePlacement(properties.fields));
  let placementError = $state('');
  let name = $state('');
  let type = $state<PropertyType>('text');
  let input = $state('');
  let editing = $state<PropertyValue>();
  let error = $state('');
  let nameField = $state<HTMLInputElement>();
  let valueField = $state<HTMLElement>();

  function changeFootnotePlacement(select: HTMLSelectElement) {
    placementError = '';
    try { onchange(setFootnotePlacement(source, select.value as FootnotePlacement)); }
    catch (failure) {
      select.value = placement;
      placementError = failure instanceof Error ? failure.message : String(failure);
    }
  }

  function clear() {
    name = '';
    type = 'text';
    input = '';
    editing = undefined;
    error = '';
  }

  async function edit(field: string, value: PropertyValue) {
    name = field;
    type = value.type;
    input = value.input;
    editing = value;
    error = '';
    await tick();
    valueField?.focus();
  }

  function apply(remove = false) {
    if (disabled) return;
    try {
      const current = properties.fields.find((field) => field.name === name)?.value;
      if (editing && (!current || current.type !== editing.type || current.input !== editing.input)) {
        throw new Error('Property changed. Select it again to edit.');
      }
      if (remove) onchange(removeNoteProperty(source, name));
      else if (!editing || type !== editing.type || input !== editing.input) {
        onchange(setNoteProperty(source, name, { type, input }, Boolean(editing)));
      }
      clear();
      void tick().then(() => nameField?.focus());
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

{#if properties.error}
  <p class="modal-error" role="alert">{properties.error}</p>
{:else}
  <div class="modal-form">
    <label>Footnote placement
      <select value={placement} {disabled} onchange={(event) => changeFootnotePlacement(event.currentTarget)}>
        {#each footnotePlacements as option (option)}
          <option value={option}>{option === 'document' ? 'End of note' : option === 'heading' ? 'After each heading section' : `After Heading ${option[1]} sections`}</option>
        {/each}
      </select>
    </label>
    {#if placementError}<p class="property-error" role="alert">{placementError}</p>{/if}
    {#if properties.tags.length}
      <div class="property-tags" role="group" aria-label="Note tags">
        {#each new Set(properties.tags) as tag (tag)}
          <button class="secondary note-tag" type="button" {disabled} onclick={() => ontag(tag)}>#{tag}</button>
        {/each}
      </div>
    {/if}
    {#if fields.length}
      <ul class="property-list">
        {#each fields as field (field.name)}
          <li>
            {#if field.value}
              {@const value = field.value}
              <button class="secondary" type="button" {disabled} onclick={() => edit(field.name, value)}>
                <strong>{field.name}</strong><span class="muted">{value.input.replace(/\n/g, ', ') || labels[value.type]}</span>
              </button>
            {:else}
              <strong>{field.name}</strong><span class="muted">Edit in source</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    <form class="property-form" onsubmit={(event) => { event.preventDefault(); apply(); }}>
      <div class="property-fields">
        <label>Name<input bind:this={nameField} bind:value={name} required readonly={!!editing} {disabled} data-property-name /></label>
        <label>Type<select bind:value={type} {disabled}>
          {#each propertyTypes as kind (kind)}<option value={kind}>{labels[kind]}</option>{/each}
        </select></label>
      </div>
      {#if type === 'checkbox'}
        <label class="check-label"><input type="checkbox" bind:this={valueField} checked={input === 'true'} {disabled}
          onchange={(event) => input = String(event.currentTarget.checked)} /> Value</label>
      {:else if type === 'number' || type === 'date'}
        <label>Value<input type={type === 'number' ? 'text' : 'date'} inputmode={type === 'number' ? 'decimal' : undefined}
          bind:this={valueField} bind:value={input} {disabled} required /></label>
      {:else}
        <label>{type === 'list' ? 'Values (one per line)' : 'Value'}<textarea rows={type === 'list' ? 4 : 2} bind:this={valueField} bind:value={input} {disabled}></textarea></label>
      {/if}
      {#if error}<p class="property-error" role="alert">{error}</p>{/if}
      <div class="recovery-actions">
        <button class="primary" type="submit" disabled={disabled || !name.trim()}>{editing ? 'Save property' : 'Add property'}</button>
        {#if editing}
          <button class="secondary" type="button" {disabled} onclick={() => apply(true)}>Remove property</button>
          <button class="secondary" type="button" onclick={clear}>Cancel edit</button>
        {/if}
      </div>
    </form>
  </div>
{/if}
