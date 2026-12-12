import type { Workspace } from '../../lib/workspace.svelte';
import type { DesktopVault, InboxFile } from '../../lib/vault';
import { pollWatchedFolder, portableFolder, readWatchedFile } from '../../lib/watched-folder';
import { highlightExportLimit, highlightsFolder, parseKOReader, readingNotes } from './koreader';

interface ObservedExport {
  stamp: string;
  settled?: boolean;
  done?: boolean;
  invalid?: boolean;
  error?: string;
}

const isJson = (name: string) => /\.json$/iu.test(name);
const key = (root: string) => 'lode.reading-highlight-sync.v1.' + JSON.stringify(root);
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export class ReadingHighlightSession {
  folder = $state('');
  scanning = $state(false);
  error = $state('');
  exports = $state(0);
  settling = $state(0);
  issues = $state.raw<{ path: string; error: string }[]>([]);
  recent = $state.raw<{ path: string; title: string; added: number }[]>([]);
  private observed = new Map<string, ObservedExport>();
  private job?: AbortController;
  private stopPolling?: () => void;
  private stopped = false;

  constructor(readonly model: Workspace, readonly vault: DesktopVault) {
    try { this.folder = portableFolder(localStorage.getItem(key(vault.root)) ?? ''); }
    catch { /* Ignore unavailable or invalid settings. */ }
  }

  start() {
    this.stopPolling ??= pollWatchedFolder(() => this.scan());
  }

  stop() {
    this.stopped = true;
    this.stopPolling?.();
    this.job?.abort();
  }

  private get active() { return !this.stopped && this.model.vault === this.vault; }

  async watch(input: string) {
    const folder = portableFolder(input, false);
    if (!this.active) throw new Error('The watched project is no longer active.');
    const actual = await this.model.prepareWatchedFolder(this.vault, folder);
    this.configure(actual);
    await this.scan(true);
  }

  unwatch() { this.configure(''); }

  private configure(folder: string) {
    if (!this.active) throw new Error('The watched project is no longer active.');
    if (folder === this.folder) return;
    if (folder) localStorage.setItem(key(this.vault.root), folder);
    else localStorage.removeItem(key(this.vault.root));
    this.job?.abort();
    this.job = undefined;
    this.scanning = false;
    this.folder = folder;
    this.observed.clear();
    this.error = '';
    this.exports = this.settling = 0;
    this.issues = [];
    this.recent = [];
  }

  async scan(retry = false) {
    if (!this.active || !this.folder || this.job) return;
    const job = this.job = new AbortController();
    const { signal } = job;
    this.scanning = true;
    try {
      const files = await this.vault.listImportInbox(this.folder, signal, isJson);
      signal.throwIfAborted();
      if (!this.active) return;
      this.error = '';
      const previous = this.observed;
      const next = new Map<string, ObservedExport>();
      for (const file of files) {
        const old = previous.get(file.path);
        next.set(file.path, old?.stamp === file.stamp ? { ...old, settled: true } : { stamp: file.stamp });
      }
      this.observed = next;
      this.exports = files.length;
      this.settling = files.length - [...next.values()].filter(({ settled }) => settled).length;
      for (const file of files) {
        const entry = next.get(file.path)!;
        if (!this.active || signal.aborted) return;
        if (!entry.settled || (!retry && (entry.done || entry.invalid))) continue;
        try {
          await this.syncExport(file, entry, signal);
          entry.done = true;
          entry.error = undefined;
        } catch (error) {
          entry.done = false;
          entry.error = message(error);
        }
      }
      if (this.active && !signal.aborted) {
        this.issues = [...next].flatMap(([path, { error }]) => error ? [{ path, error }] : []);
      }
    } catch (error) {
      if (this.active && !signal.aborted) this.error = 'Could not scan the export folder. ' + message(error);
    } finally {
      if (this.job === job) {
        this.job = undefined;
        this.scanning = false;
      }
    }
  }

  private async syncExport(file: InboxFile, entry: ObservedExport, signal: AbortSignal) {
    if (file.size > highlightExportLimit) {
      entry.invalid = true;
      throw new Error('KOReader JSON exports must be no larger than 8 MiB.');
    }
    const bytes = await readWatchedFile(this.vault, file, highlightExportLimit, signal);
    let documents;
    try { documents = parseKOReader(bytes); }
    catch (error) { entry.invalid = true; throw error; }
    entry.invalid = false;
    for await (const { path, title, merge } of readingNotes(documents, signal)) {
      signal.throwIfAborted();
      if (!this.active) return;
      let added = 0;
      const saved = await this.model.mergeWatchedNote(this.vault, path, (previous) => {
        const result = merge(previous);
        added = result.added;
        return result.markdown;
      }, signal);
      if (added && this.active && !signal.aborted) {
        const prior = this.recent.find(({ path }) => path === saved);
        this.recent = [{ path: saved, title, added: added + (prior?.added ?? 0) }, ...this.recent.filter(({ path }) => path !== saved)].slice(0, 12);
      }
    }
  }
}
