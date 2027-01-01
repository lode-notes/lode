import { isolateHistory } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { inlineDelimiter, inlineStyleRange, markdownActions } from './editor-commands';
import { selectionTransforms } from './selection-transforms';
import { commandLabel } from './command-labels.svelte';
import { escapeTablePipes } from './markdown-tables';
import { EditorView, WidgetType } from '@codemirror/view';
import { contextLink, tagPageGesture, textFieldContextActions, type ContextMenuItem } from './context-menu';
import { clearTableCells, editTableAxis, editTableCell, fillTableCells, leaveTable, resizeTable, runTableCommand, tableAt, type AxisEdit } from './markdown-tables';
import type { Table, TableCellRange, TableCommand, TableResize } from './markdown-tables';
import { t } from './i18n.svelte';
import { TableLayout, scrollSelection } from './table-layout';
import { dragTag } from './note-tags';
import { formatTableCells, readClipboard, writeTableCells, type CellFormat, type ClipboardContent } from './paste';
import type { VaultLink } from './paths';

export interface TableRendering {
  renderCell: (source: string) => string;
  hydrate: (element: HTMLElement) => void;
  cleanup: (element: HTMLElement) => void;
  navigate: (link: VaultLink) => void;
  canEdit: () => boolean;
  pasteCells: (view: EditorView, input: ClipboardEvent | ClipboardContent, table: Table, row: number, column: number, range?: TableCellRange, mode?: 'values' | 'unformatted') => void;
}

const tables = new WeakMap<HTMLElement, LiveTable>();
const selections = new WeakMap<EditorView, LiveTable>();
const styles = markdownActions.filter(action => ['insert-bold', 'insert-italic', 'insert-strikethrough',
  'insert-highlight', 'insert-inline-code', 'insert-link'].includes(action.id));
const transforms = selectionTransforms.filter(action => ['selection-uppercase', 'selection-lowercase',
  'selection-title-case', 'selection-strip-markdown'].includes(action.id));

export function selectedTable(view: EditorView | undefined) {
  return view && selections.get(view);
}

export function tableTransform(id: string) {
  return transforms.some(action => action.id === id);
}

export function liveTableMenu(target: Element, modKey: string) {
  const cell = target.closest<HTMLTableCellElement>('td, th');
  const root = cell?.closest<HTMLElement>('.cm-live-table');
  const axis = target.closest('.cm-live-table-row-handle') ? 'row' : target.closest('.cm-live-table-column-handle') ? 'column' : undefined;
  return root && cell ? tables.get(root)?.cellMenu(cell, modKey, axis) : undefined;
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
  constructor(readonly table: Table, readonly source: string, readonly readOnly: boolean, readonly rendering: TableRendering,
    readonly layoutKey: string) { super(); }

  eq(other: LiveTableWidget) {
    return this.layoutKey === other.layoutKey && this.table.from === other.table.from && this.source === other.source &&
      this.readOnly === other.readOnly && this.rendering === other.rendering;
  }

  toDOM(view: EditorView) {
    const table = new LiveTable(view, this);
    tables.set(table.root, table);
    return table.root;
  }

  updateDOM(root: HTMLElement, _view: EditorView, previous: LiveTableWidget) {
    if (this.layoutKey !== previous.layoutKey || this.readOnly !== previous.readOnly || this.table.rows.length !== previous.table.rows.length ||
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
type Axis = keyof CellPosition;
let tableId = 0;

const actions = [
  ['add-row', 'Add row'], ['add-column', 'Add column'],
  ['remove-row', 'Remove row'], ['remove-column', 'Remove column'],
] as const;

class LiveTable {
  private readonly layout: TableLayout;
  readonly root: HTMLDivElement;
  private readonly cells: LiveCell[][];
  private readonly controls: HTMLDivElement;
  private readonly toggle: HTMLButtonElement;
  private readonly panel: HTMLDivElement;
  private active?: { row: number; column: number; input: HTMLTextAreaElement };
  private writing = false;
  private anchor?: CellPosition;
  private range?: TableCellRange;
  private axis?: Axis;
  private drag?: { start: CellPosition; events: AbortController; base?: Set<number> };
  private dragged = false;

  constructor(private readonly view: EditorView, private widget: LiveTableWidget) {
    const doc = view.dom.ownerDocument;
    this.root = doc.createElement('div');
    this.root.className = 'markdown-body cm-live-table';
    const scroller = this.root.appendChild(doc.createElement('div'));
    scroller.className = 'cm-live-table-scroll';
    const table = scroller.appendChild(doc.createElement('table'));
    const id = ++tableId;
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
          if (!row || !column) {
            // Handle labels belong to the buttons, not the cell's accessible name.
            content.id = `live-table-value-${id}-${row}-${column}`;
            element.setAttribute('aria-labelledby', content.id);
          }
          if (!column) this.addHandle(element, position, 'row');
          if (!row) this.addHandle(element, position, 'column');
          element.addEventListener('pointerdown', (event) => {
            this.endDrag();
            this.dragged = false;
            if (event.pointerType !== 'mouse' || event.button !== 0 || event.altKey ||
                !this.widget.rendering.canEdit() ||
                (event.target as Element).closest('input, textarea, button, summary, a, .note-embed-content')) return;
            const additive = event.ctrlKey || event.metaKey;
            const events = new AbortController();
            this.drag = { start: position, events, base: additive ? this.selectedIds() : undefined };
            scrollSelection(view.scrollDOM, scroller, table, events.signal, (row, column) => {
              const end = { row, column };
              this.dragged = true;
              doc.getSelection()?.removeAllRanges();
              this.selectRange(position, end, this.bounds(position, end), this.drag?.base);
            });
            const finish = () => this.endDrag();
            doc.addEventListener('pointerup', finish, { capture: true, signal: events.signal });
            doc.addEventListener('pointercancel', finish, { capture: true, signal: events.signal });
            // Keep native text selection within a cell until the pointer crosses into another.
            if (event.shiftKey || additive) event.preventDefault();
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
            this.selectRange(start, position, this.bounds(start, position), this.drag?.base);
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
              if (event.shiftKey) {
                const anchor = this.anchor ?? this.active ?? position;
                this.selectRange(anchor, position, this.bounds(anchor, position), this.selectedIds());
              } else this.toggleCell(position);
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

    this.layout = new TableLayout(table, widget.layoutKey, !widget.readOnly, () => view.requestMeasure());
    table.addEventListener('focusout', (event) => {
      if (this.controls.contains(event.relatedTarget as Node | null)) return;
      if (event.relatedTarget instanceof Element && event.relatedTarget.closest('.format-toolbar, .palette-input-row, .context-menu')) {
        doc.addEventListener('focusin', this.trackCommandFocus);
        return;
      }
      if (!(event.relatedTarget instanceof HTMLTableCellElement) || event.relatedTarget.closest('table') !== table) this.clearSelection();
    });

    this.controls = doc.createElement('div');
    this.controls.className = 'cm-live-table-controls';
    this.toggle = this.controls.appendChild(this.button('+', 'cm-live-table-plus'));
    this.toggle.setAttribute('aria-label', t('Table options'));
    this.toggle.setAttribute('aria-expanded', 'false');
    this.panel = this.controls.appendChild(doc.createElement('div'));
    this.panel.className = 'cm-live-table-panel';
    this.panel.hidden = true;
    if (!widget.readOnly) {
      this.root.append(this.controls);
      for (const axis of ['row', 'column'] as const) {
        const button = scroller.appendChild(this.button('+', `cm-live-table-edge edge-${axis}`));
        button.title = axis === 'row' ? t('Append row') : t('Append column');
        button.setAttribute('aria-label', button.title);
        button.addEventListener('click', () => this.resize(axis === 'row' ? 'add-row' : 'add-column', 1));
      }
    }
    this.toggle.addEventListener('click', () => {
      if (!this.panel.hidden) this.closeOptions();
      else if (this.widget.rendering.canEdit()) this.showOptions();
    });
    this.controls.addEventListener('focusout', (event) => {
      if (!this.controls.contains(event.relatedTarget as Node | null)) {
        this.closeOptions();
        if (!table.contains(event.relatedTarget as Node | null)) this.clearSelection();
      }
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
    this.clearSelection();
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

  private trackCommandFocus = (event: FocusEvent) => {
    if (!(event.target instanceof Element) || event.target.closest('.format-toolbar, .palette-input-row, .palette-content, .context-menu')) return;
    if (!this.root.contains(event.target)) this.clearSelection();
  };

  private clearSelection() {
    this.root.ownerDocument.removeEventListener('focusin', this.trackCommandFocus);
    if (selections.get(this.view) === this) selections.delete(this.view);
    this.axis = undefined;
    const range = this.range;
    this.range = this.anchor = undefined;
    if (!range) return;
    for (let row = range.top; row <= range.bottom; row++) {
      for (let column = range.left; column <= range.right; column++) {
        this.cells[row][column].element.classList.remove('cm-live-table-selected');
      }
    }
  }

  private addHandle(element: HTMLElement, position: CellPosition, axis: 'row' | 'column') {
    const handle = element.appendChild(this.button('', `cm-live-table-handle cm-live-table-${axis}-handle`));
    handle.tabIndex = -1;
    handle.setAttribute('aria-label', `${t('Select all')} ${axis === 'row' ? '↔' : '↕'} ${position[axis] + 1}`);
    handle.setAttribute('aria-keyshortcuts', axis === 'row' ? 'Shift+Space' : 'Control+Space');
    handle.title = axis === 'row' ? t('Select or drag row (Alt+↑/↓ to move)') : t('Select or drag column');
    handle.addEventListener('mousedown', event => event.preventDefault());
    let moved = false;
    handle.addEventListener('pointerdown', start => {
      moved = false;
      if (start.button || (axis === 'row' && !position.row) || !this.widget.rendering.canEdit()) return;
      handle.setPointerCapture(start.pointerId);
      let marker: HTMLElement | undefined;
      let slot: number | undefined;
      const vertical = axis === 'row';
      const targets = vertical ? this.cells.map(row => row[0].element) : this.cells[0].map(cell => cell.element);
      const rtl = !vertical && getComputedStyle(handle).direction === 'rtl';
      handle.onpointermove = event => {
        if (!moved && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 5) return;
        if (!moved && !this.axisIndices(axis).includes(position[axis])) this.selectAxis(position, axis);
        moved = true;
        marker?.removeAttribute('data-drop');
        const index = targets.findIndex(cell => {
          const rect = cell.getBoundingClientRect();
          return vertical ? event.clientY < rect.top + rect.height / 2 :
            rtl ? event.clientX > rect.left + rect.width / 2 : event.clientX < rect.left + rect.width / 2;
        });
        slot = index < 0 ? targets.length : Math.max(Number(vertical), index);
        marker = targets[Math.min(slot, targets.length - 1)];
        marker.dataset.drop = `${axis}-${slot === targets.length ? 'end' : 'start'}`;
      };
      handle.onlostpointercapture = () => {
        marker?.removeAttribute('data-drop');
        handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
      };
      handle.onpointerup = () => {
        if (slot !== undefined) this.applyAxis(axis, 'move', slot);
      };
    });
    handle.addEventListener('click', event => {
      if ((moved && event.detail) || !this.widget.rendering.canEdit()) return;
      this.selectAxis(position, axis, event.shiftKey, event.ctrlKey || event.metaKey);
    });
  }

  private selectAxis(position: CellPosition, axis: 'row' | 'column', extend = false, add = false) {
    const anchor = extend ? this.anchor ?? this.active ?? position : position;
    const range = this.bounds(anchor, position);
    if (axis === 'row') {
      range.left = 0;
      range.right = this.cells[0].length - 1;
    } else {
      range.top = 0;
      range.bottom = this.cells.length - 1;
    }
    this.selectRange(anchor, position, range, add ? this.selectedIds() : undefined);
    this.axis = axis;
  }

  private axisIndices(axis: Axis) {
    if (this.axis !== axis || !this.range) return [];
    const { top, bottom, left, right, selected } = this.range;
    const rows = axis === 'row';
    const width = this.cells[0].length;
    if (rows ? left || right !== width - 1 : top || bottom !== this.cells.length - 1) return [];
    return Array.from({ length: rows ? bottom - top + 1 : right - left + 1 }, (_, i) => i + (rows ? top : left))
      .filter(i => !selected || (rows ? this.cells[i].every((_, j) => selected.has(i * width + j))
        : this.cells.every((_, j) => selected.has(j * width + i))));
  }

  private applyAxis(axis: Axis, action: AxisEdit, amount = 1, indices = this.axisIndices(axis)) {
    if (!this.widget.rendering.canEdit()) return;
    const result = editTableAxis(this.view.state, this.widget.table, axis, action, indices, amount);
    if (!result) return;
    this.closeOptions();
    this.view.dispatch({ ...result.change, annotations: isolateHistory.of('full'), userEvent: 'input.table' });
    if (action === 'move' || action === 'up' || action === 'down') {
      const indices = new Set(result.positions);
      const selected = new Set<number>();
      this.cells.forEach((cells, row) => cells.forEach((_, column) => {
        if (indices.has(axis === 'row' ? row : column)) selected.add(row * cells.length + column);
      }));
      const start = { row: 0, column: 0, [axis]: result.positions[0] };
      this.selectIds(selected, start, start);
      this.axis = axis;
    } else focusLiveTableCell(this.view);
  }

  private selectedIds() {
    const width = this.cells[0].length;
    const selected = new Set(this.range?.selected);
    if (this.range && !this.range.selected) {
      const { top, bottom, left, right } = this.range;
      for (let row = top; row <= bottom; row++) {
        for (let column = left; column <= right; column++) selected.add(row * width + column);
      }
    } else if (this.active) selected.add(this.active.row * width + this.active.column);
    return selected;
  }

  private selectRange(anchor: CellPosition, end: CellPosition, range: TableCellRange, base?: Set<number>) {
    if (!base?.size) return this.selectCells(anchor, end, range);
    const selected = new Set(base);
    for (let row = range.top; row <= range.bottom; row++) {
      for (let column = range.left; column <= range.right; column++) selected.add(row * this.cells[0].length + column);
    }
    this.selectIds(selected, anchor, end);
  }

  private toggleCell(position: CellPosition) {
    const width = this.cells[0].length;
    const selected = this.selectedIds();
    const key = position.row * width + position.column;
    if (!selected.delete(key)) selected.add(key);
    if (!selected.size) return this.clearSelection();
    const endKey = selected.has(key) ? key : selected.values().next().value!;
    const end = { row: Math.floor(endKey / width), column: endKey % width };
    this.selectIds(selected, end, end);
  }

  private selectIds(selected: Set<number>, anchor: CellPosition, end: CellPosition) {
    const width = this.cells[0].length;
    const range = this.bounds(end, end);
    for (const id of selected) {
      const row = Math.floor(id / width);
      range.top = Math.min(range.top, row);
      range.bottom = Math.max(range.bottom, row);
      range.left = Math.min(range.left, id % width);
      range.right = Math.max(range.right, id % width);
    }
    if (selected.size < (range.bottom - range.top + 1) * (range.right - range.left + 1)) range.selected = selected;
    this.selectCells(anchor, end, range);
  }

  private selectCells(anchor: CellPosition, end: CellPosition, range = this.bounds(anchor, end)) {
    this.axis = undefined;
    this.cells[end.row][end.column].element.focus({ preventScroll: Boolean(this.drag) });
    this.syncPosition(end.row, end.column);
    this.anchor = { row: anchor.row, column: anchor.column };
    this.range = range;
    selections.set(this.view, this);
    this.cells.forEach((cells, row) => cells.forEach(({ element }, column) => {
      element.classList.toggle('cm-live-table-selected', row >= range.top && row <= range.bottom &&
        column >= range.left && column <= range.right && (!range.selected || range.selected.has(row * cells.length + column)));
    }));
  }

  format(id: string, range = this.range) {
    const action = styles.find(item => item.id === id);
    const transform = transforms.find(item => item.id === id)?.transform;
    if (!range || (!action && !transform && id !== 'trim')) return false;
    const { view } = this;
    if (!this.widget.rendering.canEdit() || !this.root.isConnected) return true;
    const { state } = view;
    const { rows, alignments } = this.widget.table;
    const entries = [];
    for (let row = range.top; row <= range.bottom; row++) {
      const line = rows[row];
      for (let col = range.left; col <= range.right; col++) {
        if (range.selected && !range.selected.has(row * alignments.length + col)) continue;
        const cell = line.cells[col];
        if (!cell) continue;
        const { from, to, value } = cell;
        if (id === 'trim') {
          const end = line.cells[col + 1]?.start ?? line.to;
          const pipe = state.sliceDoc(end - 1, end) === '|';
          const start = cell.start;
          const insert = (start > line.from ? ' ' : '') + value.trim() + (pipe && value ? ' ' : '');
          entries.push({ from: start, to: end - Number(pipe), value: insert });
          continue;
        }
        if (!value.trim()) continue;
        const active = action && id !== 'insert-link' && inlineStyleRange(state, action.prefix, { from, to, text: value });
        const body = active && active.from === from && active.to === to ? state.sliceDoc(active.bodyFrom, active.bodyTo) : undefined;
        const node = syntaxTree(state).resolveInner(from, 1);
        const link = node.parent?.name === 'Link' ? node.parent : node;
        const url = link.name === 'Link' && link.from === from && link.to === to
          ? link.getChild('URL') ?? (value.endsWith(']()') ? { from: to - 1, to: to - 1 } : null) : null;
        entries.push({ from, to, value, body, url });
      }
    }
    const remove = entries.every(entry => entry.body !== undefined);
    let destination = '';
    if (id === 'insert-link' && entries.length) {
      const url = entries[0].url;
      destination = window.prompt(t('Markdown link'), url ? state.sliceDoc(url.from, url.to) : 'https://')?.trim() ?? '';
      if (!destination || view.state.doc !== state.doc || !this.widget.rendering.canEdit()) return true;
      destination = destination.replace(/[\s()|<>]/g, c => c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c));
    }
    const changes = entries.flatMap(({ from, to, value, body, url }) => {
      let insert = value;
      if (id === 'insert-link') {
        if (url) return [{ from: url.from, to: url.to, insert: destination }];
        insert = `[${value}](${destination})`;
      } else if (transform) {
        if (url && id !== 'selection-strip-markdown') {
          insert = transform(state.sliceDoc(from, url.from)) + state.sliceDoc(url.from, to);
        } else insert = escapeTablePipes(transform(value).replace(/\r?\n/g, ' '));
      } else if (action) {
        const delimiter = inlineDelimiter(action.prefix, value);
        const padding = action.prefix === '`' && /^`|`$/.test(value) ? ' ' : '';
        if (body === undefined) insert = delimiter + padding + value + padding + delimiter;
        else if (remove) insert = body;
      }
      return insert === state.sliceDoc(from, to) ? [] : [{ from, to, insert }];
    });
    if (changes.length) view.dispatch({ changes, annotations: isolateHistory.of('full'), userEvent: 'input.format' });
    return true;
  }

  private fill(range: TableCellRange, value: string, direction?: 'down' | 'right') {
    const { top, bottom, left, right, selected } = range;
    const grid: string[][] = [];
    if (!direction) grid.push([value]);
    else {
      const width = this.cells[0].length;
      for (let row = top; row <= bottom; row++) {
        const line: string[] = [];
        grid.push(line);
        for (let column = left; column <= right; column++) {
          const down = direction === 'down';
          const previous = row * width + column - (down ? width : 1);
          // Restart at each gap so separate rectangles have independent sources.
          const start = (down ? row === top : column === left) || (selected && !selected.has(previous));
          line.push(start ? this.value(row, column) : down ? grid[row - top - 1][column - left] : line[column - left - 1]);
        }
      }
    }
    const change = fillTableCells(this.view.state, this.widget.table, range, grid);
    this.view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.table' });
  }

  private cellKeydown(event: KeyboardEvent, position: CellPosition) {
    if (event.isComposing || !this.widget.rendering.canEdit()) return;
    const { row, column } = position;
    const lastRow = this.cells.length - 1;
    const lastColumn = this.cells[row].length - 1;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (event.altKey && !mod && !event.shiftKey && this.axis === 'row' && (key === 'arrowup' || key === 'arrowdown')) {
      event.preventDefault();
      event.stopPropagation();
      this.applyAxis('row', key === 'arrowup' ? 'up' : 'down');
      return;
    }
    if (event.altKey || event.defaultPrevented) return;
    if (mod && !event.shiftKey && key === 'a') {
      this.selectCells({ row: 0, column: 0 }, { row: lastRow, column: lastColumn });
    } else if (key === ' ' && mod !== event.shiftKey) {
      this.selectAxis(position, mod ? 'column' : 'row');
    } else if (mod && !event.shiftKey && this.range && ['d', 'r', 'enter'].includes(key)) {
      this.fill(this.range, this.value(row, column), key === 'd' ? 'down' : key === 'r' ? 'right' : undefined);
    } else if (mod && !event.key.startsWith('Arrow')) return;
    else if (this.range && event.key.length === 1 && key !== ' ') {
      this.edit(row, column);
      this.active?.input.select();
      return;
    }
    else if (event.key === 'Enter' || event.key === 'F2') this.edit(row, column);
    else if (event.key === 'Escape' && this.range) this.clearSelection();
    else if ((event.key === 'Delete' || event.key === 'Backspace') && !event.shiftKey && this.range) {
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
      if (mod) {
        const dr = next.row - row, dc = next.column - column;
        const contiguous = !!this.value(row, column) && !!this.value(end.row, end.column);
        while (this.cells[end.row + dr]?.[end.column + dc]) {
          if (contiguous ? !this.value(end.row + dr, end.column + dc) : !!this.value(end.row, end.column)) break;
          end.row += dr;
          end.column += dc;
        }
      }
      this.selectCells(event.shiftKey ? this.anchor ?? position : end, end);
    }
    event.preventDefault();
    event.stopPropagation();
  }

  private clipboardGrid({ top, bottom, left, right, selected }: TableCellRange) {
    return this.cells.slice(top, bottom + 1).map((cells, row) =>
      cells.slice(left, right + 1).map((_, column) =>
        selected && !selected.has((top + row) * cells.length + left + column) ? null : this.value(top + row, left + column)));
  }

  private copyCells(event: ClipboardEvent, position: CellPosition, cut = false) {
    if (!event.clipboardData || event.defaultPrevented) return;
    const selection = this.root.ownerDocument.getSelection();
    if (!this.range && selection && !selection.isCollapsed && this.root.contains(selection.anchorNode)) return;
    const range = this.range ?? this.bounds(position, position);
    const grid = this.clipboardGrid(range);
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
    const bulk = this.range;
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
      if (bulk && event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && this.widget.rendering.canEdit()) {
        event.preventDefault();
        event.stopPropagation();
        const position = { row, column };
        this.selectCells(position, position, bulk);
        this.fill(bulk, input.value);
      } else if (event.key === 'Escape') {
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

  cellMenu(cell: HTMLTableCellElement, modKey: string, handle?: Axis) {
    const row = (cell.parentElement as HTMLTableRowElement).rowIndex;
    const column = cell.cellIndex;
    if (this.cells[row]?.[column]?.element !== cell || this.widget.readOnly || !this.widget.rendering.canEdit()) return;
    const position = { row, column };
    const width = this.cells[0].length;
    const editing = this.active && cell.contains(this.active.input) && !handle;
    const current = this.range;
    const inside = current && row >= current.top && row <= current.bottom && column >= current.left && column <= current.right
      && (!current.selected || current.selected.has(row * width + column));
    if (!editing && !inside) {
      if (handle) this.selectAxis(position, handle);
      else this.selectCells(position, position);
    }
    const range = this.range ?? this.bounds(position, position);
    const { top, bottom, left, right, selected } = range;
    const indices = (start: number, end: number, project: (id: number) => number) =>
      selected ? [...new Set(Array.from(selected, project))].sort((a, b) => a - b)
        : Array.from({ length: end - start + 1 }, (_, i) => start + i);
    const rows = indices(top, bottom, id => Math.floor(id / width));
    const columns = indices(left, right, id => id % width);
    const whole = !selected && !top && !left && bottom === this.cells.length - 1 && right === width - 1;
    const axis = whole ? undefined : this.axis;
    const { view } = this;
    const { doc } = view.state;
    const valid = () => cell.isConnected && view.state.doc === doc && this.widget.rendering.canEdit();
    const action = (label: string, command: TableCommand, disabled = false) => ({
      label, disabled, run: () => {
        if (!valid()) return;
        const change = runTableCommand(view.state, command, { ...this.widget.table, row, column }, columns);
        if (!change || typeof change === 'string') return;
        view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.table' });
        focusLiveTableCell(view);
      },
    });
    const clear = () => {
      if (!valid()) return;
      const change = clearTableCells(view.state, this.widget.table, range);
      view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'delete.forward' });
    };
    const copy = (label: string, format?: CellFormat, cut = false) => ({
      label, run: async () => {
        if (view.state.doc !== doc) return;
        const grid = this.clipboardGrid(range);
        const text = !format && top === bottom && left === right ? grid[0][0] ?? '' : formatTableCells(grid, format ?? 'TSV');
        if (!navigator.clipboard.write || typeof ClipboardItem === 'undefined') await navigator.clipboard.writeText(text);
        else await navigator.clipboard.write([new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([formatTableCells(grid, 'HTML', true)], { type: 'text/html' }),
        })]);
        if (cut) clear();
      },
    });
    const paste = (label: string, mode?: 'values' | 'unformatted') => ({
      label, run: async () => {
        const contents = await readClipboard('table');
        if (!valid()) return;
        this.widget.rendering.pasteCells(view, contents, this.widget.table, range.top, range.left, range, mode);
      },
    });
    const bulk = (label: string, axis: Axis, operation: AxisEdit, disabled = false) => ({
      label, disabled, run: () => {
        const indices = axis === 'row' ? rows : columns;
        if (valid()) this.applyAxis(axis, operation, 1, operation === 'after' ? indices.slice(-1) : indices);
      },
    });
    const fill = [
      ...(bottom > top ? [{ label: t('Fill down'), run: () => { if (valid()) this.fill(range, '', 'down'); } }] : []),
      ...(right > left ? [{ label: t('Fill right'), run: () => { if (valid()) this.fill(range, '', 'right'); } }] : []),
    ];
    const groups: ContextMenuItem[][] = [[
      copy(t('Cut'), undefined, true), copy(t('Copy')), paste(t('Paste')),
      { label: t('Paste special'), actions: [
        paste(t('Paste values only'), 'values'), paste(t('Paste without Markdown formatting'), 'unformatted'),
      ] },
    ], [
      { label: t('Clear contents'), run: clear },
      { label: t('Clear formatting'), run: () => valid() && this.format('selection-strip-markdown', range) },
      ...(fill.length ? [{ label: t('Fill'), actions: fill }] : []),
      { label: t('Formatting'), actions: [...styles, ...transforms, { id: 'trim', title: t('Trim whitespace') }].map(({ id, title }) => ({
        label: commandLabel(title), run: () => {
          if (cell.isConnected && view.state.doc === doc) this.format(id, range);
        },
      })) },
    ], [
      ...(axis !== 'column' ? [{ label: t('Insert rows'), actions: [
        rows.length === 1 ? action(t('Insert row above'), 'add-row-above', !top) : bulk(t('Insert row above'), 'row', 'before', !top),
        rows.length === 1 ? action(t('Insert row below'), 'add-row-below') : bulk(t('Insert row below'), 'row', 'after'),
      ] }] : []),
      ...(axis !== 'row' ? [{ label: t('Insert columns'), actions: [
        columns.length === 1 ? action(t('Insert column to the left'), 'add-column-left') : bulk(t('Insert column to the left'), 'column', 'before'),
        columns.length === 1 ? action(t('Insert column to the right'), 'add-column-right') : bulk(t('Insert column to the right'), 'column', 'after'),
      ] }] : []),
      ...(!whole && axis !== 'column' && top > 0 ? [
        bulk(t('Duplicate selected rows'), 'row', 'duplicate'),
        rows.length === 1 ? action(t('Delete row'), 'delete-row') : bulk(t('Delete selected rows'), 'row', 'delete'),
      ] : []),
      ...(!whole && axis !== 'row' ? [
        bulk(t('Duplicate selected columns'), 'column', 'duplicate'),
        columns.length === 1 ? action(t('Delete column'), 'delete-column', width === 1)
          : bulk(t('Delete selected columns'), 'column', 'delete', columns.length === width),
      ] : []),
    ], [
      { label: t('Alignment'), actions: [
        action(t('Align column left'), 'align-left'), action(t('Align column center'), 'align-center'),
        action(t('Align column right'), 'align-right'), action(t('Reset column alignment'), 'align-default'),
      ] },
      { label: t('Sort'), disabled: this.cells.length < 3, actions: [
        action(t('Sort by column (ascending)'), 'sort-ascending'), action(t('Sort by column (descending)'), 'sort-descending'),
      ] },
    ], [
      { label: t('Copy as'), actions: [
        copy(t('Markdown'), 'Markdown'), copy(t('CSV'), 'CSV'), copy(t('TSV'), 'TSV'), copy(t('HTML'), 'HTML'),
      ] },
      { label: t('Table options'), actions: [
        action(t('Format table'), 'format'), action(t('Transpose table'), 'transpose'),
        bulk(t('Remove empty rows'), 'row', 'clean'), bulk(t('Remove empty columns'), 'column', 'clean'),
        { label: t('Table options…'), run: () => { if (valid()) this.showOptions(); } },
      ] },
    ]];
    const input = this.active?.input;
    if (!input || !editing) return { cell, groups };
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
    groups[0].splice(0, 3, ...clipboard);
    return { cell, groups, restoreFocus };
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
    const add = (axis: Axis, action: AxisEdit, label: string, count?: HTMLInputElement) => {
      const button = this.panel.appendChild(this.button(label, 'secondary'));
      button.addEventListener('click', () => {
        if (!count || count.reportValidity()) this.applyAxis(axis, action, count?.valueAsNumber);
      });
      return button;
    };
    const axis = this.axis;
    const selection = axis && this.axisIndices(axis);
    if (axis && selection?.length && (axis === 'column' || selection[0] > 0)) {
      const rows = axis === 'row';
      const count = this.panel.appendChild(this.root.ownerDocument.createElement('input'));
      count.type = 'number';
      count.min = count.value = '1';
      count.max = '1000';
      count.required = true;
      count.setAttribute('aria-label', rows ? t('Rows to insert') : t('Columns to insert'));
      add(axis, 'before', rows ? t('Insert rows above') : t('Insert columns left'), count);
      add(axis, 'after', rows ? t('Insert rows below') : t('Insert columns right'), count);
      add(axis, 'duplicate', rows ? t('Duplicate rows') : t('Duplicate columns'));
      add(axis, 'delete', rows ? t('Delete selected rows') : t('Delete selected columns')).disabled =
        !rows && selection.length === this.cells[0].length;
    }
    add('row', 'clean', t('Remove empty rows'));
    add('column', 'clean', t('Remove empty columns'));
    for (const [action, label] of actions) {
      const button = this.panel.appendChild(this.button(label, 'secondary'));
      const count = action === 'remove-row' ? this.cells.length - 1 : this.cells[0].length - 1;
      button.disabled = action.startsWith('remove') && count === 0;
      button.addEventListener('click', () => {
        if (action === 'remove-row' || action === 'remove-column') this.showRemoval(action, count);
        else this.resize(action, 1);
      });
    }
    this.layout.options((label, run) => {
      const button = this.panel.appendChild(this.button(label, 'secondary'));
      button.onclick = () => { run(); this.closeOptions(); };
    });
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
