import { t } from './i18n.svelte';

const minimum = 48;

export class TableLayout {
  private readonly scroller: HTMLElement;
  private readonly root: HTMLElement;
  private readonly columns: HTMLTableColElement[];
  private widths: number[] = [];
  private fit = false;

  constructor(private table: HTMLTableElement, private key: string, editable: boolean, private measure: () => void) {
    this.scroller = table.parentElement!;
    this.root = this.scroller.parentElement!;
    const group = table.ownerDocument.createElement('colgroup');
    table.prepend(group);
    this.columns = Array.from(table.rows[0].cells, () => group.appendChild(table.ownerDocument.createElement('col')));
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (saved?.wide === true) this.root.classList.add('wide');
      if (Array.isArray(saved?.widths) && saved.widths.length && saved.widths.every((n: number) => Number.isFinite(n) && n > 0)) {
        this.apply(this.columns.map((_, i) => saved.widths[i] ?? 128), saved.fit === true);
      }
    } catch { /* Storage may be disabled. */ }
    if (editable) for (const row of table.rows) for (const cell of row.cells) this.handle(cell);
  }

  private current() {
    return Array.from(this.table.rows[0].cells, cell => cell.getBoundingClientRect().width);
  }

  private apply(widths: number[], fit = false) {
    this.widths = widths;
    this.fit = fit;
    const total = widths.reduce((sum, width) => sum + width, 0);
    this.scroller.classList.toggle('custom-width', !fit);
    this.scroller.classList.toggle('fit-width', fit);
    this.table.style.inlineSize = fit ? '100%' : `${total}px`;
    this.columns.forEach((col, i) => {
      col.style.width = fit ? `${100 * widths[i] / total}%` : `${widths[i]}px`;
    });
  }

  private save() {
    this.measure();
    try {
      localStorage.setItem(this.key, JSON.stringify({
        widths: this.widths, fit: this.fit, wide: this.root.classList.contains('wide'),
      }));
    } catch { /* Keep the current layout usable when storage is unavailable. */ }
  }

  options(add: (label: string, run: () => void) => void) {
    add(t('Distribute columns evenly'), () => {
      this.apply(this.columns.map(() => this.table.offsetWidth / this.columns.length), this.fit);
      this.save();
    });
    add(t('Fit table to editor width'), () => {
      this.apply(this.current(), true);
      this.save();
    });
    add(this.root.classList.contains('wide') ? t('Use readable width') : t('Expand beyond readable width'), () => {
      this.root.classList.toggle('wide');
      this.save();
    });
  }

  private handle(cell: HTMLTableCellElement) {
    const grip = cell.appendChild(cell.ownerDocument.createElement('span'));
    grip.className = 'cm-live-table-resizer';
    grip.setAttribute('aria-hidden', 'true');
    grip.title = t('Drag to resize column. Double-click to fit contents.');
    const index = cell.cellIndex;
    grip.onclick = event => event.stopPropagation();
    grip.onpointerdown = event => {
      event.stopPropagation();
      if (event.button !== 0) return;
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      const widths = this.current();
      const start = widths[index];
      const direction = getComputedStyle(cell).direction === 'rtl' ? -1 : 1;
      let changed = false;
      grip.onpointermove = move => {
        widths[index] = Math.max(minimum, start + direction * (move.clientX - event.clientX));
        this.apply(widths);
        changed = true;
      };
      grip.onlostpointercapture = () => {
        grip.onpointermove = null;
        if (changed) this.save();
      };
    };
    grip.ondblclick = event => {
      event.stopPropagation();
      const widths = this.current();
      const cells = Array.from(this.table.rows, row => row.cells[index]);
      const values = cells.map(item => item.querySelector<HTMLElement>('.cm-live-table-value')!);
      for (const value of values) value.style.inlineSize = 'max-content';
      let width = minimum;
      cells.forEach((item, i) => {
        const style = getComputedStyle(item);
        width = Math.max(width, values[i].scrollWidth + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 2);
      });
      for (const value of values) value.style.removeProperty('inline-size');
      widths[index] = Math.ceil(width);
      this.apply(widths);
      this.save();
    };
  }
}

export function scrollSelection(editor: HTMLElement, scroller: HTMLElement, table: HTMLTableElement,
  signal: AbortSignal, select: (row: number, column: number) => void) {
  const doc = table.ownerDocument;
  const win = doc.defaultView!;
  let frame = 0, x = 0, y = 0;
  let last: HTMLTableCellElement | null = null;
  const speed = (value: number, low: number, high: number) =>
    Math.max(-24, Math.min(24, value - Math.max(low, Math.min(high, value))));
  function tick() {
    frame = 0;
    const box = scroller.getBoundingClientRect();
    const viewport = editor.getBoundingClientRect();
    const dx = speed(x, box.left, box.right);
    const dy = speed(y, viewport.top, viewport.bottom);
    if (!dx && !dy) { last = null; return; }
    const left = scroller.scrollLeft, top = editor.scrollTop;
    scroller.scrollLeft += dx;
    editor.scrollTop += dy;
    const bounds = table.getBoundingClientRect();
    const cell = doc.elementFromPoint(
      Math.max(box.left + 2, bounds.left + 2, Math.min(box.right - 2, bounds.right - 2, x)),
      Math.max(viewport.top + 2, bounds.top + 2, Math.min(viewport.bottom - 2, bounds.bottom - 2, y)),
    )?.closest('td,th') as HTMLTableCellElement | null;
    if (cell && cell !== last && cell.closest('table') === table) {
      last = cell;
      select((cell.parentElement as HTMLTableRowElement).rowIndex, cell.cellIndex);
    }
    if (left !== scroller.scrollLeft || top !== editor.scrollTop) frame = win.requestAnimationFrame(tick);
  }
  doc.addEventListener('pointermove', event => {
    x = event.clientX;
    y = event.clientY;
    if (!frame) frame = win.requestAnimationFrame(tick);
  }, { signal });
  signal.addEventListener('abort', () => win.cancelAnimationFrame(frame));
}
