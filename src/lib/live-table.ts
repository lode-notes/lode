import { invertedEffects, isolateHistory } from '@codemirror/commands';
import { StateEffect, type TransactionSpec } from '@codemirror/state';
import { tableNavigation } from './table-navigation';
import { syntaxTree } from '@codemirror/language';
import { inlineDelimiter, inlineStyleRange, markdownActions } from './editor-commands';
import { selectionTransforms } from './selection-transforms';
import { commandLabel } from './command-labels.svelte';
import { replaceTableGrid, editTableCells, editVisibleRows, escapeTablePipes, formulaChange, tableValues } from './markdown-tables';
import { formulaNames, summarizeTableValues } from './markdown-table-formulas';
import { TableExtensions } from './plugin-tables';
import { EditorView, WidgetType } from '@codemirror/view';
import { contextLink, tagPageGesture, textFieldContextActions, type ContextMenuItem } from './context-menu';
import { clearTableCells, editTableAxis, editTableCell, fillTableCells, leaveTable, resizeTable, runTableCommand, tableAt, type AxisEdit } from './markdown-tables';
import type { Table, TableCellRange, TableCommand, TableResize } from './markdown-tables';
import { t } from './i18n.svelte';
import { TableLayout, scrollSelection } from './table-layout';
import { dragTag } from './note-tags';
import { clipboardTableGrid, formatTableCells, readClipboard, writeTableCells, type CellFormat, type ClipboardContent } from './paste';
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

export function findInLiveTable(target: Element) {
  const root = target.closest<HTMLElement>('.cm-live-table');
  return root && tables.get(root)?.showFind();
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
interface TableSelection {
  from: number;
  width: number;
  range: TableCellRange;
  anchor: CellPosition;
  end: CellPosition;
  axis?: Axis;
}

// CodeMirror stores the source caret, but not the widget's rectangular or sparse selection.
const tableSelection = StateEffect.define<TableSelection>({
  map: (value, changes) => ({ ...value, from: changes.mapPos(value.from) }),
});
export const tableSelectionHistory = [
  invertedEffects.of(tr => tr.effects.filter(effect => effect.is(tableSelection))),
  EditorView.updateListener.of(update => {
    for (const tr of update.transactions) {
      if (!tr.isUserEvent('undo') && !tr.isUserEvent('redo')) continue;
      const saved = tr.effects.find(effect => effect.is(tableSelection))?.value;
      if (!saved) continue;
      const { view, state } = update;
      queueMicrotask(() => {
        if (view.state.doc !== state.doc || !view.dom.isConnected) return;
        const root = view.contentDOM.querySelector<HTMLElement>(`[data-table-from="${saved.from}"]`);
        if (root) tables.get(root)?.restore(saved);
      });
    }
  }),
];
let tableId = 0;

const actions = () => [
  ['add-row', t('Add row')], ['add-column', t('Add column')],
  ['remove-row', t('Remove row')], ['remove-column', t('Remove column')],
] as const;

class LiveTable {
  private readonly layout: TableLayout;
  private readonly extensions: TableExtensions;
  private hidden = new Set<number>();

  private filterRows(rows: Set<number>) {
    if (rows.size === this.hidden.size && [...rows].every(i => this.hidden.has(i))) return;
    const previous = this.hidden;
    this.hidden = rows;
    if (rows.size) this.closeOptions();
    this.toggle.disabled = !!rows.size;
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('.cm-live-table-edge')) button.disabled = !!rows.size;
    if (this.range) this.clearSelection();
    this.extensions.changed();
    for (const i of new Set([...previous, ...rows])) {
      this.cells[i][0].element.parentElement!.hidden = rows.has(i) && this.active?.row !== i;
    }
    this.view.requestMeasure();
  }
  readonly root: HTMLDivElement;
  private readonly cells: LiveCell[][];
  private readonly controls: HTMLDivElement;
  private readonly toggle: HTMLButtonElement;
  private readonly panel: HTMLDivElement;
  private active?: { row: number; column: number; input: HTMLTextAreaElement };
  private writing = false;
  private anchor?: CellPosition;
  private end?: CellPosition;
  private range?: TableCellRange;
  private axis?: Axis;
  private drag?: { start: CellPosition; events: AbortController; base?: Set<number> };
  private dragged = false;
  private press?: AbortController;
  private readonly status: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly grips: HTMLElement[] = [];
  private viewportEvents?: AbortController;

  constructor(private readonly view: EditorView, private widget: LiveTableWidget) {
    const doc = view.dom.ownerDocument;
    this.root = doc.createElement('div');
    this.root.className = 'markdown-body cm-live-table';
    this.root.dir = doc.documentElement.dir === 'rtl' ? 'rtl' : 'auto';
    this.status = this.root.appendChild(doc.createElement('span'));
    this.status.className = 'cm-table-status';
    this.status.dir = 'auto';
    this.status.setAttribute('role', 'status');
    this.status.setAttribute('aria-atomic', 'true');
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
          element.addEventListener('focusin', () => {
            for (const cells of this.cells) cells[column].element.classList.add('cm-table-column');
          });
          element.addEventListener('focusout', () => {
            for (const cells of this.cells) cells[column].element.classList.remove('cm-table-column');
          });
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
            if (event.button === 0 && [...this.extensions.pickers].some(pick => pick({row,column}))) {
              this.dragged = true;
              event.preventDefault();
              return;
            }
            if (event.pointerType === 'touch' && this.widget.rendering.canEdit() &&
                !(event.target as Element).closest('input, textarea, button, summary, a, .note-embed-content')) {
              this.hold(event, position);
              return;
            }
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
            if (this.hidden.size) { event.preventDefault(); return; }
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
    this.controls.dir = doc.documentElement.dir || 'ltr';
    this.toggle = this.controls.appendChild(this.button('+', 'cm-live-table-plus'));
    this.toggle.setAttribute('aria-label', t('Table options'));
    this.toggle.setAttribute('aria-expanded', 'false');
    this.panel = this.controls.appendChild(doc.createElement('div'));
    this.panel.className = 'cm-live-table-panel';
    this.panel.hidden = true;
    this.bar = this.controls.appendChild(doc.createElement('div'));
    this.bar.className = 'cm-table-actions';
    this.bar.setAttribute('role', 'group');
    this.bar.setAttribute('aria-label', t('Table options'));
    this.bar.addEventListener('mousedown', event => event.preventDefault());
    // Preserve textarea focus and avoid synthetic mouse events after a handle drag.
    let tapping = false;
    this.bar.addEventListener('touchstart', event => { tapping = event.touches.length === 1; }, { passive: true });
    this.bar.addEventListener('pointercancel', () => { tapping = false; });
    this.bar.addEventListener('touchend', event => {
      const touch = event.changedTouches[0];
      const button = event.target;
      if (tapping && event.cancelable && button instanceof HTMLButtonElement &&
          doc.elementFromPoint(touch.clientX, touch.clientY) === button) {
        event.preventDefault();
        button.click();
      }
    }, { passive: false });
    if (!widget.readOnly) {
      this.root.append(this.controls);
      this.setupTouch(table);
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
    const editable = () => this.root.isConnected && !this.widget.readOnly && !view.state.readOnly && this.widget.rendering.canEdit();
    this.extensions = new TableExtensions(table, widget.layoutKey, {
      formulas: () => ({lines:this.widget.table.formulas.map(f => f.source), functions:formulaNames()}),
      calculate: (_,lines,notes) => {
        if (!editable()) return false;
        const change = formulaChange(view.state,this.widget.table,lines,notes);
        if (change) this.commit(change);
        return true;
      },
      read: () => ({
        revision: this.extensions.revision, rows: tableValues(this.widget.table), editable: editable(),
        totals: this.cells[0].map((_, col) => {
          const values = this.widget.table.rows.flatMap(({ cells }, row) =>
            row && !this.hidden.has(row) ? [cells[col]?.value ?? ''] : []);
          const sum = summarizeTableValues(values, 'sum');
          return sum === undefined ? null : Number(sum);
        }),
        selection: Array.from(this.selectedIds(), id => ({ row: Math.floor(id / this.cells[0].length), column: id % this.cells[0].length })),
      }),
      parseGrid: text => clipboardTableGrid({text, html: '', files: []}, true)?.map(row => row.map(value => value ?? '')),
      replaceGrid: (_, rows) => {
        if (!editable() || this.hidden.size) return false;
        const change = replaceTableGrid(view.state, this.widget.table, rows);
        if (!change) return false;
        this.commit(change);
        return true;
      },
      edit: (_, edits) => {
        if (!editable() || edits.some(edit => this.hidden.has(edit.row))) return false;
        const change = editTableCells(view.state, this.widget.table, edits);
        if (!change) return false;
        this.commit(change);
        return true;
      },
    }, rows => this.filterRows(rows));
    this.update(widget);
  }

  update(widget: LiveTableWidget) {
    const previous = this.widget;
    const renderingChanged = previous.rendering !== widget.rendering;
    this.widget = widget;
    if (previous.source !== widget.source) this.extensions.changed(true);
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
            active.input.value = source.replace(/<br\s*\/?>/gi, '\n');
            fitCell(active.input);
          }
        }
      } else {
        this.render(cell, this.value(row, column), renderingChanged);
      }
    }));
  }

  destroy() {
    this.extensions.destroy();
    this.press?.abort();
    this.viewportEvents?.abort();
    this.clearSelection();
    this.endDrag();
    for (const row of this.cells) for (const cell of row) this.widget.rendering.cleanup(cell.content);
  }

  private movingGrip = false;

  private hold(start: PointerEvent, position: CellPosition) {
    this.press?.abort();
    if (!start.isPrimary) return;
    const doc = this.root.ownerDocument;
    const events = this.press = new AbortController();
    const timer = window.setTimeout(() => {
      if (!this.root.isConnected || !this.widget.rendering.canEdit()) return;
      this.dragged = true;
      doc.getSelection()?.removeAllRanges();
      this.selectCells(position, position);
    }, 450);
    events.signal.addEventListener('abort', () => clearTimeout(timer));
    const options = { capture: true, signal: events.signal };
    const cancel = () => events.abort();
    doc.addEventListener('pointermove', e => {
      if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 10) cancel();
    }, options);
    doc.addEventListener('pointercancel', cancel, options);
    doc.addEventListener('pointerup', cancel, options);
    doc.addEventListener('contextmenu', e => {
      if (this.root.contains(e.target as Node)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, options);
  }

  private setupTouch(table: HTMLTableElement) {
    const doc = table.ownerDocument;
    const expand = this.controls.appendChild(this.button('⛶', 'cm-table-expand'));
    expand.setAttribute('aria-label', t('Toggle fullscreen'));
    expand.onclick = () => this.toggleFull();
    this.root.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.root.popover && !e.defaultPrevented) {
        e.stopPropagation();
        e.preventDefault();
        this.toggleFull();
      }
    });
    for (const start of [true, false]) {
      const grip = doc.createElement('span');
      grip.className = `cm-table-grip ${start ? 'start' : 'end'}`;
      this.grips.push(grip);
      grip.onpointerdown = event => {
        if (!this.range || this.movingGrip) return;
        event.stopPropagation();
        event.preventDefault();
        const { top, bottom, left, right } = this.range;
        const fixed = start ? { row: bottom, column: right } : { row: top, column: left };
        this.movingGrip = true;
        table.setPointerCapture(event.pointerId);
        table.onpointermove = e => {
          const cell = doc.elementsFromPoint(e.clientX, e.clientY)
            .find(el => el instanceof HTMLTableCellElement && el.closest('table') === table);
          if (!(cell instanceof HTMLTableCellElement)) return;
          const row = (cell.parentElement as HTMLTableRowElement).rowIndex;
          if (row !== this.end?.row || cell.cellIndex !== this.end.column)
            this.selectCells(fixed, { row, column: cell.cellIndex });
        };
        table.onlostpointercapture = () => {
          table.onpointermove = table.onlostpointercapture = null;
          this.movingGrip = false;
          this.refreshBar();
        };
      };
    }
  }

  private toggleFull() {
    if (this.root.popover) {
      this.root.hidePopover();
      this.root.removeAttribute('popover');
    } else {
      this.root.popover = 'manual';
      this.root.showPopover();
    }
    this.refreshBar();
    this.view.requestMeasure();
  }

  private refreshBar() {
    const win = this.root.ownerDocument.defaultView!;
    this.viewportEvents?.abort();
    this.bar.replaceChildren();
    if (!this.root.popover && (!this.active && !this.range ||
        !win.matchMedia('(any-pointer: coarse), (max-width: 760px)').matches)) return;
    const add = (label: string, run: () => void) => {
      const button = this.bar.appendChild(this.button(label, 'cm-table-action'));
      button.onclick = run;
      return button;
    };
    const active = this.active;
    if (active) {
      const width = this.cells[0].length;
      const index = active.row * width + active.column;
      for (const step of [-1, 1]) {
        let next = index + step;
        while (this.hidden.has(Math.floor(next / width))) next += step;
        add(step < 0 ? t('Previous') : t('Next'), () => this.edit(Math.floor(next / width), next % width))
          .disabled = next < 0 || next >= this.cells.length * width;
      }
      add(t('Done'), () => active.input.blur());
    } else if (this.end) {
      const { row, column } = this.end;
      const menu = this.cellMenu(this.cells[row][column].element, 'Ctrl');
      if (menu) {
        const action = (item: ContextMenuItem) => {
          if ('actions' in item) return;
          add(item.label, () => {
            this.refreshBar();
            void item.run();
          }).disabled = !!item.disabled;
        };
        add(t('Edit'), () => this.edit(row, column));
        for (const [label, items] of [[t('Row'), menu.rowItems], [t('Column'), menu.columnItems]] as const) {
          if (items.length) add(label, () => {
            this.bar.replaceChildren();
            add(t('Done'), () => this.refreshBar());
            for (const item of items) {
              if ('actions' in item) item.actions.forEach(action);
              else action(item);
            }
          });
        }
        menu.groups[0].forEach(action);
        action(menu.groups[1][0]);
      }
    }
    add(t('Toggle fullscreen'), () => this.toggleFull());
    const viewport = win.visualViewport;
    const layout = () => {
      const top = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? win.innerHeight;
      this.root.style.setProperty('--table-top', `${top}px`);
      this.root.style.setProperty('--table-height', `${height}px`);
      if (!active || !active.input.isConnected) return;
      active.input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const rect = active.input.getBoundingClientRect();
      const bottom = top + height - this.bar.offsetHeight - 12;
      const scroller = this.root.popover ? this.root.querySelector('.cm-live-table-scroll')! : this.view.scrollDOM;
      scroller.scrollTop += rect.top < top ? rect.top - top : Math.max(0, rect.bottom - bottom);
    };
    const events = this.viewportEvents = new AbortController();
    viewport?.addEventListener('resize', layout, { signal: events.signal });
    viewport?.addEventListener('scroll', layout, { signal: events.signal });
    win.requestAnimationFrame(() => { if (!events.signal.aborted) layout(); });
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
    this.range = this.anchor = this.end = undefined;
    if (!range) return;
    this.extensions.changed();
    this.status.textContent = '';
    this.grips.forEach(grip => grip.remove());
    this.refreshBar();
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
    if (this.hidden.size) return;
    if (!this.widget.rendering.canEdit()) return;
    const result = editTableAxis(this.view.state, this.widget.table, axis, action, indices, amount);
    if (!result) return;
    this.closeOptions();
    this.commit(result.change);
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
    if (this.hidden.size) {
      const selected = new Set<number>();
      for (let row = range.top; row <= range.bottom; row++) {
        if (this.hidden.has(row)) continue;
        for (let col = range.left; col <= range.right; col++) {
          const id = row * this.cells[0].length + col;
          if (!range.selected || range.selected.has(id)) selected.add(id);
        }
      }
      if (!selected.size) return;
      range = { ...range, selected };
      while (this.hidden.has(range.bottom)) range.bottom--;
      while (this.hidden.has(range.top)) range.top++;
      if (this.hidden.has(end.row)) end = { ...end, row: range.bottom };
    }
    this.extensions.changed();
    this.axis = undefined;
    this.cells[end.row][end.column].element.focus({ preventScroll: Boolean(this.drag || this.movingGrip) });
    this.syncPosition(end.row, end.column);
    this.anchor = { row: anchor.row, column: anchor.column };
    this.end = { row: end.row, column: end.column };
    this.range = range;
    selections.set(this.view, this);
    const count = range.selected?.size ?? (range.bottom - range.top + 1) * (range.right - range.left + 1);
    this.status.textContent = `${t('{count} selected', { count })}. ${this.cellLabel(end.row, end.column)}`;
    this.grips.forEach((grip, i) => {
      const cell = this.cells[i ? range.bottom : range.top][i ? range.right : range.left].element;
      if (range.selected) grip.remove();
      else if (grip.parentElement !== cell) cell.append(grip);
    });
    if (!this.movingGrip) this.refreshBar();
    this.cells.forEach((cells, row) => cells.forEach(({ element }, column) => {
      element.classList.toggle('cm-live-table-selected', row >= range.top && row <= range.bottom &&
        column >= range.left && column <= range.right && (!range.selected || range.selected.has(row * cells.length + column)));
    }));
  }

  selectionEffect() {
    const { range, anchor, end, axis } = this;
    if (!range || !anchor || !end) return;
    return tableSelection.of({ from: this.widget.table.rows[0].from, width: this.cells[0].length, range, anchor, end, axis });
  }

  restore({ range, width, anchor, end, axis }: TableSelection) {
    if (!this.cells[range.bottom]?.[range.right] || !this.widget.rendering.canEdit()) return;
    if (range.selected && width !== this.cells[0].length) {
      const selected = new Set(Array.from(range.selected, id => Math.floor(id / width) * this.cells[0].length + id % width));
      range = { ...range, selected };
    }
    this.selectCells(anchor, end, range);
    this.axis = axis;
  }

  private commit(change: TransactionSpec, userEvent = 'input.table', join = false) {
    const full = !!this.root.popover;
    // A typed range fill finishes the same edit, even after a pause before Ctrl+Enter.
    this.view.dispatch({ ...change, effects: this.selectionEffect(), annotations: isolateHistory.of(join ? 'after' : 'full'),
      userEvent: join ? 'input.type.compose' : userEvent });
    // Structural edits replace the CodeMirror widget, including its top-layer state.
    if (full && !this.root.isConnected) {
      const next = this.view.contentDOM.querySelector<HTMLElement>(`[data-table-from="${this.root.dataset.tableFrom}"]`);
      if (next && !next.popover) tables.get(next)?.toggleFull();
    }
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
      if (this.hidden.has(row)) continue;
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
    if (changes.length) this.commit({ changes }, 'input.format');
    return true;
  }

  private fill(range: TableCellRange, value: string, direction?: 'down' | 'right', join = false) {
    if (this.hidden.size && !range.selected) return;
    if (range.selected && this.hidden.size) {
      const width = this.cells[0].length;
      range = { ...range, selected: new Set([...range.selected].filter(id => !this.hidden.has(Math.floor(id / width)))) };
    }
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
          let prior = row - 1;
          while (this.hidden.has(prior)) prior--;
          const previous = down ? prior * width + column : row * width + column - 1;
          // Restart at each gap so separate rectangles have independent sources.
          const start = (down ? row === top : column === left) || (selected && !selected.has(previous));
          line.push(start ? this.value(row, column) : down ? grid[prior - top][column - left] : line[column - left - 1]);
        }
      }
    }
    const change = fillTableCells(this.view.state, this.widget.table, range, grid);
    this.commit(change, 'input.table', join);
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
    else if (this.range && event.key.length === 1) {
      this.edit(row, column);
      this.active?.input.select();
      return;
    }
    else if (event.key === 'Tab') this.navigate(position, 'Tab', event.shiftKey, false);
    else if (event.key === 'Enter' || event.key === 'F2') this.edit(row, column);
    else if (event.key === 'Escape' && this.range) this.clearSelection();
    else if ((event.key === 'Delete' || event.key === 'Backspace') && !event.shiftKey && this.range) {
      const change = clearTableCells(this.view.state, this.widget.table, this.range);
      this.commit(change, 'delete.forward');
    }
    else {
      const right = getComputedStyle(this.cells[row][column].element.closest('table')!).direction === 'rtl' ? -1 : 1;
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
      if (next.row !== row) while (this.hidden.has(end.row)) end.row += Math.sign(next.row - row);
      if (this.cells[end.row]) this.selectCells(event.shiftKey ? this.anchor ?? position : end, end);
    }
    event.preventDefault();
    event.stopPropagation();
  }

  private clipboardGrid({ top, bottom, left, right, selected }: TableCellRange) {
    return this.cells.slice(top, bottom + 1).map((cells, row) =>
      cells.slice(left, right + 1).map((_, column) =>
        selected && !selected.has((top + row) * cells.length + left + column) ? null : this.value(top + row, left + column)))
      .filter((_, row) => !this.hidden.has(top + row));
  }

  private copyCells(event: ClipboardEvent, position: CellPosition, cut = false) {
    if (!event.clipboardData || event.defaultPrevented) return;
    const selection = this.root.ownerDocument.getSelection();
    if (!this.range && selection && !selection.isCollapsed && this.root.contains(selection.anchorNode)) return;
    if (this.hidden.has(position.row)) return;
    const range = this.range ?? this.bounds(position, position);
    const grid = this.clipboardGrid(range);
    writeTableCells(event.clipboardData, grid);
    event.preventDefault();
    if (cut && grid.some((row) => row.some(Boolean))) {
      const change = this.hidden.size && !range.selected
        ? editTableCells(this.view.state, this.widget.table, [{ ...position, value: '' }])
        : clearTableCells(this.view.state, this.widget.table, range);
      if (!change) return;
      this.commit(change, 'delete.cut');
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

  private navigate(position: CellPosition, key: 'Enter' | 'Tab', reverse: boolean, editing: boolean) {
    const settings = tableNavigation();
    const move = settings[key];
    if (move === 'leave') return this.leave();
    if (move === 'stay') return this.selectCells(position, position);
    const width = this.cells[0].length;
    const next = position.row * width + position.column + (reverse ? -1 : 1) * (move === 'down' ? width : 1);
    if (next < 0) return this.leave();
    const end = { row: Math.floor(next / width), column: next % width };
    while (this.hidden.has(end.row)) end.row += reverse ? -1 : 1;
    let target: LiveTable = this;
    if (end.row >= this.cells.length) {
      if (!settings.append || this.hidden.size) return this.leave();
      const change = resizeTable(this.view.state, this.widget.table, 'add-row', 1);
      if (!change) return;
      const from = this.root.dataset.tableFrom;
      this.commit(change);
      const root = this.view.contentDOM.querySelector<HTMLElement>(`[data-table-from="${from}"]`);
      const updated = root && tables.get(root);
      if (!updated) return;
      target = updated;
    }
    if (editing) target.edit(end.row, end.column);
    else target.selectCells(end, end);
  }

  private cellLabel(row: number, column: number) {
    return row ? t('Row {row}, column {column}', { row, column: column + 1 })
      : t('Header, column {column}', { column: column + 1 });
  }

  edit(row: number, column: number, offset?: number) {
    const cell = this.cells[row]?.[column];
    if (!cell || this.hidden.has(row) || this.widget.readOnly || !this.widget.rendering.canEdit()) return false;
    if (this.active?.row === row && this.active.column === column) return true;
    for (const editor of this.extensions.editors) if (editor({ row, column })) return true;
    const bulk = this.range;
    this.active?.input.blur();
    this.clearSelection();
    this.closeOptions();
    const input = this.root.ownerDocument.createElement('textarea');
    input.rows = 1;
    input.className = 'cm-live-table-input';
    input.dir = 'auto';
    input.setAttribute('aria-label', this.cellLabel(row, column));
    input.value = this.value(row, column).replace(/<br\s*\/?>/gi, '\n');
    this.active = { row, column, input };
    this.extensions.changed();
    let firstChange = true;
    let lastEdit: typeof this.view.state.doc | undefined;
    const source = () => input.value.replace(/\n/g, '<br>');
    const save = () => {
      if (!this.widget.rendering.canEdit()) return;
      const change = editTableCell(this.view.state, this.widget.table, row, column, source());
      if (!change) return;
      this.writing = true;
      try {
        const continuing = bulk && lastEdit === this.view.state.doc;
        this.view.dispatch({ ...change, annotations: firstChange ? isolateHistory.of('before') : undefined,
          userEvent: continuing ? 'input.type.compose' : 'input.type.table' });
        lastEdit = this.view.state.doc;
        firstChange = false;
      }
      finally { this.writing = false; }
    };
    input.addEventListener('input', (event) => {
      fitCell(input);
      if (!(event as InputEvent).isComposing) save();
    });
    input.addEventListener('compositionend', save);
    input.addEventListener('paste', (event) => {
      if (this.hidden.size) { event.stopPropagation(); return; }
      this.widget.rendering.pasteCells(this.view, event, this.widget.table, row, column);
    });
    input.addEventListener('blur', () => {
      this.active = undefined;
      this.extensions.changed();
      if (this.hidden.has(row)) {
        cell.element.parentElement!.hidden = true;
        this.clearSelection();
      }
      this.refreshBar();
      input.remove();
      this.render(cell, this.value(row, column), true);
      this.view.requestMeasure();
    }, { once: true });
    input.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Enter' && event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        input.setRangeText('\n', input.selectionStart, input.selectionEnd, 'end');
        fitCell(input);
        save();
      } else if (bulk && event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && this.widget.rendering.canEdit()) {
        event.preventDefault();
        event.stopPropagation();
        const position = { row, column };
        this.selectCells(position, position, bulk);
        this.fill(bulk, source(), undefined, lastEdit === this.view.state.doc);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.selectCells({ row, column }, { row, column });
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        this.navigate({ row, column }, event.key, event.shiftKey, true);
      }
    });
    cell.element.append(input);
    fitCell(input);
    input.focus();
    this.refreshBar();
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
    const hidden = this.hidden;
    const valid = () => cell.isConnected && view.state.doc === doc && hidden === this.hidden && !hidden.has(row) && this.widget.rendering.canEdit();
    const filtered = (command: TableCommand) => {
      const change = editVisibleRows(view.state, this.widget.table, hidden, command, rows, column);
      if (!change) return;
      this.clearSelection();
      this.commit(change);
      if (command.startsWith('add-row')) focusLiveTableCell(view);
    };
    const action = (label: string, command: TableCommand, disabled = false) => ({
      label, disabled: disabled || (!!hidden.size && !['add-row-above', 'add-row-below', 'delete-row', 'sort-ascending', 'sort-descending'].includes(command)), run: () => {
        if (!valid()) return;
        if (hidden.size) return filtered(command);
        const change = runTableCommand(view.state, command, { ...this.widget.table, row, column }, columns);
        if (typeof change === 'string') return navigator.clipboard.writeText(change);
        if (!change) return;
        if (command === 'delete' || command === 'outline' || command === 'split') {
          view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.table' });
          view.focus();
          return;
        }
        this.commit(change);
        focusLiveTableCell(view);
      },
    });
    const clear = () => {
      if (!valid()) return;
      const change = hidden.size && !selected
        ? editTableCells(view.state, this.widget.table, [{ ...position, value: '' }])
        : clearTableCells(view.state, this.widget.table, range);
      if (!change) return;
      this.commit(change, 'delete.forward');
    };
    const copy = (label: string, format?: CellFormat, cut = false) => ({
      label, run: async () => {
        if (!valid()) return;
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
      label, disabled: !!this.hidden.size, run: async () => {
        const contents = await readClipboard('table');
        if (!valid() || this.hidden.size) return;
        this.widget.rendering.pasteCells(view, contents, this.widget.table, range.top, range.left, range, mode);
      },
    });
    const bulk = (label: string, axis: Axis, operation: AxisEdit, disabled = false) => ({
      label, disabled: disabled || (!!hidden.size && (axis !== 'row' || !['before', 'after', 'delete'].includes(operation))), run: () => {
        if (hidden.size) {
          if (valid() && axis === 'row' && operation === 'delete') filtered('delete-row');
          if (valid() && axis === 'row' && operation === 'before') filtered('add-row-above');
          if (valid() && axis === 'row' && operation === 'after') filtered('add-row-below');
          return;
        }
        const indices = axis === 'row' ? rows : columns;
        if (valid()) this.applyAxis(axis, operation, 1, operation === 'after' ? indices.slice(-1) : indices);
      },
    });
    const fill = [
      ...(bottom > top ? [{ label: t('Fill down'), run: () => { if (valid()) this.fill(range, '', 'down'); } }] : []),
      ...(right > left ? [{ label: t('Fill right'), run: () => { if (valid()) this.fill(range, '', 'right'); } }] : []),
    ];
    const rtl = getComputedStyle(cell.closest('table')!).direction === 'rtl';
    const before = rtl ? t('Insert column to the right') : t('Insert column to the left');
    const after = rtl ? t('Insert column to the left') : t('Insert column to the right');
    const rowItems: ContextMenuItem[] = axis === 'column' ? [] : [
      { label: t('Insert rows'), actions: [
        rows.length === 1 ? action(t('Insert row above'), 'add-row-above', !top) : bulk(t('Insert row above'), 'row', 'before', !top),
        rows.length === 1 ? action(t('Insert row below'), 'add-row-below') : bulk(t('Insert row below'), 'row', 'after'),
      ] },
      ...(!whole && top > 0 ? [
        bulk(t('Duplicate selected rows'), 'row', 'duplicate'),
        rows.length === 1 ? action(t('Delete row'), 'delete-row') : bulk(t('Delete selected rows'), 'row', 'delete'),
      ] : []),
    ];
    const columnItems: ContextMenuItem[] = axis === 'row' ? [] : [
      { label: t('Insert columns'), actions: [
        columns.length === 1 ? action(before, 'add-column-left') : bulk(before, 'column', 'before'),
        columns.length === 1 ? action(after, 'add-column-right') : bulk(after, 'column', 'after'),
      ] },
      ...(!whole ? [
        bulk(t('Duplicate selected columns'), 'column', 'duplicate'),
        columns.length === 1 ? action(t('Delete column'), 'delete-column', width === 1)
          : bulk(t('Delete selected columns'), 'column', 'delete', columns.length === width),
      ] : []),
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
      ...rowItems, ...columnItems,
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
        { label: t('Find and replace in table'), disabled: !!this.hidden.size, run: () => valid() && this.showFind() },
        action(t('Format table'), 'format'), action(t('Transpose table'), 'transpose'),
        action(t('Copy entire table'), 'copy'), action(t('Convert table to list'), 'outline', !!this.widget.table.formulas.length),
        action(t('Split table at row'), 'split', row <= 1 || !!this.widget.table.formulas.length),
        action(t('Delete entire table'), 'delete'),
        bulk(t('Remove empty rows'), 'row', 'clean'), bulk(t('Remove empty columns'), 'column', 'clean'),
        { label: t('Table options…'), disabled: !!this.hidden.size, run: () => { if (valid() && !this.hidden.size) this.showOptions(); } },
      ] },
    ]];
    if (this.extensions.actions.size) groups.push(Array.from(this.extensions.actions, action => ({
      label: action.label, run: () => { if (valid()) action.run({ row, column }); },
    })));
    const input = this.active?.input;
    if (!input || !editing) return { cell, groups, rowItems, columnItems };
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
    return { cell, groups, rowItems, columnItems, restoreFocus };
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
    this.root.querySelectorAll('.cm-table-match').forEach(cell => cell.classList.remove('cm-table-match'));
    this.panel.hidden = true;
    this.toggle.setAttribute('aria-expanded', 'false');
    this.view.requestMeasure();
  }

  showFind() {
    if (this.hidden.size) return false;
    if (this.widget.readOnly || !this.widget.rendering.canEdit()) return false;
    this.toggle.focus();
    this.closeOptions();
    const doc = this.root.ownerDocument;
    const field = (label: string) => {
      const input = doc.createElement('input');
      input.className = 'cm-table-find-field';
      input.placeholder = label;
      input.setAttribute('aria-label', label);
      return input;
    };
    const query = field(t('Find in table'));
    const replacement = field(t('Replace with'));
    const status = doc.createElement('output');
    const button = (label: string, run: () => void) => {
      const control = this.button(label, 'secondary');
      control.onclick = run;
      return control;
    };
    let matches: (CellPosition & { index: number })[] = [];
    let searched = this.view.state.doc;
    let current = 0;
    let marked: HTMLElement | undefined;
    const show = (index: number) => {
      marked?.classList.remove('cm-table-match');
      current = matches.length ? (index + matches.length) % matches.length : 0;
      const match = matches[current];
      for (const control of [previous, next, replace, all]) control.disabled = !match;
      status.textContent = query.value ? `${match ? current + 1 : 0} / ${matches.length}` : '';
      if (match) {
        marked = this.cells[match.row][match.column].element;
        marked.classList.add('cm-table-match');
        marked.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };
    const search = (index = 0) => {
      searched = this.view.state.doc;
      matches = [];
      if (query.value) {
        const literal = new RegExp(query.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
        this.cells.forEach((cells, row) => cells.forEach((_, column) => {
          for (const match of this.value(row, column).matchAll(literal)) matches.push({ row, column, index: match.index });
        }));
      }
      show(index);
    };
    const apply = (every: boolean) => {
      if (!matches.length || !this.widget.rendering.canEdit()) return;
      if (this.view.state.doc !== searched) return search();
      const grid = this.cells.map((cells, row) => cells.map((_, column) => this.value(row, column)));
      for (const { row, column, index } of (every ? matches.slice().reverse() : [matches[current]])) {
        const value = grid[row][column];
        grid[row][column] = value.slice(0, index) + replacement.value + value.slice(index + query.value.length);
      }
      const range = { top: 0, left: 0, bottom: grid.length - 1, right: grid[0].length - 1 };
      this.commit(fillTableCells(this.view.state, this.widget.table, range, grid));
      search(every ? 0 : current);
    };
    const previous = button(t('Previous match'), () => show(current - 1));
    const next = button(t('Next match'), () => show(current + 1));
    const replace = button(t('Replace'), () => apply(false));
    const all = button(t('Replace all'), () => apply(true));
    query.oninput = () => search();
    query.onkeydown = replacement.onkeydown = event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.target === replacement) apply(false);
      else show(current + (event.shiftKey ? -1 : 1));
    };
    this.panel.replaceChildren(query, status, previous, next, replacement, replace, all,
      button(t('Close'), () => { this.toggle.focus(); this.closeOptions(); }));
    this.panel.hidden = false;
    this.toggle.setAttribute('aria-expanded', 'true');
    search();
    query.focus();
    this.view.requestMeasure();
    return true;
  }

  private showOptions() {
    this.toggle.focus();
    this.panel.replaceChildren();
    const find = this.panel.appendChild(this.button(t('Find and replace in table'), 'secondary'));
    find.onclick = () => this.showFind();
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
    for (const [action, label] of actions()) {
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
    label.textContent = rows ? t('Rows to remove from the bottom') : t('Columns to remove from the right');
    const stepper = form.appendChild(doc.createElement('div'));
    stepper.className = 'cm-live-table-stepper';
    const decrease = stepper.appendChild(this.button('−', 'secondary'));
    decrease.setAttribute('aria-label', t('Decrease count'));
    const input = stepper.appendChild(doc.createElement('input'));
    input.id = `table-removal-count-${++removalCountId}`;
    label.htmlFor = input.id;
    input.type = 'number';
    input.min = '1';
    input.max = String(max);
    input.value = '1';
    input.required = true;
    const increase = stepper.appendChild(this.button('+', 'secondary'));
    increase.setAttribute('aria-label', t('Increase count'));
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
    const remove = form.appendChild(this.button(t('Remove'), 'primary'));
    remove.type = 'submit';
    const back = form.appendChild(this.button(t('Back'), 'secondary'));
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
    if (this.hidden.size) return;
    if (!this.widget.rendering.canEdit()) return;
    const change = resizeTable(this.view.state, this.widget.table, action, count);
    if (!change) return;
    this.closeOptions();
    this.commit(change);
    if (action.startsWith('add') && focusLiveTableCell(this.view)) return;
    const root = this.view.contentDOM.querySelector<HTMLElement>(`[data-table-from="${this.root.dataset.tableFrom}"]`);
    tables.get(root ?? this.root)?.toggle.focus();
  }
}
