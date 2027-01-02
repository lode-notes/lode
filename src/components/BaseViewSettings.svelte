<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { untrack } from 'svelte';
  import { parseDocument, stringify } from 'yaml';
  import { baseLayouts, baseRows, propertyInventory, record } from '../lib/bases/model';
  import type { BaseDefinition, BaseView, RawConfig } from '../lib/bases/model';
  import { compileExpression } from '../lib/bases/expression';
  import { compileFilter, summaryNames } from '../lib/bases/evaluate';
  import type { Workspace } from '../lib/workspace.svelte';
  import type { PluginBaseViewOption } from '@lode/plugin-sdk';
  import { baseViewOptions, baseViewOptionValue, findBaseView } from '../lib/plugin-bases';
  import BaseFilterEditor from './BaseFilterEditor.svelte';

  let { model, base, view, busy, pluginViews = [], onsave, oncancel }: {
    model: Workspace; base: BaseDefinition; view?: BaseView; busy: boolean;
    pluginViews?: readonly { type: string; title: string; options?: readonly PluginBaseViewOption[] }[];
    onsave: (changes: RawConfig, formula?: { name: string; expression: string }, baseChanges?: RawConfig) => void;
    oncancel: () => void;
  } = $props();
  const id = $props.id();
  const initial = untrack(() => view?.config ?? {});
  const initialGroup = record(initial.groupBy);
  const sortRules = Array.isArray(initial.sort) ? initial.sort.map(record) : [];
  const initialSummaries = record(initial.summaries);
  const initialGlobal = untrack(() => base.config.filters);
  const filterText = (value: unknown) => typeof value === 'string' ? value : value == null ? '' : stringify(value).trimEnd();
  const initialFilterText = filterText(initial.filters);
  const initialGlobalText = filterText(initialGlobal);
  let name = $state(untrack(() => view?.name ?? ''));
  let type = $state(typeof initial.type === 'string' ? initial.type : 'table');
  let order = $state(untrack(() => view?.order.join('\n') ?? 'file.name'));
  let filter = $state(initialFilterText);
  let globalFilter = $state(initialGlobalText);
  let groupBy = $state(typeof initialGroup.property === 'string' ? initialGroup.property : '');
  let groupDirection = $state(String(initialGroup.direction ?? 'ASC').toUpperCase());
  let sorts = $state(sortRules.map((rule) => ({ ...rule, property: String(rule.property ?? ''), direction: String(rule.direction ?? 'ASC').toUpperCase() })));
  let summaries = $state(Object.entries(initialSummaries).map(([column, name]) => ({ column, name: String(name) })));
  let customName = $state('');
  let customSource = $state('');
  let limit = $state<number | undefined>(typeof initial.limit === 'number' ? initial.limit : undefined);
  let image = $state(typeof initial.image === 'string' ? initial.image : '');
  let imageFit = $state(String(initial.imageFit ?? 'cover'));
  let imageAspectRatio = $state<number | undefined>(typeof initial.imageAspectRatio === 'number' ? initial.imageAspectRatio : undefined);
  let cardSize = $state<number | undefined>(typeof initial.cardSize === 'number' ? initial.cardSize : undefined);
  let columnWidth = $state<number | undefined>(typeof initial.columnWidth === 'number' ? initial.columnWidth : undefined);
  let rowHeight = $state<number | undefined>(typeof initial.rowHeight === 'number' ? initial.rowHeight : undefined);
  let markers = $state(String(initial.markers ?? ''));
  let separator = $state(String(initial.separator ?? ', '));
  let indentProperties = $state(initial.indentProperties === true);
  let formulaName = $state('');
  let formulaSource = $state('');
  let error = $state('');
  let optionDraft = $state<Record<string, RawConfig>>({});
  const options = $derived(findBaseView(pluginViews, type)?.options ?? []);
  const originalProvider = $derived(view && findBaseView(pluginViews, view.type));
  const choices = $derived([
    ...['name', 'path', 'folder', 'ext', 'size', 'ctime', 'mtime', 'tags', 'links', 'backlinks', 'embeds'].map((key) => 'file.' + key),
    ...new Set([
      ...propertyInventory(baseRows(model.searchCorpus).values()).map(({ name }) => 'note.' + name),
      ...[...model.tagSchemas.values()].flatMap((schema) => typeof schema === 'string' ? [] : [...schema.fields.keys()].map((name) => 'note.' + name)),
    ]),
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

  function readFilter(text: string) {
    const source = text.trim();
    if (!source) return undefined;
    if (!/^(?:and|or|not):\s/u.test(source) && !/^\{\s*(?:and|or|not):/u.test(source)) {
      compileExpression(source);
      return source;
    }
    const yaml = parseDocument(source);
    if (yaml.errors.length) throw new Error(yaml.errors[0].message);
    const value: unknown = yaml.toJS({ maxAliasCount: 0 });
    compileFilter(value);
    return value;
  }

  function shiftSort(index: number, step: number) {
    const next = [...sorts];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    sorts = next;
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    error = '';
    try {
      if (!name.trim()) throw new Error(t('Enter a view name.'));
      const columns = [...new Set(order.split('\n').map((line) => line.trim()).filter(Boolean))];
      let formula: { name: string; expression: string } | undefined;
      if (formulaName.trim() || formulaSource.trim()) {
        if (!/^[\p{L}_][\p{L}\p{N}_ -]*$/u.test(formulaName.trim()) || !formulaSource.trim()) throw new Error(t('Enter a formula name and expression.'));
        compileExpression(formulaSource);
        formula = { name: formulaName.trim(), expression: formulaSource.trim() };
        const key = 'formula.' + formula.name;
        if (!columns.includes(key)) columns.push(key);
      }
      const baseChanges: RawConfig = {};
      if (globalFilter !== initialGlobalText) baseChanges.filters = readFilter(globalFilter);
      if (customName.trim() || customSource.trim()) {
        if (!customName.trim() || !customSource.trim()) throw new Error(t('Enter a summary name and expression.'));
        compileExpression(customSource);
        baseChanges.summaries = { [customName.trim()]: customSource.trim() };
      }
      const calculations = Object.fromEntries(summaries.filter(({ column }) => column.trim()).map(({ column, name }) => [column.trim(), name]));
      const nextSort = sorts.filter(({ property }) => property.trim()).map((rule) => ({ ...rule, property: rule.property.trim() }));
      onsave({
        name: name.trim(), type, order: columns.length ? columns : ['file.name'],
        ...(filter !== initialFilterText ? { filters: readFilter(filter) } : {}),
        groupBy: groupBy.trim() ? { ...initialGroup, property: groupBy.trim(), direction: groupDirection } : undefined,
        ...(groupBy.trim() !== initialGroup.property ? { groupOrder: undefined } : {}),
        sort: nextSort.length ? nextSort : undefined,
        summaries: Object.keys(calculations).length ? calculations : undefined,
        limit: limit === undefined ? undefined : Math.max(0, Math.trunc(limit)),
        ...((type === 'cards' || type === 'kanban') && { image: image.trim() || undefined, imageFit, imageAspectRatio,
          ...(type === 'cards' ? { cardSize } : { columnWidth }) }),
        ...(type === 'table' && rowHeight !== initial.rowHeight ? { rowHeight } : {}),
        ...(type === 'list' && markers ? { markers, separator, indentProperties } : type === 'list' ? { markers: undefined } : {}),
        ...(options.length ? { pluginOptions: {
          ...record(initial.pluginOptions),
          [type]: { ...baseViewOptions(initial, type), ...Object.fromEntries(options.map((option) => [option.id, optionValue(option)])) },
        } } : {}),
      }, formula, baseChanges);
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<form class="view-settings" onsubmit={submit}>
  <div class="settings-grid">
    <label>{t("View name")} <input required bind:value={name} /></label>
    <label>{t("Layout")} <select bind:value={type}>
      <option value="table">{t('Table')}</option><option value="list">{t('List')}</option><option value="cards">{t('Gallery')}</option><option value="kanban">{t('Board')}</option>
      {#each pluginViews as provider (provider.type)}
        <option value={view && provider === originalProvider ? view.type : provider.type}>{provider.title}</option>
      {/each}
      {#if view && !baseLayouts.some((type) => type === view?.type) && !originalProvider}
        <option value={view.type}>{view.type}</option>
      {/if}
    </select></label>
    <label>{t("Group by")} <input list={id} bind:value={groupBy} /></label>
    <label>{t("Group order")} <select bind:value={groupDirection}><option value="ASC">{t('Ascending')}</option><option value="DESC">{t('Descending')}</option></select></label>
    <label>{t("Maximum results")} <input type="number" min="0" step="1" bind:value={limit} /></label>
    {#if type === 'table'}<label>{t("Row height (px)")} <input type="number" min="0" max="400" bind:value={rowHeight} /></label>{/if}
    {#if type === 'cards' || type === 'kanban'}
      <label>{t("Cover image property")} <input list={id} bind:value={image} /></label>
      <label>{t("Image fit")} <select bind:value={imageFit}><option value="cover">{t('Fill')}</option><option value="contain">{t('Fit')}</option></select></label>
      <label>{t("Image aspect ratio")} <input type="number" min="0.1" max="10" step="any" bind:value={imageAspectRatio} /></label>
      {#if type === 'cards'}<label>{t("Card width (px)")} <input type="number" min="100" max="800" bind:value={cardSize} /></label>
      {:else}<label>{t("Column width (px)")} <input type="number" min="120" max="800" bind:value={columnWidth} /></label>{/if}
    {:else if type === 'list'}
      <label>{t("List style")} <select bind:value={markers}><option value="">{t('Details')}</option><option value="bullets">{t('Bullets')}</option><option value="numbers">{t('Numbers')}</option><option value="none">{t('No markers')}</option></select></label>
      {#if markers}<label>{t("Indent properties")} <input type="checkbox" bind:checked={indentProperties} /></label>{/if}
      {#if markers && !indentProperties}<label>{t("Property separator")} <input bind:value={separator} /></label>{/if}
    {/if}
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
  <details open={Boolean(initialFilterText || initialGlobalText)}>
    <summary>{t('Filters')}</summary>
    <div class="settings-grid">
      <BaseFilterEditor label={t("All views")} placeholder={'file.ext == "md"'} bind:text={globalFilter} {choices} read={readFilter} />
      <BaseFilterEditor label={t("View filter")} placeholder={'status == "Active"'} bind:text={filter} {choices} read={readFilter} />
    </div>
  </details>
  <details open={sorts.length > 0}>
    <summary>{t('Sort rules')}</summary>
    {#each sorts as rule, index}
      <div class="settings-row">
        <label>{t("Sort by")} <input list={id} bind:value={rule.property} /></label>
        <label>{t("Sort order")} <select bind:value={rule.direction}><option value="ASC">{t('Ascending')}</option><option value="DESC">{t('Descending')}</option></select></label>
        <button class="secondary" type="button" disabled={index === 0} aria-label={t('Move sort {sort} up', { sort: index + 1 })} onclick={() => shiftSort(index, -1)}>↑</button>
        <button class="secondary" type="button" disabled={index === sorts.length - 1} aria-label={t('Move sort {sort} down', { sort: index + 1 })} onclick={() => shiftSort(index, 1)}>↓</button>
        <button class="secondary" type="button" onclick={() => sorts = sorts.filter((_, item) => item !== index)}>{t('Remove sort')}</button>
      </div>
    {/each}
    <button class="secondary" type="button" onclick={() => sorts.push({ property: '', direction: 'ASC' })}>{t('Add sort')}</button>
  </details>
  <details open={summaries.length > 0}>
    <summary>{t('Column summaries')}</summary>
    {#each summaries as entry, index}
      <div class="settings-row">
        <label>{t("Summary property")} <input list={id} bind:value={entry.column} /></label>
        <label>{t("Calculation")} <select bind:value={entry.name}>
          {#each [...new Set([...summaryNames, ...Object.keys(record(base.config.summaries)), customName.trim(), entry.name].filter(Boolean))] as item (item)}<option value={item}>{item}</option>{/each}
        </select></label>
        <button class="secondary" type="button" onclick={() => summaries = summaries.filter((_, item) => item !== index)}>{t('Remove summary')}</button>
      </div>
    {/each}
    <button class="secondary" type="button" onclick={() => summaries.push({ column: '', name: 'Count' })}>{t('Add summary')}</button>
    <div class="settings-grid">
      <label>{t("Custom summary name")} <input bind:value={customName} /></label>
      <label>{t("Custom summary expression")} <input placeholder={t('values.mean().round(2)')} bind:value={customSource} /></label>
    </div>
  </details>
  <label>{t("Columns (one property per line, in display order)")} <textarea rows="4" bind:value={order} spellcheck="false"></textarea></label>
  <label>{t("Add a column")} <select onchange={(event) => { addColumn(event.currentTarget.value); event.currentTarget.value = ''; }}>
    <option value="">{t('Choose a property')}</option>
    {#each choices as column (column)}<option value={column}>{column}</option>{/each}
  </select></label>
  <datalist {id}>{#each choices as column (column)}<option value={column}></option>{/each}</datalist>
  <details>
    <summary>{t('Add or update a formula')}</summary>
    <div class="settings-grid">
      <label>{t("Formula name")} <input bind:value={formulaName} /></label>
      <label>{t("Expression")} <input placeholder={t('price * quantity')} bind:value={formulaSource} /></label>
    </div>
  </details>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  <div class="settings-buttons">
    <button class="primary" type="submit" disabled={busy}>{t('Save view')}</button>
    <button class="secondary" type="button" disabled={busy} onclick={oncancel}>{t('Cancel')}</button>
  </div>
</form>

<style>
  .view-settings { border: 1px solid var(--line); border-radius: var(--lode-control-radius); display: grid; gap: 8px; padding: 10px; margin-block: 8px; }
  .settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(165px, 100%), 1fr)); gap: 8px; }
  label { display: grid; min-width: 0; gap: 3px; font-size: .86em; }
  textarea { resize: vertical; }
  .settings-buttons { display: flex; gap: 6px; }
  .settings-row { display: flex; flex-wrap: wrap; align-items: end; gap: 6px; margin-block: 6px; }
  details { padding: 6px 0; }
  details > summary { cursor: pointer; margin-bottom: 5px; }
</style>
