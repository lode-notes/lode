<script lang="ts">
  import { isMarkdown } from '../lib/paths';
  import { propertyTypes } from '../lib/frontmatter';
  import type { PropertyType, PropertyValue } from '../lib/frontmatter';
  import { baseRows, columnTitle, propertyName } from '../lib/bases/model';
  import type { BaseDefinition, BaseRow, BaseView } from '../lib/bases/model';
  import type { Workspace } from '../lib/workspace.svelte';
  import type { SearchDocument } from '../lib/vault-search';
  import { baseText } from '../lib/bases/expression';
  import type { BaseFunctions } from '../lib/bases/expression';
  import { evaluateBase } from '../lib/bases/evaluate';
  import type { EvaluatedRow } from '../lib/bases/evaluate';
  import BaseCover from './BaseCover.svelte';
  import LiveBaseResults from './LiveBaseResults.svelte';
  import type { LiveBaseView } from '../lib/plugin-bases';

  let { model, base, view, onopen, pluginView, functions, path, embedPath }: {
    model: Workspace; base: BaseDefinition; view: BaseView; onopen: (path: string) => void; pluginView?: LiveBaseView;
    functions?: BaseFunctions; path?: string; embedPath?: string;
  } = $props();

  let cache = new Map<string, BaseRow>();
  const corpus = $derived(model.searchCorpus);
  const needsDates = $derived(/\bfile\.(?:ctime|mtime|cday|mday)\b/u.test(JSON.stringify([base.config, view.config])));
  let timed = $state.raw<{ from: readonly SearchDocument[]; rows: readonly SearchDocument[] }>();
  $effect(() => {
    const from = corpus;
    const controller = new AbortController();
    if (needsDates) void model.searchDatedCorpus(from, controller.signal).then((rows) => {
      if (!controller.signal.aborted) timed = { from, rows };
    }).catch(() => {});
    return () => controller.abort();
  });
  const result = $derived.by(() => {
    if (needsDates && timed?.from !== corpus) return;
    const documents = needsDates ? timed!.rows : corpus;
    cache = baseRows(documents, cache, base.config.language === 'dataview');
    const links = /\bfile\.(?:hasLink|links|outlinks)\b/u.test(JSON.stringify([base.config, view.config])) ? model.resolver : undefined;
    try {
      const value = evaluateBase(cache.values(), base, pluginView ? { ...view, type: 'table' } : view, {
        functions,
        ...(links && { links: (path) => model.indexedLinks(path), resolve: (origin, link) => links.resolve(origin, link) }),
      });
      return { value, error: '' };
    } catch (failure) { return { error: failure instanceof Error ? failure.message : String(failure) }; }
  });
  const visibleGroups = $derived.by(() => {
    let remaining = shown;
    return result?.value?.groups.flatMap((group) => {
      if (remaining <= 0) return [];
      const items = group.rows.slice(0, remaining);
      remaining -= items.length;
      return [{ group, items }];
    }) ?? [];
  });
  let shown = $state(40);
  let editing = $state.raw<{ path: string; source: string; name: string; exists: boolean }>();
  let input = $state('');
  let type = $state<PropertyType>('text');
  let saving = $state(false);
  let error = $state('');
  const labels: Record<PropertyType, string> = { text: 'Text', number: 'Number', checkbox: 'Checkbox', date: 'Date', list: 'List' };

  function edit(row: BaseRow, name: string, current?: PropertyValue) {
    if (row.document.source === undefined || model.busy) return;
    editing = { path: row.path, source: row.document.source, name, exists: Boolean(current) };
    type = current?.type ?? 'text';
    input = current?.input ?? '';
    error = '';
  }

  async function save(value?: PropertyValue) {
    if (!editing || saving || model.busy) return;
    saving = true;
    error = '';
    try {
      await model.editBaseProperty(editing.path, editing.name, editing.source, value);
      editing = undefined;
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { saving = false; }
  }
</script>

{#snippet cell(item: EvaluatedRow, column: string)}
  {@const row = item.row}
  {@const name = propertyName(column)}
  {@const field = name && row.properties.fields.find((entry) => entry.name === name)}
  {@const value = item.get(column)}
  {#if column === 'file.name'}
    <button type="button" class="base-link" title={row.path} onclick={() => onopen(row.path)}>{row.name}</button>
  {:else if item.errors.has(column)}
    <span class="cell-error" title={item.errors.get(column)}>{item.errors.get(column)}</span>
  {:else if name && isMarkdown(row.path) && row.document.source !== undefined && !row.properties.error && (field ? field.value : !row.data.has(name))}
    <button type="button" class="base-cell" aria-label={'Edit ' + name + ' in ' + row.name}
      disabled={model.busy} onclick={() => edit(row, name, field ? field.value : undefined)}>
      {baseText(value) || '—'}
    </button>
  {:else}
    <span class="muted">{baseText(value) || (field && !field.value ? 'In source' : '—')}</span>
  {/if}
{/snippet}

<div class="base-results">
  {#if editing}
    <form class="property-form" onsubmit={(event) => { event.preventDefault(); void save({ type, input }); }}>
      <strong>{editing.name} · {editing.path}</strong>
      <label>Type <select bind:value={type}>{#each propertyTypes as kind}<option value={kind}>{labels[kind]}</option>{/each}</select></label>
      {#if type === 'checkbox'}
        <label><input type="checkbox" checked={input === 'true'} onchange={(event) => input = String(event.currentTarget.checked)} /> Checked</label>
      {:else if type === 'list'}
        <label>Values (one per line) <textarea rows="3" bind:value={input}></textarea></label>
      {:else}
        <label>Value <input type={type === 'date' ? 'date' : 'text'} inputmode={type === 'number' ? 'decimal' : undefined} bind:value={input} /></label>
      {/if}
      <div class="base-actions">
        <button class="primary" type="submit" disabled={saving || model.busy}>Save property</button>
        {#if editing.exists}<button class="secondary" type="button" disabled={saving || model.busy} onclick={() => save()}>Remove property</button>{/if}
        <button class="secondary" type="button" disabled={saving} onclick={() => { editing = undefined; error = ''; }}>Cancel</button>
      </div>
    </form>
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if result?.error}
    <p class="modal-error" role="alert">{result.error}</p>
  {/if}
  {#if pluginView}
    {#key pluginView}
      <LiveBaseResults plugin={pluginView} {base} {view} result={result?.value} indexing={model.indexing} {path} {embedPath} {onopen} />
    {/key}
  {:else if result?.value}
    <p class="muted base-count" role="status">{result.value.count} {result.value.count === 1 ? 'file' : 'files'}{model.indexing ? ' · Indexing…' : ''}</p>
    {#each visibleGroups as { group, items } (JSON.stringify(group.value))}
      <section class="base-group" aria-label={result.value.grouped ? baseText(group.value) || 'No value' : view.name}>
        {#if result.value.grouped}<h3>{baseText(group.value) || 'No value'} <small class="muted">{group.rows.length}</small></h3>{/if}
        {#if view.type === 'table'}
          <div class="base-scroll">
            <table aria-label={view.name}>
              <thead><tr>{#each view.order as column (column)}<th scope="col">{columnTitle(base, column)}</th>{/each}</tr></thead>
              <tbody>
                {#each items as item (item.row.path)}
                  <tr>{#each view.order as column (column)}<td>{@render cell(item, column)}</td>{/each}</tr>
                {/each}
              </tbody>
              {#if group.summaries.size || (!result.value.grouped && result.value.summary.size)}
                <tfoot><tr>{#each view.order as column (column)}
                  <td>{(result.value.grouped ? group.summaries : result.value.summary).get(column) ?? ''}</td>
                {/each}</tr></tfoot>
              {/if}
            </table>
          </div>
        {:else}
          <ul class:cards={view.type === 'cards'} class="base-items">
            {#each items as item (item.row.path)}
              <li>
                {#if view.type === 'cards' && typeof view.config.image === 'string'}
                  <BaseCover {model} origin={item.row.path} value={baseText(item.get(view.config.image))}
                    fit={typeof view.config.imageFit === 'string' ? view.config.imageFit : undefined}
                    ratio={typeof view.config.imageAspectRatio === 'number' && view.config.imageAspectRatio > 0 ? view.config.imageAspectRatio : 1} />
                {/if}
                {#if view.config.hideName !== true}{@render cell(item, 'file.name')}{/if}
                {#each view.order.filter((column) => column !== 'file.name') as column (column)}
                  <div class="base-detail"><span class="muted">{columnTitle(base, column)}</span>{@render cell(item, column)}</div>
                {/each}
              </li>
            {/each}
          </ul>
          {#each group.summaries as [column, text] (column)}
            <span class="muted base-count">{columnTitle(base, column)} · {text}</span>
          {/each}
        {/if}
      </section>
    {/each}
    {#if result.value.grouped || view.type !== 'table'}
      {#each result.value.summary as [column, text] (column)}
        <span class="muted base-count">{columnTitle(base, column)} · {text}</span>
      {/each}
    {/if}
    {#if shown < result.value.count}<button type="button" class="secondary" onclick={() => shown += 40}>Show more rows</button>{/if}
  {:else if !result?.error}<p class="muted" role="status">Reading file dates…</p>{/if}
</div>

<style>
  .base-results { display: grid; gap: 6px; min-width: 0; }
  .base-count { margin: 0; font-size: .82em; }
  .base-scroll { overflow: auto; }
  table { border-collapse: collapse; width: 100%; font-size: .88em; }
  :is(th, td) { border: 1px solid var(--line); text-align: start; padding: .3em .5em; }
  th { background: var(--field); white-space: nowrap; }
  :is(.base-link, .base-cell) { text-align: start; width: 100%; border-radius: var(--lode-control-radius); overflow-wrap: anywhere; }
  :is(.base-link, .base-cell):hover { background: var(--highlight); }
  .base-link { color: var(--accent); font-weight: 600; }
  .cell-error { color: var(--warning); }
  tfoot { font-weight: 600; background: var(--field); }
  .base-group { min-width: 0; }
  .base-group h3 { font-size: .92rem; margin: 4px 0; }
  .base-items { padding: 0; list-style: none; margin: 0; display: grid; gap: 6px; }
  .base-items.cards { grid-template-columns: repeat(auto-fit, minmax(min(170px, 100%), 1fr)); }
  .base-items li { border: 1px solid var(--line); padding: 6px; border-radius: var(--lode-control-radius); min-width: 0; }
  .base-detail { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 6px; font-size: .82rem; }
  .property-form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px; border: 1px solid var(--line); }
  .property-form strong { width: 100%; }
  .base-actions { display: flex; gap: 4px; flex-wrap: wrap; }
</style>
