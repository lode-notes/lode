<script lang="ts">
  import { noteProperties, setNoteProperty } from '../lib/frontmatter';
  import type { PropertyType } from '../lib/frontmatter';
  import { message } from '../lib/workspace.svelte';
  import { t } from '../lib/i18n.svelte';

  let { source, disabled, apply }: {
    source: string;
    disabled: boolean;
    apply: (next: string) => void;
  } = $props();

  const commonFields: Array<{ name: string; label: string; type: PropertyType }> = [
    { name: 'title', label: t('Title'), type: 'text' },
    { name: 'description', label: t('Description'), type: 'text' },
    { name: 'tags', label: t('Tags'), type: 'list' },
    { name: 'aliases', label: t('Aliases'), type: 'list' },
    { name: 'author', label: t('Author'), type: 'text' },
    { name: 'status', label: t('Status'), type: 'text' },
    { name: 'created', label: t('Created'), type: 'date' },
    { name: 'updated', label: t('Updated'), type: 'date' },
  ];
  const properties = $derived(noteProperties(source));
  const existing = $derived(new Map(properties.fields.map((field) => [field.name, field])));
  let error = $state('');

  function insert(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (disabled || properties.error) return;
    error = '';
    const values = new FormData(event.currentTarget);
    let next = source;
    try {
      for (const { name, type } of commonFields) {
        const field = existing.get(name);
        const input = String(values.get(name) ?? '').trim();
        if (input && (!field || field.value?.input === '')) next = setNoteProperty(next, name, { type, input }, !!field);
      }
      if (next === source) throw new Error(t('Enter at least one value to insert.'));
      apply(next);
    } catch (failure) { error = message(failure); }
  }
</script>

{#if properties.error}
  <p class="modal-error" role="alert">{properties.error}</p>
{:else}
  <form class="modal-form" onsubmit={insert}>
    <fieldset {disabled} class="yaml-fields">
      {#each commonFields as { name, label, type } (name)}
        {@const field = existing.get(name)}
        {@const filled = field !== undefined && field.value?.input !== ''}
        <label>{label}{#if type === 'list'} <small class="muted">{t('One per line')}</small>{/if}
          {#if type === 'list' || name === 'description'}
            <textarea {name} rows="2" readonly={filled} value={field?.value?.input ?? ''} placeholder={filled ? t('Existing property') : undefined}></textarea>
          {:else}
            <input {name} type={type === 'date' && !filled ? 'date' : 'text'} readonly={filled} value={field?.value?.input ?? ''}
              placeholder={filled ? t('Existing property') : undefined} autocomplete="off" />
          {/if}
        </label>
      {/each}
    </fieldset>
    {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
    <button class="primary" type="submit" {disabled}>{t('Insert YAML')}</button>
  </form>
{/if}

<style>
  .yaml-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 156px), 1fr)); gap: 10px; min-width: 0; border: 0; padding: 0; margin: 0; }
  label { display: block; min-width: 0; }
  input, textarea { display: block; margin-top: 4px; }
  :is(input, textarea)[readonly] { color: var(--muted); }
</style>
