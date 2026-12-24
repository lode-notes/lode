<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { tick } from 'svelte';
  import { noteProperties, propertyTypes, removeNoteProperty, setNoteProperty } from '../lib/frontmatter';
  import type { PropertyType, PropertyValue } from '../lib/frontmatter';
  import { footnotePlacement, footnotePlacementProperty, footnotePlacements, setFootnotePlacement } from '../lib/footnote-placement';
  import type { FootnotePlacement } from '../lib/footnote-placement';
  import { noteMetadata } from '../lib/markdown';
  import { checkTagFieldInput, resolveTagFields } from '../lib/tag-schemas';
  import type { collectTagSchemas } from '../lib/tag-schemas';

  let { source, schemas, disabled, onchange, ontag }: {
    source: string;
    schemas: ReturnType<typeof collectTagSchemas>;
    disabled: boolean;
    onchange: (next: string) => void;
    ontag: (tag: string) => void;
  } = $props();

  const labels: Record<PropertyType, string> = { text: 'Text', number: 'Number', checkbox: 'Checkbox', date: 'Date', list: 'List' };
  const properties = $derived(noteProperties(source));
  const fields = $derived(properties.fields.filter(({ name }) => name !== footnotePlacementProperty));
  const schema = $derived(schemas.size ? resolveTagFields(noteMetadata(source).tags, schemas) : undefined);
  const suggestions = $derived([...(schema?.fields ?? [])].filter(([name]) => !fields.some((field) => field.name === name)));
  const placement = $derived(footnotePlacement(properties.fields));
  let placementError = $state('');
  let name = $state('');
  let type = $state<PropertyType>('text');
  let input = $state('');
  let editing = $state<PropertyValue>();
  let error = $state('');
  let nameField = $state<HTMLInputElement>();
  let valueField = $state<HTMLElement>();
  const defined = $derived(schema?.fields.get(editing ? name : name.trim()));
  const fieldType = $derived(defined?.type ?? type);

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

  async function edit(field: string, value?: PropertyValue) {
    name = field;
    type = value?.type ?? 'text';
    input = value?.input ?? '';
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
      else if (!editing || fieldType !== editing.type || input !== editing.input) {
        checkTagFieldInput(defined, input);
        onchange(setNoteProperty(source, name, { type: fieldType, input }, Boolean(editing)));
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
    <label>{t("Footnote placement")}
      <select value={placement} {disabled} onchange={(event) => changeFootnotePlacement(event.currentTarget)}>
        {#each footnotePlacements as option (option)}
          <option value={option}>{option === 'document' ? 'End of note' : option === 'heading' ? 'After each heading section' : `After Heading ${option[1]} sections`}</option>
        {/each}
      </select>
    </label>
    {#if placementError}<p class="property-error" role="alert">{placementError}</p>{/if}
    {#if properties.tags.length}
      <div class="property-tags" role="group" aria-label={t('Note tags')}>
        {#each new Set(properties.tags) as tag (tag)}
          <button class="secondary note-tag" type="button" {disabled} onclick={() => ontag(tag)}>#{tag}</button>
        {/each}
      </div>
    {/if}
    {#each schema?.warnings ?? [] as warning (warning)}<p class="property-error" role="status">{warning}</p>{/each}
    {#if fields.length || suggestions.length}
      <ul class="property-list">
        {#each fields as field (field.name)}
          <li>
            {#if field.value}
              {@const value = field.value}
              <button class="secondary" type="button" {disabled} onclick={() => edit(field.name, value)}>
                <strong>{field.name}</strong><span class="muted">{value.input.replace(/\n/g, ', ') || labels[value.type]}</span>
              </button>
            {:else}
              <strong>{field.name}</strong><span class="muted">{t('Edit in source')}</span>
            {/if}
          </li>
        {/each}
        {#each suggestions as [name, field] (name)}
          <li><button class="secondary" type="button" {disabled} onclick={() => edit(name)}>
            <strong>{name}</strong><span class="muted">{t("Add")} {field.choices ? 'choice' : labels[field.type].toLowerCase()}</span>
          </button></li>
        {/each}
      </ul>
    {/if}
    <form class="property-form" onsubmit={(event) => { event.preventDefault(); apply(); }}>
      <div class="property-fields">
        <label>{t('Name')}<input bind:this={nameField} bind:value={name} required readonly={!!editing} {disabled} data-property-name /></label>
        <label>{t('Type')}<select value={fieldType} disabled={disabled || !!defined} onchange={(event) => type = event.currentTarget.value as PropertyType}>
          {#each propertyTypes as kind (kind)}<option value={kind}>{kind === 'text' && defined?.choices ? 'Choice' : labels[kind]}</option>{/each}
        </select></label>
      </div>
      {#if defined?.choices}
        <label>{t('Value')}<select bind:this={valueField} bind:value={input} {disabled} required>
          {#if !defined.choices.includes(input)}<option value={input} disabled>{input || 'Choose a value'}</option>{/if}
          {#each defined.choices as choice (choice)}<option value={choice}>{choice}</option>{/each}
        </select></label>
      {:else if fieldType === 'checkbox'}
        <label class="check-label"><input type="checkbox" bind:this={valueField} checked={input === 'true'} {disabled}
          onchange={(event) => input = String(event.currentTarget.checked)} /> {t("Value")}</label>
      {:else if fieldType === 'number' || fieldType === 'date'}
        <label>{t('Value')}<input type={fieldType === 'number' ? 'text' : 'date'} inputmode={fieldType === 'number' ? 'decimal' : undefined}
          bind:this={valueField} bind:value={input} {disabled} required /></label>
      {:else}
        <label>{fieldType === 'list' ? 'Values (one per line)' : 'Value'}<textarea rows={fieldType === 'list' ? 4 : 2} bind:this={valueField} bind:value={input} {disabled}></textarea></label>
      {/if}
      {#if error}<p class="property-error" role="alert">{error}</p>{/if}
      <div class="recovery-actions">
        <button class="primary" type="submit" disabled={disabled || !name.trim()}>{editing ? 'Save property' : 'Add property'}</button>
        {#if editing}
          <button class="secondary" type="button" {disabled} onclick={() => apply(true)}>{t('Remove property')}</button>
          <button class="secondary" type="button" onclick={clear}>{t('Cancel edit')}</button>
        {/if}
      </div>
    </form>
  </div>
{/if}
