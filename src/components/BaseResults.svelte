<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { uiErrorMessage } from '../lib/ui-error-message';
  import { fileName, isMarkdown, newNotePath, parentPath } from '../lib/paths';
  import { noteProperties, propertyTypes, setNoteProperty } from '../lib/frontmatter';
  import type { PropertyType, PropertyValue } from '../lib/frontmatter';
  import { baseRows, columnTitle, propertyName, record } from '../lib/bases/model';
  import type { BaseDefinition, BaseRow, BaseValue, BaseView } from '../lib/bases/model';
  import type { Workspace } from '../lib/workspace.svelte';
  import type { SearchDocument } from '../lib/vault-search';
  import { baseText } from '../lib/bases/expression';
  import type { BaseFunctions } from '../lib/bases/expression';
  import { evaluateBase } from '../lib/bases/evaluate';
  import type { EvaluatedRow } from '../lib/bases/evaluate';
  import BaseCover from './BaseCover.svelte';
  import LiveBaseResults from './LiveBaseResults.svelte';
  import type { LiveBaseView } from '../lib/plugin-bases';
  import { noteAttachmentReferences } from '../lib/markdown';
  import { checkTagFieldInput, resolveTagFields } from '../lib/tag-schemas';
  import { downloadBaseCsv, baseExport } from '../lib/bases/export';
  import BaseGroupSettings from './BaseGroupSettings.svelte';
  import BaseTable from './BaseTable.svelte';
  import DataviewCalendar from './DataviewCalendar.svelte';

  let { model, base, view, onopen, pluginView, functions, path, embedPath, ongroups, groupBusy }: {
    model: Workspace; base: BaseDefinition; view: BaseView; onopen: (path: string) => void; pluginView?: LiveBaseView;
    functions?: BaseFunctions; path?: string; embedPath?: string; ongroups?: (order: BaseValue[] | undefined) => void; groupBusy?: boolean;
  } = $props();

  let cache = new Map<string, BaseRow>();
  let search = $state('');
  let collapsed = $state<Record<string, boolean>>({});
  let creating = $state.raw<{ group: BaseValue; fromGroup: boolean }>();
  let noteName = $state('');
  let dragging = $state('');
  let managingGroups = $state(false);
  const board = $derived(view.type === 'kanban');
  const tasks = $derived(base.config.language === 'dataview' && view.type === 'task');
  const calendar = $derived(base.config.language === 'dataview' && view.type === 'calendar');
  const groupColumn = $derived(record(view.config.groupBy).property);
  const groupProperty = $derived(typeof groupColumn === 'string' ? propertyName(groupColumn) : undefined);
  const movableGroup = $derived(Boolean(groupProperty || groupColumn === 'file.folder'));
  const markedList = $derived(view.type === 'list' && ['bullets', 'numbers', 'none'].includes(String(view.config.markers)));
  const corpus = $derived(model.searchCorpus);
  const configuration = $derived(JSON.stringify([base.config, view.config]));
  const needsDates = $derived(/\b(?:ctime|mtime|cday|mday)\b|\bfile\s*[.\[]\s*["']?size\b/u.test(configuration));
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
    cache = baseRows(documents, cache, tasks ? 'task' : base.config.language === 'dataview');
    try {
      const value = evaluateBase(cache.values(), base, pluginView ? { ...view, type: 'table' } : view, {
        functions, origin: embedPath ?? path, search,
        resolve: (origin, link) => model.resolver.resolve(origin, link),
        ...(/\bembeds\b/u.test(configuration) && { embeds: (path) => {
          const source = cache.get(path)?.document.source;
          return source === undefined ? [] : noteAttachmentReferences(source).links.filter(({ embed }) => embed);
        } }),
      });
      return { value, error: '' };
    } catch (failure) { return { error: failure instanceof Error ? failure.message : String(failure) }; }
  });
  const visibleGroups = $derived.by(() => {
    let remaining = shown;
    return result?.value?.groups.flatMap((group) => {
      const closed = collapsed[JSON.stringify(group.value)] && !board;
      if (remaining <= 0 && group.rows.length && !board && !closed) return [];
      const items = closed ? [] : group.rows.slice(0, board ? shown : remaining);
      if (!board) remaining -= items.length;
      return [{ group, items }];
    }) ?? [];
  });
  let shown = $state(40);
  let editing = $state.raw<{ path: string; source: string; name: string; exists: boolean; tags: readonly string[] }>();
  let input = $state('');
  let type = $state<PropertyType>('text');
  let saving = $state(false);
  let error = $state('');
  let notice = $state('');
  function propertyTypeLabel(type: PropertyType) {
    return type === 'text' ? t('Text') : type === 'number' ? t('Number') : type === 'checkbox' ? t('Checkbox') : type === 'date' ? t('Date') : t('List');
  }
  const defined = $derived(editing && resolveTagFields(editing.tags, model.tagSchemas).fields.get(editing.name));
  const fieldType = $derived(defined?.type ?? type);

  async function toggleTask(item: EvaluatedRow, input: HTMLInputElement) {
    const { task, row } = item;
    if (!task || row.document.source === undefined) return;
    const checked = input.checked;
    input.checked = task.completed;
    if (saving || model.busy) return;
    saving = true;
    error = '';
    try {
      await model.toggleDataviewTask(row.path, row.document.source, task.offset, checked);
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { saving = false; }
  }

  function edit(row: BaseRow, name: string, current?: PropertyValue) {
    if (row.document.source === undefined || model.busy) return;
    editing = { path: row.path, source: row.document.source, name, exists: Boolean(current), tags: row.document.tags ?? [] };
    type = current?.type ?? 'text';
    input = current?.input ?? '';
    error = '';
  }

  async function save(value?: PropertyValue) {
    if (!editing || saving || model.busy) return;
    saving = true;
    error = '';
    try {
      if (value) checkTagFieldInput(defined, value.input);
      await model.editBaseProperty(editing.path, editing.name, editing.source, value);
      editing = undefined;
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { saving = false; }
  }

  function groupValue(value: BaseValue): PropertyValue | undefined {
    if (value === null) return;
    if (Array.isArray(value)) {
      if (value.some((entry) => typeof entry !== 'string' || !entry || /[\r\n]/u.test(entry))) throw new Error(t('This group value needs a source edit.'));
      return { type: 'list', input: value.join('\n') };
    }
    return { type: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'checkbox' : 'text', input: String(value) };
  }

  function beginNote(group: BaseValue = null, fromGroup = false) {
    creating = { group, fromGroup };
    noteName = '';
    error = '';
  }

  async function createNote(event: SubmitEvent) {
    event.preventDefault();
    if (!creating || model.busy || saving) return;
    saving = true;
    error = '';
    try {
      const { group, fromGroup } = creating;
      const folder = fromGroup && groupColumn === 'file.folder' && typeof group === 'string' ? group : parentPath(embedPath ?? path ?? '');
      const value = fromGroup && groupProperty ? groupValue(group) : undefined;
      const markdown = model.newNoteMarkdown();
      const source = value && groupProperty
        ? setNoteProperty(markdown || '\n', groupProperty, value, noteProperties(markdown).fields.some(({ name }) => name === groupProperty))
        : markdown;
      const note = await model.createNote(newNotePath(noteName, folder), source);
      creating = undefined;
      onopen(note.path);
    } catch (failure) { error = uiErrorMessage(failure); }
    finally { saving = false; }
  }

  async function moveCard(row: BaseRow, value: BaseValue) {
    if (!movableGroup || model.busy || saving) return;
    saving = true;
    error = '';
    try {
      if (groupColumn === 'file.folder') {
        if (typeof value !== 'string' || value === parentPath(row.path)) return;
        await model.relocateFiles(new Map([[row.path, value ? value + '/' + fileName(row.path) : fileName(row.path)]]));
      } else if (groupProperty && isMarkdown(row.path) && row.document.source !== undefined) {
        if (JSON.stringify(row.data.get(groupProperty) ?? null) === JSON.stringify(value)) return;
        const target = groupValue(value);
        const current = row.properties.fields.find(({ name }) => name === groupProperty)?.value;
        if (target?.type === 'text' && current?.type === 'date') target.type = 'date';
        await model.editBaseProperty(row.path, groupProperty, row.document.source, target);
      }
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { saving = false; }
  }

  async function exportRows(csv: boolean) {
    if (!result?.value) return;
    error = '';
    notice = '';
    const text = baseExport(base, view, result.value.groups, csv);
    try {
      if (csv) await downloadBaseCsv(view.name, text);
      else {
        await navigator.clipboard.writeText(text);
        notice = t('Results copied');
      }
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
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
    <button type="button" class="base-cell" aria-label={t('Edit {property} in {note}', { property: name, note: row.name })}
      disabled={model.busy} onclick={() => edit(row, name, field ? field.value : undefined)}>
      {baseText(value) || '—'}
    </button>
  {:else}
    <span class="muted">{baseText(value) || (field && !field.value ? t('In source') : '—')}</span>
  {/if}
{/snippet}

<div class="base-results">
  {#if result?.value && base.config.language !== 'dataview'}
    <div class="base-actions">
      <input type="search" aria-label={t('Search base results')} placeholder={t('Search results')} bind:value={search} />
      <button class="secondary" onclick={() => exportRows(false)}>{t('Copy results')}</button>
      <button class="secondary" onclick={() => exportRows(true)}>{t('Export CSV')}</button>
      {#if model.vault}<button class="secondary" disabled={saving || model.busy} onclick={() => beginNote()}>{t('New note')}</button>{/if}
      {#if result.value.grouped && ongroups}
        <button class="secondary" aria-expanded={managingGroups} disabled={groupBusy} onclick={() => managingGroups = !managingGroups}>{t('Manage groups')}</button>
      {/if}
      {#if notice}<span class="muted" role="status">{notice}</span>{/if}
    </div>
  {/if}
  {#if managingGroups && ongroups && result?.value?.grouped}
    {#key view.config.groupOrder}
      <BaseGroupSettings values={result.value.groupValues} saved={view.config.groupOrder} disabled={groupBusy || model.busy}
        onapply={(order) => { ongroups(order); managingGroups = false; }} />
    {/key}
  {/if}
  {#if creating}
    <form class="property-form" onsubmit={createNote}>
      <label>{t('Note name')} <input required bind:value={noteName} /></label>
      <button class="primary" type="submit" disabled={saving || model.busy}>{t('Create note')}</button>
      <button class="secondary" type="button" disabled={saving} onclick={() => creating = undefined}>{t('Cancel')}</button>
    </form>
  {/if}
  {#if editing}
    <form class="property-form" onsubmit={(event) => { event.preventDefault(); void save({ type: fieldType, input }); }}>
      <strong>{editing.name} · {editing.path}</strong>
      <label>{t('Type')} <select value={fieldType} disabled={!!defined} onchange={(event) => type = event.currentTarget.value as PropertyType}>
        {#each propertyTypes as kind}<option value={kind}>{kind === 'text' && defined?.choices ? t('Choice') : propertyTypeLabel(kind)}</option>{/each}
      </select></label>
      {#if defined?.choices}
        <label>{t('Value')} <select bind:value={input} required>
          {#if !defined.choices.includes(input)}<option value={input} disabled>{input || t('Choose a value')}</option>{/if}
          {#each defined.choices as choice (choice)}<option value={choice}>{choice}</option>{/each}
        </select></label>
      {:else if fieldType === 'checkbox'}
        <label><input type="checkbox" checked={input === 'true'} onchange={(event) => input = String(event.currentTarget.checked)} />{t('Checked')}</label>
      {:else if fieldType === 'list'}
        <label>{t('Values (one per line)')} <textarea rows="3" bind:value={input}></textarea></label>
      {:else}
        <label>{t('Value')} <input type={fieldType === 'date' ? 'date' : 'text'} inputmode={fieldType === 'number' ? 'decimal' : undefined} bind:value={input} /></label>
      {/if}
      <div class="base-actions">
        <button class="primary" type="submit" disabled={saving || model.busy}>{t('Save property')}</button>
        {#if editing.exists}<button class="secondary" type="button" disabled={saving || model.busy} onclick={() => save()}>{t('Remove property')}</button>{/if}
        <button class="secondary" type="button" disabled={saving} onclick={() => { editing = undefined; error = ''; }}>{t('Cancel')}</button>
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
  {:else if calendar && result?.value}
    <DataviewCalendar groups={result.value.groups} indexing={model.indexing} {onopen} />
  {:else if result?.value}
    <p class="muted base-count" role="status">{t('{count} {unit}', { count: result.value.count, unit: tasks ? result.value.count === 1 ? t('task') : t('tasks') : result.value.count === 1 ? t('file') : t('files') })}{model.indexing ? ` · ${t('Indexing…')}` : ''}</p>
    {#if board && !result.value.grouped}<p class="muted">{t('Choose a grouping property in Configure view to add board columns.')}</p>{/if}
    <div class:board style:--column-width={(Number(view.config.columnWidth) || 240) + 'px'}>
    {#each visibleGroups as { group, items } (JSON.stringify(group.value))}
      {@const key = JSON.stringify(group.value)}
      {@const label = baseText(group.value) || t('No value')}
      <section class="base-group" aria-label={result.value.grouped ? label : view.name}
        ondragover={(event) => { if (board && dragging && movableGroup) event.preventDefault(); }}
        ondrop={(event) => {
          if (!board || !dragging || !movableGroup) return;
          event.preventDefault();
          const row = cache.get(dragging);
          dragging = '';
          if (row) void moveCard(row, group.value);
        }}>
        {#if result.value.grouped}
          <h3><button aria-expanded={board || !collapsed[key]} disabled={board} onclick={() => collapsed[key] = !collapsed[key]}>{label} <small class="muted">{group.rows.length}</small></button></h3>
          {#if board && model.vault && (groupProperty || groupColumn === 'file.folder')}
            <button class="secondary group-new" disabled={saving || model.busy} onclick={() => beginNote(group.value, true)}>{t('New note in {label}', { label })}</button>
          {/if}
        {/if}
        {#if board || !collapsed[key]}
        {#if view.type === 'table'}
          <BaseTable {model} {base} {view} {items} {cell} summaries={result.value.grouped ? group.summaries : result.value.summary} />
        {:else if tasks}
          <ul class="task-results">
            {#each items as item (JSON.stringify([item.row.path, item.task?.offset]))}
              {#if item.task}
                <li>
                  <label>
                    <input type="checkbox" checked={item.task.completed} disabled={saving || model.busy}
                      onchange={(event) => void toggleTask(item, event.currentTarget)} />
                    <span>{item.task.text || t('Untitled task')}</span>
                  </label>
                  <button type="button" class="task-source" title={item.row.path} onclick={() => onopen(item.row.path)}>{item.row.name}</button>
                </li>
              {/if}
            {/each}
          </ul>
        {:else if markedList}
          <svelte:element this={view.config.markers === 'numbers' ? 'ol' : 'ul'} class="marked-list" class:unmarked={view.config.markers === 'none'}>
            {#each items as item (item.row.path)}
              <li>
                {#each view.order as column, index (column)}
                  {#if index && view.config.indentProperties === true}
                    <div class="base-detail"><span class="muted">{columnTitle(base, column)}</span>{@render cell(item, column)}</div>
                  {:else}
                    {#if index}<span>{String(view.config.separator ?? ', ')}</span>{/if}{@render cell(item, column)}
                  {/if}
                {/each}
              </li>
            {/each}
          </svelte:element>
        {:else}
          <ul class:cards={view.type === 'cards'} class="base-items" style:--card-width={(Number(view.config.cardSize) || 170) + 'px'}>
            {#each items as item (item.row.path)}
              {@const movable = board && (groupColumn === 'file.folder' || groupProperty && item.row.document.source !== undefined && isMarkdown(item.row.path))}
              <li draggable={Boolean(movable)} ondragstart={(event) => {
                if (!movable) return;
                dragging = item.row.path;
                event.dataTransfer?.setData('application/x-lode-base-card', 'card');
                if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
              }} ondragend={() => dragging = ''}>
                {#if (board || view.type === 'cards') && typeof view.config.image === 'string'}
                  <BaseCover {model} origin={item.row.path} value={baseText(item.get(view.config.image))}
                    fit={typeof view.config.imageFit === 'string' ? view.config.imageFit : undefined}
                    ratio={typeof view.config.imageAspectRatio === 'number' && view.config.imageAspectRatio > 0 ? view.config.imageAspectRatio : 1} />
                {/if}
                {#if view.config.hideName !== true}{@render cell(item, 'file.name')}{/if}
                {#each view.order.filter((column) => column !== 'file.name') as column (column)}
                  <div class="base-detail"><span class="muted">{columnTitle(base, column)}</span>{@render cell(item, column)}</div>
                {/each}
                {#if movable && result.value.groups.length > 1}
                  <select class="card-move" aria-label={t('Move {note}', { note: item.row.name })} value={key} disabled={saving || model.busy}
                    onchange={(event) => { const target = result?.value?.groups.find(({ value }) => JSON.stringify(value) === event.currentTarget.value); event.currentTarget.value = key; if (target) void moveCard(item.row, target.value); }}>
                    {#each result.value.groups as target (JSON.stringify(target.value))}
                      <option value={JSON.stringify(target.value)}>{target === group ? t('Move card…') : baseText(target.value) || t('No value')}</option>
                    {/each}
                  </select>
                {/if}
              </li>
            {/each}
          </ul>
          {#each group.summaries as [column, text] (column)}
            <span class="muted base-count">{columnTitle(base, column)} · {text}</span>
          {/each}
        {/if}
        {/if}
      </section>
    {/each}
    </div>
    {#if result.value.grouped || view.type !== 'table'}
      {#each result.value.summary as [column, text] (column)}
        <span class="muted base-count">{columnTitle(base, column)} · {text}</span>
      {/each}
    {/if}
    {#if board ? visibleGroups.some(({ group, items }) => items.length < group.rows.length) : result.value.count > shown}
      <button type="button" class="secondary" onclick={() => shown += 40}>{t('Show more rows')}</button>
    {/if}
  {:else if !result?.error}<p class="muted" role="status">{t('Reading file dates…')}</p>{/if}
</div>

<style>
  .base-results { display: grid; gap: 6px; min-width: 0; }
  .base-count { margin: 0; font-size: .82em; }
  .task-results { list-style: none; margin: 0; padding-inline-start: 0; }
  .task-results li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 .6em; padding-inline-start: 0; }
  .task-results label { display: flex; flex: 1 1 12em; align-items: baseline; gap: .35em; min-width: 0; white-space: pre-line; overflow-wrap: anywhere; }
  .task-results input { flex: none; accent-color: var(--accent); }
  .task-results input:enabled, .task-results label { cursor: pointer; }
  .task-source { color: var(--accent); font-size: .85em; text-align: start; overflow-wrap: anywhere; }
  :is(.base-link, .base-cell) { text-align: start; width: 100%; border-radius: var(--lode-control-radius); overflow-wrap: anywhere; }
  :is(.base-link, .base-cell):hover { background: var(--highlight); }
  .base-link { color: var(--accent); font-weight: 600; }
  .cell-error { color: var(--warning); }
  .base-group { min-width: 0; }
  .base-group h3 { font-size: .92rem; margin: 4px 0; }
  .base-group h3 button[aria-expanded="false"]::before { content: '▸ '; }
  .base-group h3 button[aria-expanded="true"]:not(:disabled)::before { content: '▾ '; }
  .base-items { padding: 0; list-style: none; margin: 0; display: grid; gap: 6px; }
  .base-items.cards { grid-template-columns: repeat(auto-fit, minmax(min(var(--card-width), 100%), 1fr)); }
  .base-items li { border: 1px solid var(--line); padding: 6px; border-radius: var(--lode-control-radius); min-width: 0; }
  .base-detail { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 6px; font-size: .82rem; }
  .property-form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px; border: 1px solid var(--line); }
  .property-form strong { width: 100%; }
  .base-actions { display: flex; gap: 4px; flex-wrap: wrap; }
  .base-actions input { min-width: 9rem; max-width: 100%; }
  .board { display: grid; grid-auto-flow: column; grid-auto-columns: min(var(--column-width), 85%); gap: 8px; overflow: auto; padding-bottom: 6px; }
  .board .base-group { border: 1px solid var(--line); background: var(--field); padding: 8px; border-radius: var(--lode-control-radius); }
  .board li { background: var(--panel); }
  .board li[draggable="true"] { cursor: grab; }
  .group-new { margin-block: 0 6px; }
  .card-move { width: 100%; margin-top: 6px; }
  .marked-list { padding-inline-start: 1.5em; margin: 0; }
  .marked-list.unmarked { list-style: none; padding: 0; }
  .marked-list :is(.base-link, .base-cell) { width: auto; }
</style>
