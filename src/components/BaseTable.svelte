<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { Snippet } from 'svelte';
  import { baseText } from '../lib/bases/expression';
  import { columnTitle, propertyName } from '../lib/bases/model';
  import type { BaseDefinition, BaseView } from '../lib/bases/model';
  import type { EvaluatedRow } from '../lib/bases/evaluate';
  import type { PropertyValue } from '../lib/frontmatter';
  import type { Workspace } from '../lib/workspace.svelte';
  import { isMarkdown } from '../lib/paths';

  let { base, view, items, summaries, cell, model }: {
    base: BaseDefinition; view: BaseView; items: EvaluatedRow[]; summaries: ReadonlyMap<string, string>;
    cell: Snippet<[EvaluatedRow, string]>; model: Workspace;
  } = $props();
  type Position = { row: number; column: number };
  let body: HTMLTableSectionElement;
  let anchor = $state<Position>();
  let cursor = $state<Position>();
  let issue = $state('');
  let pasting = $state(false);
  let notice = $state('');
  const bounds = $derived(anchor && cursor ? {
    top: Math.min(anchor.row, cursor.row), bottom: Math.max(anchor.row, cursor.row),
    left: Math.min(anchor.column, cursor.column), right: Math.max(anchor.column, cursor.column),
  } : undefined);

  function location(target: EventTarget | null): Position | undefined {
    const cell = target instanceof Element ? target.closest('td') : null;
    if (!cell || !body.contains(cell)) return;
    return { row: (cell.parentElement as HTMLTableRowElement).sectionRowIndex, column: cell.cellIndex };
  }

  function focus(position: Position, extend: boolean, from: Position) {
    body.rows[position.row]?.cells[position.column]?.focus();
    anchor = extend ? anchor ?? from : position;
    cursor = position;
  }

  function click(event: MouseEvent) {
    const position = location(event.target);
    if (!position) return;
    if (event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      focus(position, true, position);
    } else if (event.target instanceof HTMLTableCellElement) focus(position, false, position);
    else anchor = cursor = position;
  }

  function keydown(event: KeyboardEvent) {
    const position = location(event.target);
    if (!position) return;
    const row = position.row, column = position.column;
    const lastRow = items.length - 1, lastColumn = view.order.length - 1;
    const jumps: Record<string, Position> = { ArrowUp: { row: row - 1, column }, ArrowDown: { row: row + 1, column },
      ArrowLeft: { row, column: column - 1 }, ArrowRight: { row, column: column + 1 },
      Home: { row, column: 0 }, End: { row, column: lastColumn } };
    if (event.key === 'Escape' && cursor) { event.stopPropagation(); anchor = cursor = undefined; }
    if (event.key === 'Enter' && event.target instanceof HTMLTableCellElement) {
      event.preventDefault();
      event.target.querySelector('button')?.click();
    }
    if (!Object.hasOwn(jumps, event.key)) return;
    event.preventDefault();
    const next = jumps[event.key];
    focus({ row: Math.min(lastRow, Math.max(0, next.row)), column: Math.min(lastColumn, Math.max(0, next.column)) }, event.shiftKey, position);
  }

  function copy(event: ClipboardEvent) {
    const position = location(event.target);
    if (!position || !event.clipboardData || getSelection()?.toString()) return;
    const { top, bottom, left, right } = (cursor?.row === position.row && cursor.column === position.column && bounds)
      || { top: position.row, bottom: position.row, left: position.column, right: position.column };
    const columns = view.order.slice(left, right + 1);
    const text = items.slice(top, bottom + 1).map((item) => columns.map((column) =>
      baseText(item.get(column)).replace(/[\t\r\n]+/gu, ' ')).join('\t')).join('\n');
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
  }

  async function paste(event: ClipboardEvent) {
    const position = location(event.target);
    if (!position || !event.clipboardData || base.config.language === 'dataview' || model.busy || pasting) return;
    const text = event.clipboardData.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    issue = notice = '';
    pasting = true;
    try {
      if (text.length > 128_000) throw new Error(t('Paste up to 128,000 characters at a time.'));
      const block = text.replace(/\r\n?/gu, '\n').replace(/\n$/u, '').split('\n').map((line) => line.split('\t'));
      const selection = cursor?.row === position.row && cursor.column === position.column ? bounds : undefined;
      const rowStart = selection?.top ?? position.row, columnStart = selection?.left ?? position.column;
      const notes = block.map((inputs, index) => {
        const row = items[rowStart + index]?.row;
        if (!row || !isMarkdown(row.path) || row.document.source === undefined || row.properties.error) throw new Error(t('Paste into editable note rows in the same table group.'));
        const cells = inputs.map((input, offset) => {
          const column = view.order[columnStart + offset];
          const name = column && propertyName(column);
          const field = row.properties.fields.find(({ name: property }) => property === name);
          if (!name || field && !field.value) throw new Error(t('Paste into editable note properties.'));
          const type = field?.value?.type ?? 'text';
          if (type === 'checkbox' && !/^(?:true|false)$/iu.test(input.trim())) throw new Error(t('Paste true or false into a checkbox property.'));
          const value: PropertyValue = { type, input: type === 'checkbox' ? input.trim().toLowerCase() : input };
          return { name, value };
        });
        return { path: row.path, source: row.document.source, cells };
      });
      if (notes.length > 1 && !model.vault) throw new Error(t('Open a local project to paste into multiple notes.'));
      await model.pasteBaseProperties(notes);
      notice = t('Properties pasted');
    } catch (error) { issue = error instanceof Error ? error.message : String(error); }
    finally { pasting = false; }
  }
</script>

<div class="base-scroll" role="presentation" onclickcapture={click} onkeydown={keydown} oncopy={copy} onpaste={paste}>
  <table aria-label={view.name} style:--row-height={Math.max(0, Math.min(400, Number(view.config.rowHeight) || 0)) + 'px'}>
    <thead><tr>{#each view.order as column (column)}<th scope="col">{columnTitle(base, column)}</th>{/each}</tr></thead>
    <tbody bind:this={body}>
      {#each items as item, row (item.row.path)}
        <tr>{#each view.order as column, columnIndex (column)}
          <td tabindex={row === 0 && columnIndex === 0 ? 0 : -1}
            class:selected={bounds && row >= bounds.top && row <= bounds.bottom && columnIndex >= bounds.left && columnIndex <= bounds.right}>
            {@render cell(item, column)}
          </td>
        {/each}</tr>
      {/each}
    </tbody>
    {#if summaries.size}
      <tfoot><tr>{#each view.order as column (column)}<td>{summaries.get(column) ?? ''}</td>{/each}</tr></tfoot>
    {/if}
  </table>
</div>
{#if issue}<p class="modal-error" role="alert">{issue}</p>{/if}
{#if notice}<p class="muted" role="status">{notice}</p>{/if}

<style>
  .base-scroll { overflow: auto; }
  table { border-collapse: collapse; width: 100%; font-size: .88em; }
  :is(th, td) { border: 1px solid var(--line); text-align: start; padding: .3em .5em; }
  th { background: var(--field); white-space: nowrap; }
  td { height: var(--row-height); }
  td:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  td.selected { background: var(--highlight); }
  tfoot { font-weight: 600; background: var(--field); }
</style>
