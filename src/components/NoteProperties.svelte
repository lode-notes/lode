<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { uiErrorMessage } from '../lib/ui-error-message';
  import { tick } from 'svelte';
  import PropertyWikiInput from './PropertyWikiInput.svelte';
  import { noteProperties, propertyTypes, removeNoteProperty, setNoteProperty } from '../lib/frontmatter';
  import type { PropertyType } from '../lib/frontmatter';
  import { footnotePlacement, footnotePlacementProperty, footnotePlacements, setFootnotePlacement } from '../lib/footnote-placement';
  import type { FootnotePlacement } from '../lib/footnote-placement';
  import { noteMetadata, wikiSyntax } from '../lib/markdown';
  import { checkTagFieldInput, resolveTagFields } from '../lib/tag-schemas';
  import type { collectTagSchemas } from '../lib/tag-schemas';
  import type { WikiSuggestion } from '../lib/wiki-completion';

  let { source, schemas, disabled, onchange, ontag, onlink, onwikisuggestions }: {
    source: string;
    schemas: ReturnType<typeof collectTagSchemas>;
    disabled: boolean;
    onchange: (next: string) => void;
    ontag: (tag: string) => void;
    onlink: (target: string) => void;
    onwikisuggestions: (query: string, signal: AbortSignal) => Promise<WikiSuggestion[]>;
  } = $props();

  const labels = $derived({ text: t('Text'), number: t('Number'), checkbox: t('Checkbox'), date: t('Date'), list: t('List') } satisfies Record<PropertyType, string>);
  const properties = $derived(noteProperties(source, true));
  const fields = $derived(properties.fields.filter(({ name, parents }) => parents || name !== footnotePlacementProperty)
    .map((field) => {
      const path = [...(field.parents ?? []), field.name];
      return { ...field, label: path.join('.'), id: JSON.stringify(path) };
    }));
  const schema = $derived(schemas.size ? resolveTagFields(noteMetadata(source).tags, schemas) : undefined);
  const suggestions = $derived([...(schema?.fields ?? [])].filter(([name]) =>
    !fields.some((field) => (field.parents?.[0] ?? field.name) === name)));
  const placement = $derived(footnotePlacement(properties.fields.filter(({ parents }) => !parents)));
  let placementError = $state('');
  let name = $state('');
  let type = $state<PropertyType>('text');
  let input = $state('');
  let editing = $state<(typeof fields)[number]>();
  let error = $state('');
  let nameField = $state<HTMLInputElement>();
  let valueField = $state<HTMLElement>();
  const defined = $derived(editing?.parents ? undefined : schema?.fields.get(editing ? editing.name : name.trim()));
  const fieldType = $derived(defined?.type ?? type);

  const wikiLinks = new RegExp(wikiSyntax.source.slice(1), 'g');
  function previewParts(text: string) {
    const parts: { text: string; target?: string }[] = [];
    let end = 0;
    for (const match of text.matchAll(wikiLinks)) {
      const target = match[2].trim();
      if (!target) continue;
      if (match.index > end) parts.push({ text: text.slice(end, match.index) });
      parts.push({ text: match[3]?.trim() || target, target });
      end = match.index + match[0].length;
    }
    if (end < text.length) parts.push({ text: text.slice(end) });
    return parts;
  }

  function changeFootnotePlacement(select: HTMLSelectElement) {
    placementError = '';
    try { onchange(setFootnotePlacement(source, select.value as FootnotePlacement)); }
    catch (failure) {
      select.value = placement;
      placementError = uiErrorMessage(failure);
    }
  }

  function clear() {
    name = '';
    type = 'text';
    input = '';
    editing = undefined;
    error = '';
  }

  async function edit(label: string, field?: (typeof fields)[number]) {
    const value = field?.value;
    name = label;
    type = value?.type ?? 'text';
    input = value?.input ?? '';
    editing = field;
    error = '';
    await tick();
    valueField?.focus();
  }

  function apply(remove = false) {
    if (disabled) return;
    try {
      const current = editing && fields.find((field) => field.id === editing?.id)?.value;
      if (editing && (!current || current.type !== editing.value?.type || current.input !== editing.value.input)) {
        throw new Error(t('Property changed. Select it again to edit.'));
      }
      const key = editing?.name ?? name;
      if (remove) onchange(removeNoteProperty(source, key, editing?.parents));
      else if (!editing || fieldType !== editing.value?.type || input !== editing.value.input) {
        checkTagFieldInput(defined, input);
        onchange(setNoteProperty(source, key, { type: fieldType, input }, Boolean(editing), editing?.parents));
      }
      clear();
      void tick().then(() => nameField?.focus());
    } catch (failure) { error = uiErrorMessage(failure); }
  }
</script>

{#if properties.error}
  <p class="modal-error" role="alert">{properties.error}</p>
{:else}
  <div class="modal-form">
    <label>{t("Footnote placement")}
      <select value={placement} {disabled} onchange={(event) => changeFootnotePlacement(event.currentTarget)}>
        {#each footnotePlacements as option (option)}
          <option value={option}>{option === 'document' ? t('End of note') : option === 'heading' ? t('After each heading section') : t('After Heading {level} sections', { level: option[1] })}</option>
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
        {#each fields as field (field.id)}
          <li>
            {#if field.value}
              {@const value = field.value}
              {@const display = value.input || labels[value.type]}
              {@const parts = previewParts(display)}
              {#if parts.some(({ target }) => target)}
                <button class="secondary property-edit" type="button" {disabled} onclick={() => edit(field.label, field)}>
                  <strong>{field.label}</strong>
                </button>
                <span class="muted property-links">
                  {#each parts as part}
                    {#if part.target}
                      {@const target = part.target}
                      <a href="#note-properties" title={target} aria-disabled={disabled}
                        onclick={(event) => { event.preventDefault(); if (!disabled) onlink(target); }}>{part.text}</a>
                    {:else}{part.text.replace(/\n/g, ', ')}{/if}
                  {/each}
                </span>
              {:else}
                <button class="secondary" type="button" {disabled} onclick={() => edit(field.label, field)}>
                  <strong>{field.label}</strong><span class="muted">{display.replace(/\n/g, ', ')}</span>
                </button>
              {/if}
            {:else}
              <strong>{field.label}</strong><span class="muted">{t('Edit in source')}</span>
            {/if}
          </li>
        {/each}
        {#each suggestions as [name, field] (name)}
          <li><button class="secondary" type="button" {disabled} onclick={() => edit(name)}>
            <strong>{name}</strong><span class="muted">{field.choices ? t('Add choice') : t('Add {type}', { type: labels[field.type] })}</span>
          </button></li>
        {/each}
      </ul>
    {/if}
    <form class="property-form" onsubmit={(event) => { event.preventDefault(); apply(); }}>
      <div class="property-fields">
        <label>{t('Name')}<input bind:this={nameField} bind:value={name} required readonly={!!editing} {disabled} data-property-name /></label>
        <label>{t('Type')}<select value={fieldType} disabled={disabled || !!defined} onchange={(event) => type = event.currentTarget.value as PropertyType}>
          {#each propertyTypes as kind (kind)}<option value={kind}>{kind === 'text' && defined?.choices ? t('Choice') : labels[kind]}</option>{/each}
        </select></label>
      </div>
      {#if defined?.choices}
        <label>{t('Value')}<select bind:this={valueField} bind:value={input} {disabled} required>
          {#if !defined.choices.includes(input)}<option value={input} disabled>{input || t('Choose a value')}</option>{/if}
          {#each defined.choices as choice (choice)}<option value={choice}>{choice}</option>{/each}
        </select></label>
      {:else if fieldType === 'checkbox'}
        <label class="check-label"><input type="checkbox" bind:this={valueField} checked={input === 'true'} {disabled}
          onchange={(event) => input = String(event.currentTarget.checked)} /> {t("Value")}</label>
      {:else if fieldType === 'number' || fieldType === 'date'}
        <label>{t('Value')}<input type={fieldType === 'number' ? 'text' : 'date'} inputmode={fieldType === 'number' ? 'decimal' : undefined}
          bind:this={valueField} bind:value={input} {disabled} required /></label>
      {:else}
        {#key editing?.id}
          <PropertyWikiInput list={fieldType === 'list'} bind:field={valueField} bind:value={input} {disabled} onsuggest={onwikisuggestions} />
        {/key}
      {/if}
      {#if error}<p class="property-error" role="alert">{error}</p>{/if}
      <div class="recovery-actions">
        <button class="primary" type="submit" disabled={disabled || !name.trim()}>{editing ? t('Save property') : t('Add property')}</button>
        {#if editing}
          <button class="secondary" type="button" {disabled} onclick={() => apply(true)}>{t('Remove property')}</button>
          <button class="secondary" type="button" onclick={clear}>{t('Cancel edit')}</button>
        {/if}
      </div>
    </form>
  </div>
{/if}
