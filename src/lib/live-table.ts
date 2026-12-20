import { isolateHistory } from '@codemirror/commands';
import { EditorView, WidgetType } from '@codemirror/view';
import { contextLink, tagPageGesture } from './context-menu';
import { editTableCell, leaveTable, resizeTable, tableAt } from './markdown-tables';
import type { Table, TableResize } from './markdown-tables';
import { dragTag } from './note-tags';
import type { VaultLink } from './paths';

export interface TableRendering {
  renderCell: (source: string) => string;
  hydrate: (element: HTMLElement) => void;
  cleanup: (element: HTMLElement) => void;
  navigate: (link: VaultLink) => void;
  canEdit: () => boolean;
  pasteCells: (view: EditorView, event: ClipboardEvent, table: Table, row: number, column: number) => void;
}

const tables = new WeakMap<HTMLElement, LiveTable>();
let removalCountId = 0;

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
  private active?: { row: number; column: number; input: HTMLInputElement };
  private writing = false;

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
          element.addEventListener('click', (event) => {
            const target = event.target as Element;
            if (event.defaultPrevented || target.closest('input, button, summary, .note-embed-content')) return;
            const link = contextLink(target);
            if (link && (target.closest('.note-embed-title') || event.ctrlKey || event.metaKey || (link.tag && tagPageGesture(event)))) return;
            if (link) event.preventDefault();
            this.edit(row, column);
          });
          element.addEventListener('keydown', (event) => {
            if (event.target !== element || !['Enter', 'F2'].includes(event.key)) return;
            if (this.edit(row, column)) event.preventDefault();
          });
        }
        return { element, content };
      });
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
          if (source !== (previous.table.rows[row].cells[column]?.value ?? '')) active.input.value = source;
        }
      } else {
        this.render(cell, this.value(row, column), renderingChanged);
      }
    }));
  }

  destroy() {
    for (const row of this.cells) for (const cell of row) this.widget.rendering.cleanup(cell.content);
  }

  private value(row: number, column: number) {
    return this.widget.table.rows[row].cells[column]?.value ?? '';
  }

  private render(cell: LiveCell, value: string, force = false) {
    if (cell.source === value && !force) return;
    const { cleanup, hydrate, renderCell } = this.widget.rendering;
    cleanup(cell.content);
    cell.source = value;
    cell.content.innerHTML = renderCell(value.replace(/\\\|/g, '|'));
    if (cell.content.firstElementChild) queueMicrotask(() => { if (cell.content.isConnected) hydrate(cell.content); });
  }

  edit(row: number, column: number) {
    const cell = this.cells[row]?.[column];
    if (!cell || this.widget.readOnly || !this.widget.rendering.canEdit()) return false;
    if (this.active?.row === row && this.active.column === column) return true;
    this.active?.input.blur();
    this.closeOptions();
    const input = this.root.ownerDocument.createElement('input');
    input.type = 'text';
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
    input.addEventListener('input', (event) => { if (!(event as InputEvent).isComposing) save(); });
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
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    const position = this.widget.table.rows[row].cells[column]?.to ?? this.widget.table.rows[row].to;
    if (this.view.state.selection.main.head !== position || this.view.state.selection.ranges.length !== 1) {
      this.view.dispatch({ selection: { anchor: position } });
    }
    return true;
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
