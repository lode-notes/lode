<script lang="ts">
  import { t } from '../../lib/i18n.svelte';
  import { noteTitle } from '../../lib/paths';
  import type { EditableRelationship } from './edit';
  import type { RelationshipGraph } from './graph';

  let { graph, path, disabled, editable, onopen, onconnect, oncreate }: {
    graph: RelationshipGraph;
    path: string;
    disabled: boolean;
    editable: boolean;
    onopen: (path: string) => void;
    onconnect: (field: EditableRelationship) => void;
    oncreate?: (title: string) => Promise<void>;
  } = $props();

  const labels = $derived({
    up: t('Parents'), down: t('Children'), prev: t('Previous'), next: t('Next'), same: t('Peers'),
    'relationship.references': t('References'),
  });
  const parents = $derived(graph.links(path, 'up'));
  const children = $derived(graph.links(path, 'down'));
  const references = $derived([...graph.groups(path)].filter(([field]) => field !== 'up' && field !== 'down'));
  let field = $state<EditableRelationship>('down');
  let title = $state('');
  let creating = $state(false);
  let error = $state('');

  function label(field: string) {
    if (Object.hasOwn(labels, field)) return labels[field as EditableRelationship];
    const incoming = field.startsWith('incoming:');
    const name = field.slice(incoming ? 'incoming:relationship.'.length : 'relationship.'.length);
    return incoming ? t('Incoming · {name}', { name }) : name;
  }

  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (!oncreate || disabled || !editable || creating || !title.trim()) return;
    creating = true;
    error = '';
    try {
      await oncreate(title);
      title = '';
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    } finally {
      creating = false;
    }
  }
</script>

{#snippet nodes(name: string, targets: ReadonlySet<string>)}
  <section aria-label={name}>
    <h3>{name}</h3>
    <ul>
      {#each targets as target (target)}
        <li><button type="button" title={target} {disabled} onclick={() => onopen(target)}>{noteTitle(target)}</button></li>
      {/each}
    </ul>
  </section>
{/snippet}

<div class="graph" aria-label={t('Relationship graph')} role="group">
  <div class="layout" class:has-references={references.length > 0}>
    <div class="hierarchy">
      {#if parents.size}{@render nodes(labels.up, parents)}{/if}
      <strong aria-current="page" title={path}>{noteTitle(path)}</strong>
      {#if children.size}{@render nodes(labels.down, children)}{/if}
    </div>
    {#if references.length}
      <div class="references">
        {#each references as [field, targets] (field)}
          {@render nodes(label(field), targets)}
        {/each}
      </div>
    {/if}
  </div>
  <div class="connect">
    <select aria-label={t('Relationship type')} bind:value={field} disabled={disabled || !editable}>
      <option value="up">{t('Parent')}</option>
      <option value="down">{t('Child')}</option>
      <option value="prev">{labels.prev}</option>
      <option value="next">{labels.next}</option>
      <option value="same">{t('Peer')}</option>
      <option value="relationship.references">{t('Reference')}</option>
    </select>
    <button type="button" disabled={disabled || !editable} onclick={() => onconnect(field)}>{t('Connect note…')}</button>
  </div>
  {#if oncreate}
    <details>
      <summary>{t('Create linked child')}</summary>
      <form onsubmit={create}>
        <input aria-label={t('Child note title')} placeholder={t('Note title')} bind:value={title} required
          disabled={disabled || !editable || creating} />
        <button type="submit" disabled={disabled || !editable || creating || !title.trim()}>{t('Create')}</button>
        {#if error}<p role="alert">{error}</p>{/if}
      </form>
    </details>
  {/if}
</div>

<style>
  .graph, .hierarchy, .references, form { display: grid; gap: 8px; }
  .graph { padding: 10px; }
  .layout { display: grid; align-items: center; }
  .has-references { grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 8px; }
  .hierarchy { justify-items: center; text-align: center; }
  section, strong, button, input { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
  .hierarchy section { position: relative; }
  .hierarchy section:first-child::after, .hierarchy section:last-child::before {
    content: ''; position: absolute; inset-inline-start: 50%; height: 8px; border-inline-start: 1px solid var(--line);
  }
  .hierarchy section:first-child::after { top: 100%; }
  .hierarchy section:last-child::before { bottom: 100%; }
  strong, section { border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: 4px 6px; }
  strong { background: var(--highlight); }
  .references { border-inline-start: 1px solid var(--line); padding-inline-start: 8px; }
  h3 { margin: 0; color: var(--muted); font-size: .85rem; }
  ul { display: flex; flex-wrap: wrap; gap: 2px; margin: 0; padding: 0; list-style: none; }
  .hierarchy ul { justify-content: center; }
  li { min-width: 0; }
  li button { background: transparent; border-color: transparent; color: var(--link); padding: 2px 4px; }
  li button:hover:not(:disabled) { background: var(--highlight); }
  .connect { display: flex; gap: 4px; flex-wrap: wrap; }
  summary { cursor: pointer; }
  form { margin-top: 6px; }
</style>
