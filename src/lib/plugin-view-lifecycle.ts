import type { PluginCleanup, PluginCustomView, PluginJson, PluginMount, PluginViewHandle, PluginViewState } from '@lode/plugin-sdk';
import type { MeasurePluginCallback } from '../plugins/performance';

export type PluginViewPosition = Pick<PluginViewState, 'pane' | 'selected' | 'focused' | 'visible' | 'pinned'>;

type ViewHost = {
  position(): PluginViewPosition | undefined;
  focus(pane: number): Promise<boolean>;
  close(pane: number): Promise<boolean>;
  refreshTitle(): void;
};

type ViewTiming = {
  measure: MeasurePluginCallback;
  mount<T>(callback: () => T): T;
};

export class ManagedPluginView {
  readonly handle: PluginViewHandle;
  private readonly controller = new AbortController();
  private instance?: ReturnType<PluginCustomView['create']>;
  private stopMount?: PluginCleanup;
  private position?: PluginViewPosition;
  private pendingChange = false;
  private data: PluginJson;
  title: string;

  constructor(id: string, path: string, private readonly type: PluginCustomView, data: PluginJson,
    private readonly host: ViewHost, private readonly report: (error: unknown) => void,
    private readonly timing?: ViewTiming) {
    this.title = type.title;
    this.data = structuredClone(data);
    this.handle = {
      id, path, signal: this.controller.signal,
      getState: () => this.snapshot(),
      setState: (next) => {
        if (this.controller.signal.aborted) return;
        this.data = structuredClone(next);
        this.changed();
      },
      setTitle: (next) => {
        if (!next.trim()) throw new Error('Enter a view title.');
        if (this.controller.signal.aborted || next === this.title) return;
        this.title = next;
        host.refreshTitle();
        this.changed();
      },
      focus: () => this.atPane(host.focus),
      close: () => this.atPane(host.close),
    };
  }

  private measure<T>(label: string, callback: () => T, elapsed = false): T {
    return this.timing ? this.timing.measure(label, callback, elapsed) : callback();
  }

  private atPane(action: (pane: number) => Promise<boolean>) {
    const position = !this.controller.signal.aborted && this.host.position();
    return position ? action(position.pane) : Promise.resolve(false);
  }

  private snapshot(): PluginViewState {
    const position = this.host.position() ?? this.position;
    if (!position) throw new Error('The view has not opened.');
    return { ...position, title: this.title, data: structuredClone(this.data) };
  }

  private changed() {
    if (!this.instance?.onChange || this.pendingChange) return;
    this.pendingChange = true;
    queueMicrotask(() => {
      this.pendingChange = false;
      if (this.controller.signal.aborted) return;
      try { this.measure('View change', () => this.instance?.onChange?.(this.snapshot()), true); }
      catch (error) { this.report(error); }
    });
  }

  /** Return false after an instance closes. An opening tab may not be in the pane state yet. */
  sync() {
    if (this.controller.signal.aborted) return false;
    const position = this.host.position();
    if (!position) return !this.position;
    const previous = this.position;
    this.position = position;
    if (!previous) {
      try {
        const instance = this.measure('Create view', () => this.type.create(this.handle));
        if (typeof instance?.mount !== 'function') throw new Error('A custom view must provide a mount callback.');
        if (this.controller.signal.aborted) {
          this.measure('Close view', () => instance.onClose?.());
          return false;
        }
        this.instance = instance;
      } catch (error) {
        this.report(error);
        return false;
      }
    } else if (position.pane !== previous.pane || position.selected !== previous.selected || position.focused !== previous.focused
      || position.visible !== previous.visible || position.pinned !== previous.pinned) this.changed();
    return true;
  }

  readonly mount: PluginMount = (root, { signal }) => {
    if (!this.sync() || !this.instance || signal.aborted) return;
    this.stopMount?.();
    const controller = new AbortController();
    let cleanup: ReturnType<NonNullable<typeof this.instance>['mount']>;
    const stop = () => {
      if (controller.signal.aborted) return;
      this.stopMount = undefined;
      signal.removeEventListener('abort', stop);
      this.controller.signal.removeEventListener('abort', stop);
      controller.abort();
      try { if (cleanup) this.measure('Cleanup', cleanup); } catch (error) { this.report(error); }
    };
    signal.addEventListener('abort', stop, { once: true });
    this.controller.signal.addEventListener('abort', stop, { once: true });
    this.stopMount = stop;
    try {
      const instance = this.instance;
      const mount = () => instance.mount(root, controller.signal);
      cleanup = this.timing ? this.timing.mount(mount) : mount();
      if (controller.signal.aborted && cleanup) this.measure('Cleanup', cleanup);
    } catch (error) { this.report(error); }
    return stop;
  };

  dispose() {
    if (this.controller.signal.aborted) return;
    this.controller.abort();
    try { this.measure('Close view', () => this.instance?.onClose?.()); }
    catch (error) { this.report(error); }
    this.instance = undefined;
  }
}
