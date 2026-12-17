import type { Workspace } from '../../lib/workspace.svelte';
import type { DesktopVault, InboxFile } from '../../lib/vault';
import type { SearchDocument } from '../../lib/vault-search';
import type { PdfProgress } from '../../lib/pdf-file';
import { fingerprintFile } from '../../lib/file-fingerprint';
import { attachmentInput } from '../../lib/attachments';
import { isMarkdown } from '../../lib/paths';
import { pollWatchedFolder, portableFolder, readWatchedFile } from '../../lib/watched-folder';
import { inboxDestination, inboxFileLimit, inboxTextLimit, inboxFormat, loadInboxSettings, matchingRule, outputPath, saveInboxSettings } from './model';
import type { InboxDraft, InboxFormat, InboxRule, InboxSettings } from './model';
import { importedInboxNote, inboxFingerprint } from './receipt';

type State = 'settling' | 'ready' | 'unmatched' | 'preparing' | 'review' | 'failed' | 'paused' | 'duplicate' | 'imported';
export interface InboxItem {
  file: InboxFile;
  format: InboxFormat;
  state: State;
  rule?: InboxRule;
  fingerprint?: string;
  draft?: InboxDraft;
  error?: string;
  output?: string;
  duplicate?: string;
}

interface ImportHistory { stamp: string; fingerprint: string; state: 'imported' | 'duplicate' }
const historyKey = (root: string) => 'lode.import-inbox.receipts.v1.' + JSON.stringify(root);
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export class InboxSession {
  settings = $state.raw<InboxSettings>({ folder: '', automatic: false, paused: false, rules: [] });
  items = $state.raw<InboxItem[]>([]);
  scanning = $state(false);
  error = $state('');
  activePath = $state<string>();
  progress = $state.raw<PdfProgress | 'image-ocr'>();
  busy = $state(false);
  batch = $state(false);
  private stopPolling?: () => void;
  private scanJob?: AbortController;
  private job?: AbortController;
  private history = new Map<string, ImportHistory>();
  private receiptCorpus?: readonly SearchDocument[];
  private receipts = new Map<string, string>();
  private stopped = false;

  constructor(readonly model: Workspace, readonly vault: DesktopVault) {
    this.settings = loadInboxSettings(vault.root);
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(historyKey(vault.root)) ?? '[]');
      if (Array.isArray(saved)) {
        for (const entry of saved.slice(0, 2000)) {
          if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1]?.stamp === 'string' &&
              typeof entry[1]?.fingerprint === 'string' && /^[\da-f]{64}$/u.test(entry[1].fingerprint)) {
            this.history.set(entry[0], { ...entry[1], state: entry[1].state === 'duplicate' ? 'duplicate' : 'imported' });
          }
        }
      }
    } catch { /* Note fingerprints remain available if history storage is unavailable. */ }
  }

  start() {
    if (!this.settings.paused) this.stopPolling ??= pollWatchedFolder(() => this.scan());
  }

  stop() {
    this.stopped = true;
    this.stopPolling?.();
    this.scanJob?.abort();
    this.job?.abort();
  }

  private assertActive() {
    if (this.stopped || this.model.vault !== this.vault) throw new Error('The import project is no longer active.');
  }

  private findReceipt(fingerprint: string) {
    const { searchCorpus } = this.model;
    if (this.receiptCorpus !== searchCorpus) {
      this.receiptCorpus = searchCorpus;
      this.receipts = new Map();
      for (const { path, source } of searchCorpus) {
        const key = !path.toLowerCase().startsWith(this.settings.folder.toLowerCase() + '/') &&
          isMarkdown(path) && source && inboxFingerprint(source);
        if (key && !this.receipts.has(key)) this.receipts.set(key, path);
      }
    }
    return this.receipts.get(fingerprint);
  }

  private remember(item: InboxItem, fingerprint: string, state: ImportHistory['state']) {
    this.history.delete(item.file.path);
    this.history.set(item.file.path, { stamp: item.file.stamp, fingerprint, state });
    try { localStorage.setItem(historyKey(this.vault.root), JSON.stringify([...this.history].slice(-2000).reverse())); }
    catch { /* The Markdown receipt is the source of truth. */ }
  }

  async watch(folder: string) {
    this.assertActive();
    if (this.busy || this.activePath) throw new Error('Finish or cancel the current import first.');
    const valid = portableFolder(folder, false);
    for (const rule of this.settings.rules) inboxDestination(rule.destination, valid);
    const actual = await this.model.prepareWatchedFolder(this.vault, valid);
    this.assertActive();
    if (actual === this.settings.folder) return this.scan();
    this.configure({ ...this.settings, folder: actual });
    this.receiptCorpus = undefined;
    this.scanJob?.abort();
    this.scanJob = undefined;
    this.scanning = false;
    this.items = [];
    await this.scan();
  }

  setPaused(paused: boolean) {
    this.assertActive();
    if (this.busy || this.activePath || this.batch) throw new Error('Finish or cancel the current import first.');
    if (paused === this.settings.paused) return;
    this.configure({ ...this.settings, paused });
    if (!paused) return this.start();
    this.stopPolling?.();
    this.stopPolling = undefined;
    this.scanJob?.abort();
  }

  setRules(rules: InboxRule[], automatic = this.settings.automatic) {
    this.assertActive();
    for (const rule of rules) {
      if (!rule.name.trim()) throw new Error('Every rule needs a name.');
      inboxDestination(rule.destination, this.settings.folder);
    }
    this.configure({ ...this.settings, rules, automatic });
    this.items = this.items.map((item) => item.state === 'ready' || item.state === 'unmatched' || item.state === 'settling'
      ? this.pending(item.file, item.format, item.state === 'settling') : item);
    if (automatic && !this.settings.paused) void this.preparePending();
  }

  private configure(settings: InboxSettings) {
    saveInboxSettings(this.vault.root, settings);
    this.settings = settings;
  }

  private pending(file: InboxFile, format: InboxFormat, settling: boolean): InboxItem {
    const rule = matchingRule(file.path, format, this.settings.rules);
    return { file, format, rule, state: settling ? 'settling' : rule ? 'ready' : 'unmatched' };
  }

  async scan() {
    if (this.scanning || !this.settings.folder || this.stopped) return;
    const job = new AbortController();
    this.scanJob = job;
    this.scanning = true;
    const folder = this.settings.folder;
    try {
      const files = await this.vault.listImportInbox(folder, job.signal);
      if (job.signal.aborted || this.stopped || this.settings.folder !== folder) return;
      const previous = new Map(this.items.map((item) => [item.file.path, item]));
      const present = new Set(files.map(({ path }) => path));
      this.items = files.flatMap((file) => {
        const format = inboxFormat(file.path);
        if (!format) return [];
        const old = previous.get(file.path);
        if (old?.file.stamp === file.stamp && old.state !== 'settling') {
          if (old.output && old.fingerprint && !this.model.indexing) {
            const output = this.findReceipt(old.fingerprint);
            if (!output) return [this.pending(file, format, false)];
            if (output !== old.output) return [{ ...old, output }];
          }
          if (old.state === 'duplicate' && old.duplicate && !present.has(old.duplicate)) {
            return [this.pending(file, format, false)];
          }
          return [old];
        }
        const history = this.history.get(file.path);
        if (history?.stamp === file.stamp) {
          const output = this.findReceipt(history.fingerprint);
          if (output) return [{ file, format, output, fingerprint: history.fingerprint, state: history.state }];
        }
        return [this.pending(file, format, old?.file.stamp !== file.stamp)];
      });
      if (this.activePath && !this.items.some((item) => item.file.path === this.activePath && item.state === 'preparing')) this.job?.abort();
      this.error = '';
    } catch (error) {
      if (!job.signal.aborted) this.error = 'Could not scan the inbox. ' + message(error);
    } finally {
      if (this.scanJob === job) {
        this.scanJob = undefined;
        this.scanning = false;
        if (this.settings.automatic && !this.settings.paused && !this.error) void this.preparePending();
      }
    }
  }

  private put(previous: InboxFile, changes: Partial<InboxItem>) {
    this.items = this.items.map((item) => item.file.path === previous.path && item.file.stamp === previous.stamp ? { ...item, ...changes } : item);
  }

  async prepare(item: InboxItem, rule = item.rule) {
    if (this.stopped || this.activePath || this.busy || !rule) return;
    const job = new AbortController();
    const signal = job.signal;
    this.job = job;
    this.activePath = item.file.path;
    this.put(item.file, { state: 'preparing', rule, error: undefined, output: undefined, duplicate: undefined });
    try {
      const file = item.file;
      this.assertActive();
      inboxDestination(rule.destination, this.settings.folder);
      if (file.size > inboxFileLimit) throw new Error('Choose a file no larger than 100 MiB.');
      if (item.format !== 'pdf' && item.format !== 'image' && file.size > inboxTextLimit) throw new Error('Choose a text, HTML, Markdown, or table file no larger than 8 MiB.');
      const bytes = await readWatchedFile(this.vault, file, inboxFileLimit, signal);
      let offset = 0;
      const fingerprint = await fingerprintFile(bytes.length, async (buffer) => {
        const chunk = bytes.subarray(offset, offset + buffer.length);
        buffer.set(chunk);
        offset += chunk.length;
        return chunk.length || null;
      }, signal);
      const output = this.findReceipt(fingerprint);
      if (output) {
        this.remember(item, fingerprint, 'duplicate');
        this.put(file, { fingerprint, output, state: 'duplicate' });
        return;
      }
      const duplicate = this.items.find((candidate) =>
        candidate.file.path !== file.path && candidate.fingerprint === fingerprint && candidate.state === 'review');
      if (duplicate) {
        this.put(file, { fingerprint, duplicate: duplicate.file.path, state: 'duplicate' });
        return;
      }
      const { prepareInboxDraft } = await import('./convert');
      const draft = await prepareInboxDraft(file, item.format, bytes, rule, signal, (progress) => {
        if (this.job === job) this.progress = progress;
      });
      signal.throwIfAborted();
      this.put(file, { fingerprint, draft, state: 'review' });
    } catch (error) {
      this.put(item.file, signal.aborted ? { state: 'paused' } : { state: 'failed', error: message(error) });
    } finally {
      if (this.job === job) {
        this.job = undefined;
        this.activePath = undefined;
        this.progress = undefined;
      }
    }
  }

  async preparePending() {
    if (this.batch || this.activePath || this.busy) return;
    this.batch = true;
    try {
      while (!this.stopped && this.batch) {
        if (this.items.reduce((bytes, item) => bytes + (item.state === 'review' ? item.draft?.markdown.length ?? 0 : 0), 0) >= 32 * 1024 * 1024) return;
        const item = this.items.find((item) => item.state === 'ready' && item.rule);
        if (!item) return;
        await this.prepare(item);
      }
    } finally { this.batch = false; }
  }

  cancel() {
    this.batch = false;
    this.job?.abort();
  }

  review(item: InboxItem, changes: Partial<InboxDraft>) {
    const current = this.items.find(({ file }) => file.path === item.file.path && file.stamp === item.file.stamp);
    if (current?.draft) this.put(item.file, { draft: { ...current.draft, ...changes } });
  }

  async stage(files: readonly File[]) {
    this.assertActive();
    if (!this.settings.folder) throw new Error('Set a watched folder before dropping files.');
    if (this.busy || this.activePath) throw new Error('Finish the current import before adding files.');
    const accepted = files.filter((file) => inboxFormat(file.name) && file.size <= inboxFileLimit);
    if (!accepted.length) throw new Error('Choose a supported file no larger than 100 MiB.');
    this.busy = true;
    let added = 0;
    try {
      for (const file of accepted) {
        this.assertActive();
        const { name } = attachmentInput(file, false);
        await this.model.stageInboxFile(this.vault, this.settings.folder, name, file);
        added++;
      }
    } catch (error) {
      throw new Error('Added ' + added + ' before a file could not be staged. ' + message(error));
    } finally {
      this.busy = false;
      await this.scan();
    }
    return { added, skipped: files.length - accepted.length };
  }

  async commit(item: InboxItem) {
    this.assertActive();
    if (this.busy || this.activePath || item.state !== 'review' || !item.draft || !item.fingerprint) return;
    if (this.model.indexing) throw new Error('Wait for project indexing to finish before importing this file.');
    this.busy = true;
    try {
      const output = this.findReceipt(item.fingerprint);
      if (output) {
        this.put(item.file, { output, state: 'duplicate' });
        this.remember(item, item.fingerprint, 'duplicate');
        return;
      }
      if ((await this.vault.importInboxStamp(item.file.path)).stamp !== item.file.stamp) {
        throw new Error('The source file changed. Scan again and review the new version.');
      }
      this.assertActive();
      const path = outputPath(item.draft.title, item.draft.destination, this.settings.folder);
      const markdown = importedInboxNote(item.draft, path, item.file.path, item.format, item.fingerprint);
      const created = await this.model.createInboxNote(this.vault, path, markdown);
      this.put(item.file, { output: created.path, draft: undefined, state: 'imported' });
      const fingerprint = item.fingerprint;
      this.remember(item, fingerprint, 'imported');
      this.items = this.items.map((other) => {
        if (other.file.path === item.file.path || other.fingerprint !== fingerprint) return other;
        this.remember(other, fingerprint, 'duplicate');
        return { ...other, output: created.path, draft: undefined, state: 'duplicate' };
      });
    } finally { this.busy = false; }
  }
}
