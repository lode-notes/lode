import type { PluginCleanup, PluginLiveTable, PluginTableCell, PluginTables } from '@lode/plugin-sdk';

type Hook = (table: TableExtensions) => PluginCleanup;
const mounted = new Set<TableExtensions>();
const hooks = new Set<Hook>();

export function registerLiveTable(doc: Document, owner: string, mount: Parameters<PluginTables['registerLiveTable']>[0],
  report: (error: unknown) => void) {
  const hook: Hook = table => table.element.ownerDocument === doc ? table.attach(owner, mount, report) : () => {};
  hooks.add(hook);
  for (const table of mounted) if (table.element.ownerDocument === doc) table.connect(hook);
  return () => {
    hooks.delete(hook);
    for (const table of mounted) table.disconnect(hook);
  };
}

export class TableExtensions {
  private readonly cleanups = new Map<Hook, PluginCleanup>();
  private readonly listeners = new Set<() => void>();
  private readonly filters = new Map<AbortSignal, Set<number>>();
  readonly actions = new Set<{ label: string; run: (cell: PluginTableCell) => void }>();
  readonly editors = new Set<(cell: PluginTableCell) => boolean>();
  readonly pickers = new Set<(cell: PluginTableCell) => boolean>();
  private pending = false;
  revision = 0;

  constructor(readonly element: HTMLTableElement, private readonly layoutKey: string,
    private readonly host: Pick<PluginLiveTable, 'read' | 'edit' | 'replaceGrid' | 'parseGrid' | 'formulas' | 'calculate'>,
    private readonly visibility: (rows: Set<number>) => void) {
    mounted.add(this);
    for (const hook of hooks) this.connect(hook);
  }

  connect(hook: Hook) {
    // CodeMirror cannot accept dispatches during widget construction.
    queueMicrotask(() => {
      if (!hooks.has(hook) || !mounted.has(this)) return;
      const cleanup = hook(this);
      if (hooks.has(hook) && mounted.has(this)) this.cleanups.set(hook, cleanup);
      else cleanup();
    });
  }

  disconnect(hook: Hook) {
    this.cleanups.get(hook)?.();
    this.cleanups.delete(hook);
  }

  destroy() {
    mounted.delete(this);
    for (const hook of this.cleanups.keys()) this.disconnect(hook);
  }

  changed(content = false) {
    if (content) this.revision++;
    if (this.pending || !this.listeners.size) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      for (const listener of this.listeners) listener();
    });
  }

  attach(owner: string, mount: Parameters<PluginTables['registerLiveTable']>[0], report: (error: unknown) => void) {
    const controller = new AbortController();
    const { signal } = controller;
    const toolbar = this.element.ownerDocument.createElement('div');
    this.element.parentElement!.before(toolbar);
    const check = () => signal.throwIfAborted();
    const storageKey = (key: string) => `lode.table.plugin:${JSON.stringify([owner, this.layoutKey, key])}`;
    const guard = (fn: () => void) => {
      try { fn(); } catch (error) { report(error); }
    };
    const own = (release: PluginCleanup) => {
      let released = false;
      const dispose = () => {
        if (released) return;
        released = true;
        signal.removeEventListener('abort', dispose);
        guard(release);
      };
      signal.addEventListener('abort', dispose, { once: true });
      return dispose;
    };
    const refresh = () => this.visibility(new Set([...this.filters.values()].flatMap(rows => [...rows])));
    own(() => {
      toolbar.remove();
      if (this.filters.delete(signal) && mounted.has(this)) refresh();
    });
    try {
      const cleanup = mount({
        element: this.element, toolbar, signal, viewKey: this.layoutKey,
        getViewSetting: key => {
          check();
          try {
            const raw = localStorage.getItem(storageKey(key));
            return raw === null ? undefined : JSON.parse(raw);
          } catch { return undefined; }
        },
        setViewSetting: (key, value) => {
          check();
          try {
            if (value === undefined) localStorage.removeItem(storageKey(key));
            else localStorage.setItem(storageKey(key), JSON.stringify(value));
            return true;
          } catch { return false; }
        },
        read: () => { check(); return this.host.read(); },
        formulas: () => { check(); return this.host.formulas!(); },
        calculate: (revision,lines,notes) => !signal.aborted && revision === this.revision && this.host.calculate!(revision,lines,notes),
        pickCell: pick => {
          check();
          const handler = (cell: PluginTableCell) => {
            try { return pick(cell); } catch (error) { report(error); return false; }
          };
          this.pickers.add(handler);
          return own(() => this.pickers.delete(handler));
        },
        parseGrid: this.host.parseGrid,
        replaceGrid: (revision, rows) => !signal.aborted && revision === this.revision && !!this.host.replaceGrid?.(revision, rows),
        edit: (revision, edits) => !signal.aborted && revision === this.revision && this.host.edit(revision, edits),
        onChange: listener => {
          check();
          const notify = () => guard(listener);
          this.listeners.add(notify);
          return own(() => this.listeners.delete(notify));
        },
        setHiddenRows: rows => {
          check();
          this.filters.set(signal, new Set(rows.filter(i => Number.isInteger(i) && i > 0 && i < this.element.rows.length)));
          refresh();
        },
        registerAction: (label, run) => {
          check();
          const action = { label, run: (cell: PluginTableCell) => { if (!signal.aborted) guard(() => run(cell)); } };
          this.actions.add(action);
          return own(() => this.actions.delete(action));
        },
        decorate: ({ row, column }, className) => {
          check();
          const cell = this.element.rows[row]?.cells[column];
          if (!cell || cell.classList.contains(className)) return () => {};
          cell.classList.add(className);
          return own(() => cell.classList.remove(className));
        },
        registerEditor: (match, open) => {
          check();
          const editor = (cell: PluginTableCell) => {
            try {
              if (!match(cell)) return false;
              open(cell);
              return true;
            } catch (error) { report(error); return false; }
          };
          this.editors.add(editor);
          return own(() => this.editors.delete(editor));
        },
      });
      if (cleanup) own(cleanup);
    } catch (error) { controller.abort(); report(error); }
    return () => controller.abort();
  }
}
