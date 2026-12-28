const stallThreshold = 100;
const stallWindow = 60_000;
const sampleInterval = 30_000;

type Plugin = { id: string; name: string };
export type MeasurePluginCallback = <T>(label: string, callback: () => T, elapsed?: boolean) => T;
export type PluginPerformanceAlert = Plugin & { project: string | null; count: number; longestMs: number };
export type SandboxPerformance = { activationMs?: number; cpuMs?: number; memoryBytes: number; elapsedMs: number };
type Runtime = 'WebView' | 'Sandbox';

const ms = (duration: number) => `${Math.round(duration)} ms`;

export class PluginPerformance {
  private readonly stalls = new Map<string, { at: number; duration: number }[]>();
  private readonly alerted = new Set<string>();
  private readonly renderedPlugins = new Set<string>();
  private readonly sandboxSamples = new Map<string, number>();
  private measuring = false;

  constructor(private readonly log: (id: string, level: 'info' | 'warn', message: string) => void,
    private readonly alert: (alert: PluginPerformanceAlert) => void,
    readonly now = () => performance.now()) {}

  callback<T>(plugin: Plugin, project: string | null, label: string, run: () => T, trackElapsed = false): T {
    // Nested calls are already included in the outer UI block.
    if (this.measuring) return run();
    this.measuring = true;
    const started = this.now();
    let result: T;
    let ended: number;
    try {
      result = run();
    } finally {
      ended = this.now();
      this.measuring = false;
      const duration = ended - started;
      if (duration > stallThreshold) this.stall(plugin, project, label, ended, duration);
    }
    if (trackElapsed && result instanceof Promise) {
      const complete = () => {
        const elapsed = this.now() - started;
        const afterReturn = elapsed - (ended - started);
        if (afterReturn > stallThreshold) {
          this.log(plugin.id, 'info', `${label}: ${ms(elapsed)} elapsed (${ms(afterReturn)} after the callback returned a promise).`);
        }
      };
      void result.then(complete, complete);
    }
    return result;
  }

  render<T>(plugin: Plugin, project: string | null, mount: () => T): T {
    const started = this.now();
    const result = this.callback(plugin, project, 'Render', mount);
    this.firstRender(plugin.id, 'WebView', started);
    return result;
  }

  activated(id: string, started: number, success: boolean) {
    const elapsed = this.now() - started;
    queueMicrotask(() => this.log(id, 'info', `WebView activation${success ? '' : ' did not complete'}: ${ms(elapsed)} elapsed.`));
  }

  firstRender(id: string, runtime: Runtime, started: number) {
    const key = `${runtime}:${id}`;
    if (this.renderedPlugins.has(key)) return;
    this.renderedPlugins.add(key);
    const elapsed = this.now() - started;
    queueMicrotask(() => this.log(id, 'info', `${runtime} time to first render: ${ms(elapsed)} elapsed.`));
  }

  sampleSandbox(id: string) {
    const now = this.now();
    if (now - (this.sandboxSamples.get(id) ?? -Infinity) < sampleInterval) return false;
    this.sandboxSamples.set(id, now);
    return true;
  }

  sandbox(id: string, label: string, sample: SandboxPerformance) {
    const activation = sample.activationMs === undefined ? '' : `; activation ${ms(sample.activationMs)}`;
    const cpu = sample.cpuMs === undefined ? '' : `; ${ms(sample.cpuMs)} thread CPU`;
    const memory = (sample.memoryBytes / 1024).toFixed(1);
    this.log(id, 'info', `Sandbox ${label}: ${ms(sample.elapsedMs)} elapsed${activation}${cpu}; ${memory} KiB JS heap at end.`);
  }

  background(id: string, label: string, started: number) {
    const elapsed = this.now() - started;
    if (elapsed > stallThreshold) this.log(id, 'info', `Sandbox ${label}: ${ms(elapsed)} elapsed (background).`);
  }

  private stall({ id, name }: Plugin, project: string | null, label: string, at: number, duration: number) {
    let alert: PluginPerformanceAlert | undefined;
    if (!this.alerted.has(id)) {
      const recent = (this.stalls.get(id) ?? []).filter((stall) => at - stall.at <= stallWindow);
      recent.push({ at, duration });
      if (recent.length === 3) {
        this.alerted.add(id);
        this.stalls.delete(id);
        alert = { id, name, project, count: recent.length, longestMs: Math.max(...recent.map((stall) => stall.duration)) };
      } else {
        this.stalls.set(id, recent);
      }
    }
    // Some callbacks run while Svelte is evaluating a derived value.
    queueMicrotask(() => {
      this.log(id, 'warn', `${label}: blocked the UI for ${Math.ceil(duration)} ms.`);
      if (alert) this.alert(alert);
    });
  }
}
