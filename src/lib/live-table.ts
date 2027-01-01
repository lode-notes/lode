import { isolateHistory } from '@codemirror/commands';
import { EditorView, WidgetType } from '@codemirror/view';
import { contextLink, tagPageGesture, textFieldContextActions } from './context-menu';
import { clearTableCells, editTableCell, leaveTable, resizeTable, runTableCommand, tableAt } from './markdown-tables';
import type { Table, TableCellRange, TableCommand, TableResize } from './markdown-tables';
import { t } from './i18n.svelte';
import { dragTag } from './note-tags';
import { writeTableCells } from './paste';
import type { VaultLink } from './paths';

export interface TableRendering {
  renderCell: (source: string) => string;
  hydrate: (element: HTMLElement) => void;
  cleanup: (element: HTMLElement) => void;
  navigate: (link: VaultLink) => void;
  canEdit: () => boolean;
  pasteCells: (view: EditorView, event: ClipboardEvent, table: Table, row: number, column: number, range?: TableCellRange) => void;
}

const tables = new WeakMap<HTMLElement, LiveTable>();
export function liveTableMenu(target: Element, modKey: string) {
  const cell = target.closest<HTMLTableCellElement>('td, th');
  const root = cell?.closest<HTMLElement>('.cm-live-table');
  return root && cell ? tables.get(root)?.cellMenu(cell, modKey) : undefined;
}
let removalCountId = 0;

function fitCell(input: HTMLTextAreaElement) {
  if (CSS.supports('field-sizing', 'content')) return;
  input.style.height = 'auto';
  input.style.height = `${input.scrollHeight}px`;
}

export function focusLiveTableCell(view: EditorView) {
  const table = tableAt(view.state);
  if (!table) return false;
  const root = view.contentDOM.querySelector<HTMLElement>(`[data-table-from="${table.rows[0].from}"]`);
  return root ? tables.get(root)?.edit(Math.max(0, table.row), table.column) ?? false : false;
}

export class LiveTableWidget extends WidgetType {
  constructor(readonly table: Table, readonly source: string, readonly readOnly: boolean, readonly rendering: TableRendering) { super(); }

  eq(other: LiveTableWidget) {
    return this.table.from === other.table.from && this.source === other.source &&
      this.readOnly === other.readOnly && this.rendering === other.rendering;
  }

  toDOM(view: EditorView) {
    const table = new LiveTable(view, this);
    tables.set(table.root, table);
    return table.root;
  }

  updateDOM(root: HTMLElement, _view: EditorView, previous: LiveTableWidget) {
    if (this.readOnly !== previous.readOnly || this.table.rows.length !== previous.table.rows.length ||
      this.table.alignments.length !== previous.table.alignments.length) return false;
    const table = tables.get(root);
    if (!table) return false;
    table.update(this);
    return true;
  }

  destroy(root: HTMLElement) { tables.get(root)?.destroy(); }
}

interface LiveCell {
  element: HTMLTableCellElement;
  content: HTMLDivElement;
  source?: string;
}

interface CellPosition { row: number; column: number }

const actions = [
  ['add-row', 'Add row'], ['add-column', 'Add column'],
  ['remove-row', 'Remove row'], ['remove-column', 'Remove column'],
] as const;

class LiveTable {
  readonly root: HTMLDivElement;
  private readonly cells: LiveCell[][];
  private readonly controls: HTMLDivElement;
  private readonly toggle: HTMLButtonElement;
  private readonly panel: HTMLDivElement;
  private active?: { row: number; column: number; input: HTMLTextAreaElement };
  private writing = false;
  private anchor?: CellPosition;
  private range?: TableCellRange;
  private drag?: { start: CellPosition; events: AbortController };
  private dragged = false;

  constructor(private readonly view: EditorView, private widget: LiveTableWidget) {
    const doc = view.dom.ownerDocument;
    this.root = doc.createElement('div');
    this.root.className = 'markdown-body cm-live-table';
    const scroller = this.root.appendChild(doc.createElement('div'));
    scroller.className = 'cm-live-table-scroll';
    const table = scroller.appendChild(doc.createElement('table'));
    const header = table.createTHead();
    const body = table.createTBody();
    this.cells = widget.table.rows.map((_, row) => {
      const tr = (row ? body : header).insertRow();
      return widget.table.alignments.map((_, column) => {
        const element = tr.appendChild(doc.createElement(row ? 'td' : 'th'));
        if (!row) element.scope = 'col';
        const content = element.appendChild(doc.createElement('div'));
        content.className = 'cm-live-table-value';
        if (!widget.readOnly) {
          element.tabIndex = row || column ? -1 : 0;
          const position = { row, column };
          element.addEventListener('pointerdown', (event) => {
            this.endDrag();
            this.dragged = false;
            if (event.pointerType !== 'mouse' || event.button !== 0 || event.altKey ||
                !this.widget.rendering.canEdit() ||
                (event.target as Element).closest('input, textarea, button, summary, a, .note-embed-content')) return;
            if (event.ctrlKey || event.metaKey) {
              event.preventDefault();
              return;
            }
            const events = new AbortController();
            this.drag = { start: position, events };
            const finish = () => this.endDrag();
            doc.addEventListener('pointerup', finish, { capture: true, signal: events.signal });
            doc.addEventListener('pointercancel', finish, { capture: true, signal: events.signal });
            // Keep native text selection within a cell until the pointer crosses into another.
            if (event.shiftKey) event.preventDefault();
            else {
              this.clearSelection();
              const selection = doc.getSelection();
              if (selection && content.contains(selection.anchorNode)) selection.removeAllRanges();
            }
          });
          element.addEventListener('pointerover', (event) => {
            const start = this.drag?.start;
            if (!(event.buttons & 1) || !start || (start === position && !this.dragged)) return;
            if ((event.target as Element).closest('.note-embed-content')) return;
            this.dragged = true;
            doc.getSelection()?.removeAllRanges();
            this.selectCells(start, position);
          });
          element.addEventListener('click', (event) => {
            const target = event.target as Element;
            if (event.defaultPrevented || target.closest('input, textarea, button, summary, .note-embed-content')) return;
            if (this.dragged && event.detail) {
              event.preventDefault();
              return;
            }
            const link = contextLink(target);
            if (link && (target.closest('.note-embed-title') || event.ctrlKey || event.metaKey || (link.tag && tagPageGesture(event)))) return;
            if (link) event.preventDefault();
            if ((event.ctrlKey || event.metaKey) && !event.altKey && this.widget.rendering.canEdit()) {
              event.preventDefault();
              this.toggleCell(position);
              return;
            }
            if (event.shiftKey && this.widget.rendering.canEdit()) {
              event.preventDefault();
              this.selectCells(this.anchor ?? this.active ?? position, position);
              return;
            }
            const selection = doc.getSelection();
            if (selection && content.contains(selection.anchorNode) && content.contains(selection.focusNode)) {
              if (!selection.isCollapsed) return;
              if (selection.anchorNode === content.firstChild && content.textContent === this.value(row, column)) {
                this.edit(row, column, selection.anchorOffset);
                return;
              }
            }
            this.edit(row, column);
          });
          element.addEventListener('keydown', (event) => {
            if (event.target === element) this.cellKeydown(event, position);
          });
          element.addEventListener('copy', (event) => {
            if (event.target === element) this.copyCells(event, position);
          });
          element.addEventListener('cut', (event) => {
            if (event.target === element && this.widget.rendering.canEdit()) this.copyCells(event, position, true);
          });
          element.addEventListener('paste', (event) => {
            if (event.target !== element) return;
            const range = this.range ?? this.bounds(position, position);
            this.widget.rendering.pasteCells(this.view, event, this.widget.table, range.top, range.left, range);
          });
        }
        return { element, content };
      });
    });

    table.addEventListener('focusout', (event) => {
      if (!(event.relatedTarget instanceof HTMLTableCellElement) || event.relatedTarget.closest('table') !== table) this.clearSelection();
    });

    this.controls = doc.createElement('div');
    this.controls.className = 'cm-live-table-controls';
    this.toggle = this.controls.appendChild(this.button('+', 'cm-live-table-plus'));
    this.toggle.setAttribute('aria-label', 'Table options');
    this.toggle.setAttribute('aria-expanded', 'false');
    this.panel = this.controls.appendChild(doc.createElement('div'));
    this.panel.className = 'cm-live-table-panel';
    this.panel.hidden = true;
    if (!widget.readOnly) this.root.append(this.controls);
    this.toggle.addEventListener('click', () => {
      if (!this.panel.hidden) this.closeOptions();
      else if (this.widget.rendering.canEdit()) this.showOptions();
    });
    this.controls.addEventListener('focusout', (event) => {
      if (!this.controls.contains(event.relatedTarget as Node | null)) this.closeOptions();
    });
    this.controls.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.panel.hidden) {
        event.preventDefault();
        event.stopPropagation();
        this.toggle.focus();
        this.closeOptions();
      }
    });
    this.root.addEventListener('click', (event) => {
      const link = contextLink(event.target);
      if (!link || event.defaultPrevented) return;
      event.preventDefault();
      const tagPage = link.tag ? tagPageGesture(event) : undefined;
      if (tagPage || this.widget.readOnly || event.ctrlKey || event.metaKey || (event.target as Element).closest('.note-embed')) {
        this.widget.rendering.navigate(tagPage ? { ...link, tagPage } : link);
      }
    });
    this.root.addEventListener('dragstart', (event) => {
      const link = contextLink(event.target);
      if (link?.tag) dragTag(event, link.target);
    });
    this.update(widget);
  }

  update(widget: LiveTableWidget) {
    const previous = this.widget;
    const renderingChanged = previous.rendering !== widget.rendering;
    this.widget = widget;
    this.root.dataset.tableFrom = String(widget.table.rows[0].from);
    this.root.classList.toggle('cm-live-table-quote', widget.table.headerPrefix.includes('>'));
    this.cells.forEach((cells, row) => cells.forEach((cell, column) => {
      const alignment = widget.table.alignments[column];
      if (alignment) cell.element.align = alignment;
      else cell.element.removeAttribute('align');
      const active = this.active;
      if (active?.row === row && active.column === column) {
        if (!this.writing) {
          const source = this.value(row, column);
          if (source !== (previous.table.rows[row].cells[column]?.value ?? '')) {
            active.input.value = source;
            fitCell(active.input);
          }
        }
      } else {
        this.render(cell, this.value(row, column), renderingChanged);
      }
    }));
  }

  destroy() {
    this.endDrag();
    for (const row of this.cells) for (const cell of row) this.widget.rendering.cleanup(cell.content);
  }

  private endDrag() {
    this.drag?.events.abort();
    this.drag = undefined;
  }

  private value(row: number, column: number) {
    return this.widget.table.rows[row].cells[column]?.value ?? '';
  }

  private bounds(anchor: CellPosition, end: CellPosition): TableCellRange {
    return {
      top: Math.min(anchor.row, end.row), bottom: Math.max(anchor.row, end.row),
      left: Math.min(anchor.column, end.column), right: Math.max(anchor.column, end.column),
    };
  }

  private clearSelection() {
    const range = this.range;
    this.range = this.anchor = undefined;
    if (!range) return;
    for (let row = range.top; row <= range.bottom; row++) {
      for (let column = range.left; column <= range.right; column++) {
        this.cells[row][column].element.classList.remove('cm-live-table-selected');
      }
    }
  }

  private toggleCell(position: CellPosition) {
    const width = this.cells[0].length;
    const index = ({ row, column }: CellPosition) => row * width + column;
    const selected = new Set(this.range?.selected);
    if (this.range && !this.range.selected) {
      const { top, bottom, left, right } = this.range;
      for (let row = top; row <= bottom; row++) {
        for (let column = left; column <= right; column++) selected.add(row * width + column);
      }
    } else if (this.active) selected.add(index(this.active));
    const key = index(position);
    if (!selected.delete(key)) selected.add(key);
    if (!selected.size) return this.clearSelection();
    const endKey = selected.has(key) ? key : selected.values().next().value!;
    const end = { row: Math.floor(endKey / width), column: endKey % width };
    const range = this.bounds(end, end);
    for (const id of selected) {
      const row = Math.floor(id / width);
      range.top = Math.min(range.top, row);
      range.bottom = Math.max(range.bottom, row);
      range.left = Math.min(range.left, id % width);
      range.right = Math.max(range.right, id % width);
    }
    if (selected.size < (range.bottom - range.top + 1) * (range.right - range.left + 1)) range.selected = selected;
    this.selectCells(end, end, range);
  }

  private selectCells(anchor: CellPosition, end: CellPosition, range = this.bounds(anchor, end)) {
    this.cells[end.row][end.column].element.focus();
    this.syncPosition(end.row, end.column);
    this.anchor = { row: anchor.row, column: anchor.column };
    this.range = range;
    this.cells.forEach((cells, row) => cells.forEach(({ element }, column) => {
      element.classList.toggle('cm-live-table-selected', row >= range.top && row <= range.bottom &&
        column >= range.left && column <= range.right && (!range.selected || range.selected.has(row * cells.length + column)));
    }));
  }

  private cellKeydown(event: KeyboardEvent, position: CellPosition) {
    if (event.isComposing || !this.widget.rendering.canEdit()) return;
    const { row, column } = position;
    const lastRow = this.cells.length - 1;
    const lastColumn = this.cells[row].length - 1;
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      if (event.key.toLowerCase() !== 'a' || event.shiftKey) return;
      this.selectCells({ row: 0, column: 0 }, { row: lastRow, column: lastColumn });
    } else if (event.altKey) return;
    else if (event.key === 'Enter' || event.key === 'F2') this.edit(row, column);
    else if (event.key === 'Escape' && this.range) this.clearSelection();
    else if (event.key === 'Delete' && !event.shiftKey && this.range) {
      const change = clearTableCells(this.view.state, this.widget.table, this.range);
      this.view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'delete.forward' });
    }
    else {
      const right = getComputedStyle(this.root).direction === 'rtl' ? -1 : 1;
      const moves: Record<string, CellPosition> = {
        ArrowUp: { row: row - 1, column }, ArrowDown: { row: row + 1, column },
        ArrowLeft: { row, column: column - right }, ArrowRight: { row, column: column + right },
      };
      if (!Object.hasOwn(moves, event.key)) return;
      const next = moves[event.key];
      const end = { row: Math.max(0, Math.min(lastRow, next.row)), column: Math.max(0, Math.min(lastColumn, next.column)) };
      this.selectCells(event.shiftKey ? this.anchor ?? position : end, end);
    }
    event.preventDefault();
    event.stopPropagation();
  }

  private copyCells(event: ClipboardEvent, position: CellPosition, cut = false) {
    if (!event.clipboardData || event.defaultPrevented) return;
    const selection = this.root.ownerDocument.getSelection();
    if (!this.range && selection && !selection.isCollapsed && this.root.contains(selection.anchorNode)) return;
    const range = this.range ?? this.bounds(position, position);
    const { top, bottom, left, right } = range;
    const grid = this.cells.slice(top, bottom + 1).map((cells, row) =>
      cells.slice(left, right + 1).map((_, column) =>
        range.selected && !range.selected.has((top + row) * cells.length + left + column) ? '' : this.value(top + row, left + column)));
    writeTableCells(event.clipboardData, grid);
    event.preventDefault();
    if (cut && grid.some((row) => row.some(Boolean))) {
      const change = clearTableCells(this.view.state, this.widget.table, range);
      this.view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'delete.cut' });
    }
  }

  private render(cell: LiveCell, value: string, force = false) {
    if (cell.source === value && !force) return;
    const { cleanup, hydrate, renderCell } = this.widget.rendering;
    cleanup(cell.content);
    cell.source = value;
    cell.content.innerHTML = renderCell(value.replace(/\\\|/g, '|'));
    if (cell.content.firstElementChild) queueMicrotask(() => { if (cell.content.isConnected) hydrate(cell.content); });
  }

  edit(row: number, column: number, offset?: number) {
    const cell = this.cells[row]?.[column];
    if (!cell || this.widget.readOnly || !this.widget.rendering.canEdit()) return false;
    if (this.active?.row === row && this.active.column === column) return true;
    this.active?.input.blur();
    this.clearSelection();
    this.closeOptions();
    const input = this.root.ownerDocument.createElement('textarea');
    input.rows = 1;
    input.className = 'cm-live-table-input';
    input.setAttribute('aria-label', `${row ? `Row ${row}` : 'Header'}, column ${column + 1}`);
    input.value = this.value(row, column);
    this.active = { row, column, input };
    let firstChange = true;
    const save = () => {
      if (!this.widget.rendering.canEdit()) return;
      const change = editTableCell(this.view.state, this.widget.table, row, column, input.value);
      if (!change) return;
      this.writing = true;
      try {
        this.view.dispatch({ ...change, annotations: firstChange ? isolateHistory.of('before') : undefined, userEvent: 'input.type.table' });
        firstChange = false;
      }
      finally { this.writing = false; }
    };
    input.addEventListener('input', (event) => {
      // Physical line breaks would split a Markdown table row.
      if (input.value.includes('\n')) {
        const caret = input.selectionStart;
        input.value = input.value.replace(/\n/g, ' ');
        input.setSelectionRange(caret, caret);
      }
      fitCell(input);
      if (!(event as InputEvent).isComposing) save();
    });
    input.addEventListener('compositionend', save);
    input.addEventListener('paste', (event) => this.widget.rendering.pasteCells(this.view, event, this.widget.table, row, column));
    input.addEventListener('blur', () => {
      this.active = undefined;
      input.remove();
      this.render(cell, this.value(row, column), true);
      this.view.requestMeasure();
    }, { once: true });
    input.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cell.element.focus();
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        const width = this.cells[row].length;
        const next = row * width + column + (event.key === 'Enter' ? width : event.shiftKey ? -1 : 1);
        if (next < 0) return;
        event.preventDefault();
        if ((event.key === 'Enter' && event.shiftKey) || next >= this.cells.length * width) this.leave();
        else this.edit(Math.floor(next / width), next % width);
      }
    });
    cell.element.append(input);
    fitCell(input);
    input.focus();
    const caret = offset ?? input.value.length;
    input.setSelectionRange(caret, caret);
    this.view.requestMeasure();
    this.syncPosition(row, column);
    return true;
  }

  cellMenu(cell: HTMLTableCellElement, modKey: string) {
    const row = (cell.parentElement as HTMLTableRowElement).rowIndex;
    const column = cell.cellIndex;
    if (this.cells[row]?.[column]?.element !== cell || this.widget.readOnly || !this.widget.rendering.canEdit()) return;
    const { view } = this;
    const { doc } = view.state;
    const action = (label: string, command: TableCommand, disabled = false) => ({
      label, disabled, run: () => {
        if (!cell.isConnected || view.state.doc !== doc || !this.widget.rendering.canEdit()) return;
        const change = runTableCommand(view.state, command, { ...this.widget.table, row, column });
        if (!change || typeof change === 'string') return;
        view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.table' });
        focusLiveTableCell(view);
      },
    });
    const actions = [
      { label: t('Add row'), actions: [
        action(t('Insert row above'), 'add-row-above', row === 0),
        action(t('Insert row below'), 'add-row-below'),
      ] },
      { label: t('Add column'), actions: [
        action(t('Insert column to the left'), 'add-column-left'),
        action(t('Insert column to the right'), 'add-column-right'),
      ] },
      action(t('Delete row'), 'delete-row', row === 0),
      action(t('Delete column'), 'delete-column', this.cells[row].length === 1),
    ];
    const input = this.active?.input;
    if (!input || !cell.contains(input)) return { cell, actions };
    // Opening the menu blurs and removes the temporary cell editor.
    const { selectionStart, selectionEnd } = input;
    const restoreFocus = () => {
      if (cell.isConnected && view.state.doc === doc && this.edit(row, column)) {
        this.active?.input.setSelectionRange(selectionStart, selectionEnd);
      }
    };
    const clipboard = textFieldContextActions(input, modKey).map((item, index) => ({
      ...item, run: () => {
        if (this.active) return textFieldContextActions(this.active.input, modKey)[index].run();
      },
    }));
    return { cell, actions, clipboard, restoreFocus };
  }

  private syncPosition(row: number, column: number) {
    const position = this.widget.table.rows[row].cells[column]?.to ?? this.widget.table.rows[row].to;
    if (this.view.state.selection.main.head !== position || this.view.state.selection.ranges.length !== 1) {
      this.view.dispatch({ selection: { anchor: position } });
    }
  }

  private leave() {
    if (!this.widget.rendering.canEdit()) return;
    const change = leaveTable(this.view.state);
    if (change) this.view.dispatch({ ...change, userEvent: 'input.table' });
    this.view.focus();
  }

  private button(label: string, className: string) {
    const button = this.root.ownerDocument.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    return button;
  }

  private closeOptions() {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.toggle.setAttribute('aria-expanded', 'false');
    this.view.requestMeasure();
  }

  private showOptions() {
    this.toggle.focus();
    this.panel.replaceChildren();
    for (const [action, label] of actions) {
      const button = this.panel.appendChild(this.button(label, 'secondary'));
      const count = action === 'remove-row' ? this.cells.length - 1 : this.cells[0].length - 1;
      button.disabled = action.startsWith('remove') && count === 0;
      button.addEventListener('click', () => {
        if (action === 'remove-row' || action === 'remove-column') this.showRemoval(action, count);
        else this.resize(action, 1);
      });
    }
    this.panel.hidden = false;
    this.toggle.setAttribute('aria-expanded', 'true');
    this.panel.querySelector('button')?.focus();
    this.view.requestMeasure();
  }

  private showRemoval(action: 'remove-row' | 'remove-column', max: number) {
    const doc = this.root.ownerDocument;
    const rows = action === 'remove-row';
    const form = doc.createElement('form');
    form.className = 'cm-live-table-removal';
    const label = form.appendChild(doc.createElement('label'));
    label.textContent = rows ? 'Rows to remove from the bottom' : 'Columns to remove from the right';
    const stepper = form.appendChild(doc.createElement('div'));
    stepper.className = 'cm-live-table-stepper';
    const decrease = stepper.appendChild(this.button('−', 'secondary'));
    decrease.setAttribute('aria-label', 'Decrease count');
    const input = stepper.appendChild(doc.createElement('input'));
    input.id = `table-removal-count-${++removalCountId}`;
    label.htmlFor = input.id;
    input.type = 'number';
    input.min = '1';
    input.max = String(max);
    input.value = '1';
    input.required = true;
    const increase = stepper.appendChild(this.button('+', 'secondary'));
    increase.setAttribute('aria-label', 'Increase count');
    const updateSteps = () => {
      decrease.disabled = input.valueAsNumber === 1;
      increase.disabled = input.valueAsNumber === max;
    };
    const step = (direction: number) => {
      const count = input.valueAsNumber || 1;
      input.value = String(Math.min(max, Math.max(1, count + direction)));
      input.focus();
      updateSteps();
    };
    decrease.addEventListener('click', () => step(-1));
    increase.addEventListener('click', () => step(1));
    input.addEventListener('input', updateSteps);
    updateSteps();
    const remove = form.appendChild(this.button('Remove', 'primary'));
    remove.type = 'submit';
    const back = form.appendChild(this.button('Back', 'secondary'));
    back.addEventListener('click', () => this.showOptions());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.resize(action, input.valueAsNumber);
    });
    this.toggle.focus();
    this.panel.replaceChildren(form);
    input.focus();
    input.select();
    this.view.requestMeasure();
  }

  private resize(action: TableResize, count: number) {
    if (!this.widget.rendering.canEdit()) return;
    const change = resizeTable(this.view.state, this.widget.table, action, count);
    if (!change) return;
    this.closeOptions();
    this.view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.table' });
    if (action.startsWith('add') && focusLiveTableCell(this.view)) return;
    const root = this.view.contentDOM.querySelector<HTMLElement>(`[data-table-from="${this.root.dataset.tableFrom}"]`);
    tables.get(root ?? this.root)?.toggle.focus();
  }
}
