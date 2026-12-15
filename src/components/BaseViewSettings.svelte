<script lang="ts">
  import { untrack } from 'svelte';
  import { baseRows, propertyInventory, record } from '../lib/bases/model';
  import type { BaseDefinition, BaseView, RawConfig } from '../lib/bases/model';
  import { compileExpression } from '../lib/bases/expression';
  import { summaryNames } from '../lib/bases/evaluate';
  import type { Workspace } from '../lib/workspace.svelte';
  import type { PluginBaseViewOption } from '@lode/plugin-sdk';
  import { baseViewOptions, baseViewOptionValue } from '../lib/plugin-bases';

  let { model, base, view, busy, pluginViews = [], onsave, oncancel }: {
    model: Workspace; base: BaseDefinition; view?: BaseView; busy: boolean;
    pluginViews?: readonly { type: string; title: string; options?: readonly PluginBaseViewOption[] }[];
    onsave: (changes: RawConfig, formula?: { name: string; expression: string }) => void;
    oncancel: () => void;
  } = $props();
  const id = $props.id();
  const initial = untrack(() => view?.config ?? {});
  const initialGroup = record(initial.groupBy);
  const sortRules = Array.isArray(initial.sort) ? initial.sort.map(record) : [];
  const initialSort = sortRules[0] ?? {};
  const initialSummaries = record(initial.summaries);
  const firstSummary = Object.entries(initialSummaries)[0];
  let name = $state(untrack(() => view?.name ?? ''));
  let type = $state(typeof initial.type === 'string' ? initial.type : 'table');
  let order = $state(untrack(() => view?.order.join('\n') ?? 'file.name'));
  let filter = $state(typeof initial.filters === 'string' ? initial.filters : '');
  let groupBy = $state(typeof initialGroup.property === 'string' ? initialGroup.property : '');
  let groupDirection = $state(String(initialGroup.direction ?? 'ASC').toUpperCase());
  let sortBy = $state(typeof initialSort.property === 'string' ? initialSort.property : '');
  let sortDirection = $state(String(initialSort.direction ?? 'ASC').toUpperCase());
  let summaryColumn = $state(firstSummary?.[0] ?? '');
  let summary = $state(typeof firstSummary?.[1] === 'string' ? firstSummary[1] : 'Count');
  let limit = $state<number | undefined>(typeof initial.limit === 'number' ? initial.limit : undefined);
  let image = $state(typeof initial.image === 'string' ? initial.image : '');
  let formulaName = $state('');
  let formulaSource = $state('');
  let error = $state('');
  let optionDraft = $state<Record<string, RawConfig>>({});
  const options = $derived(pluginViews.find((view) => view.type === type)?.options ?? []);
  const choices = $derived([
    ...['name', 'path', 'folder', 'ext', 'size', 'ctime', 'mtime', 'tags'].map((key) => 'file.' + key),
    ...propertyInventory(baseRows(model.searchCorpus).values()).map(({ name }) => 'note.' + name),
    ...Object.keys(record(base.config.formulas)).map((key) => 'formula.' + key),
  ]);

  function addColumn(column: string) {
    if (column && !order.split('\n').includes(column)) order = (order.trim() ? order.trimEnd() + '\n' : '') + column;
  }

  function optionValue(option: PluginBaseViewOption) {
    return baseViewOptionValue(option, optionDraft[type]?.[option.id] ?? baseViewOptions(initial, type)[option.id]);
  }

  function setOption(option: PluginBaseViewOption, value: string | number | boolean) {
    optionDraft[type] = { ...optionDraft[type], [option.id]: value };
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    error = '';
    try {
      if (!name.trim()) throw new Error('Enter a view name.');
      if (filter.trim()) compileExpression(filter);
      const columns = [...new Set(order.split('\n').map((line) => line.trim()).filter(Boolean))];
      let formula: { name: string; expression: string } | undefined;
      if (formulaName.trim() || formulaSource.trim()) {
        if (!/^[\p{L}_][\p{L}\p{N}_ -]*$/u.test(formulaName.trim()) || !formulaSource.trim()) throw new Error('Enter a formula name and expression.');
        compileExpression(formulaSource);
        formula = { name: formulaName.trim(), expression: formulaSource.trim() };
        const key = 'formula.' + formula.name;
        if (!columns.includes(key)) columns.push(key);
      }
      const summaries = { ...initialSummaries };
      if (firstSummary && firstSummary[0] !== summaryColumn) delete summaries[firstSummary[0]];
      if (summaryColumn) summaries[summaryColumn] = summary;
      onsave({
        name: name.trim(), type, order: columns.length ? columns : ['file.name'],
        filters: filter.trim() || (typeof initial.filters === 'object' ? initial.filters : undefined),
        groupBy: groupBy.trim() ? { ...initialGroup, property: groupBy.trim(), direction: groupDirection } : undefined,
        ...(groupBy.trim() !== initialGroup.property ? { groupOrder: undefined } : {}),
        sort: sortBy.trim() ? [{ ...initialSort, property: sortBy.trim(), direction: sortDirection },
          ...sortRules.slice(1).filter((rule) => rule.property !== sortBy.trim())] : undefined,
        summaries: Object.keys(summaries).length ? summaries : undefined,
        limit: limit === undefined ? undefined : Math.max(0, Math.trunc(limit)),
        image: image.trim() || undefined,
        ...(options.length ? { pluginOptions: {
          ...record(initial.pluginOptions),
          [type]: { ...baseViewOptions(initial, type), ...Object.fromEntries(options.map((option) => [option.id, optionValue(option)])) },
        } } : {}),
      }, formula);
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<form class="view-settings" onsubmit={submit}>
  <div class="settings-grid">
    <label>View name <input required bind:value={name} /></label>
    <label>Layout <select bind:value={type}>
      <option value="table">Table</option><option value="list">List</option><option value="cards">Gallery</option>
      {#each pluginViews as view (view.type)}<option value={view.type}>{view.title}</option>{/each}
      {#if view && !['table', 'list', 'cards'].includes(view.type) && !pluginViews.some(({ type }) => type === view?.type)}
        <option value={view.type}>{view.type}</option>
      {/if}
    </select></label>
    <label>Sort by <input list={id} bind:value={sortBy} /></label>
    <label>Sort order <select bind:value={sortDirection}><option value="ASC">Ascending</option><option value="DESC">Descending</option></select></label>
    <label>Group by <input list={id} bind:value={groupBy} /></label>
    <label>Group order <select bind:value={groupDirection}><option value="ASC">Ascending</option><option value="DESC">Descending</option></select></label>
    <label>Summary property <input list={id} bind:value={summaryColumn} /></label>
    <label>Calculation <select bind:value={summary}>
      {#each [...new Set([...summaryNames, ...Object.keys(record(base.config.summaries)), summary])] as item (item)}<option value={item}>{item}</option>{/each}
    </select></label>
    <label>Maximum results <input type="number" min="0" step="1" bind:value={limit} /></label>
    {#if type === 'cards'}<label>Cover image property <input list={id} bind:value={image} /></label>{/if}
    {#each options as option (option.id)}
      {#if option.type === 'checkbox'}
        <label>{option.label}<input type="checkbox" checked={optionValue(option) === true} onchange={(event) => setOption(option, event.currentTarget.checked)} /></label>
      {:else if option.type === 'number'}
        <label>{option.label}<input type="number" step="any" value={optionValue(option)} oninput={(event) => setOption(option, event.currentTarget.valueAsNumber)} /></label>
      {:else}
        <label>{option.label}<input value={optionValue(option)} oninput={(event) => setOption(option, event.currentTarget.value)} /></label>
      {/if}
    {/each}
  </div>
  <label>View filter <input placeholder={'status == "Active"'} bind:value={filter} /></label>
  {#if initial.filters && typeof initial.filters === 'object'}<small class="muted">Edit grouped filters in YAML or replace them with an expression.</small>{/if}
  <label>Columns (one property per line, in display order) <textarea rows="4" bind:value={order} spellcheck="false"></textarea></label>
  <label>Add a column <select onchange={(event) => { addColumn(event.currentTarget.value); event.currentTarget.value = ''; }}>
    <option value="">Choose a property</option>
    {#each choices as column (column)}<option value={column}>{column}</option>{/each}
  </select></label>
  <datalist {id}>{#each choices as column (column)}<option value={column}></option>{/each}</datalist>
  <details>
    <summary>Add or update a formula</summary>
    <div class="settings-grid">
      <label>Formula name <input bind:value={formulaName} /></label>
      <label>Expression <input placeholder="price * quantity" bind:value={formulaSource} /></label>
    </div>
  </details>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  <div class="settings-buttons">
    <button class="primary" type="submit" disabled={busy}>Save view</button>
    <button class="secondary" type="button" disabled={busy} onclick={oncancel}>Cancel</button>
  </div>
</form>

<style>
  .view-settings { border: 1px solid var(--line); border-radius: var(--lode-control-radius); display: grid; gap: 8px; padding: 10px; margin-block: 8px; }
  .settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(165px, 100%), 1fr)); gap: 8px; }
  label { display: grid; min-width: 0; gap: 3px; font-size: .86em; }
  textarea { resize: vertical; }
  .settings-buttons { display: flex; gap: 6px; }
</style>
