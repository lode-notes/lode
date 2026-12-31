import { markdownSyntax } from './plugin-markdown';
import type { MarkdownSyntaxRule } from './plugin-markdown';
import { sanitizeMarkdown } from './markdown';
import { runNoteJob } from './note-analysis-jobs';
import type { NoteJob, NoteJobRequest, NoteJobResponse, NoteJobResult } from './note-analysis-jobs';
import type { OrderedListMarker } from './ordered-list-style';

export const backgroundNoteLength = 64 * 1024;

export class NoteAnalysisClient {
  private worker?: Worker;
  private unavailable = false;
  private project = new AbortController();
  private serial = 0;
  private pending = new Map<number, { resolve: (result: NoteJobResult) => void; reject: (error: Error) => void }>();

  private start() {
    const worker = new Worker(new URL('./note-analysis-worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data }: MessageEvent<NoteJobResponse>) => {
      if (worker !== this.worker) return;
      const job = this.pending.get(data.id);
      this.pending.delete(data.id);
      if ('result' in data) job?.resolve(data.result);
      else job?.reject(new Error(data.error));
    });
    const fail = () => {
      if (worker !== this.worker) return;
      this.unavailable = true;
      this.stopWorker(new Error('Note analysis worker unavailable'));
    };
    worker.addEventListener('error', fail);
    worker.addEventListener('messageerror', fail);
    return this.worker = worker;
  }

  stop(error: Error = new DOMException('Project closed', 'AbortError')) {
    this.project.abort(error);
    this.project = new AbortController();
    this.stopWorker(error);
  }

  private stopWorker(error: Error) {
    this.worker?.terminate();
    this.worker = undefined;
    for (const job of this.pending.values()) job.reject(error);
    this.pending.clear();
  }

  async analyze(source: string, syntax = markdownSyntax()) {
    return (await this.run({ kind: 'analyze', source, syntax })).analysis;
  }

  async relocate(files: string[], notes: { path: string; previous: string }[], paths: Map<string, string>, syntax: readonly MarkdownSyntaxRule[]) {
    return (await this.run({ kind: 'relocate', files, notes, paths, syntax })).rewritten;
  }

  async analyzeCanvas(source: string, syntax: readonly MarkdownSyntaxRule[]) {
    return (await this.run({ kind: 'canvas', source, syntax })).analysis;
  }

  async footnotes(source: string, syntax: readonly MarkdownSyntaxRule[]) {
    if (!source.includes('[^') && !source.includes('^[')) return [];
    return (await this.run({ kind: 'footnotes', source, syntax })).notes;
  }

  async measure(source: string, detailed: boolean, signal: AbortSignal) {
    return (await this.run({ kind: 'measure', source, detailed }, signal)).metrics;
  }

  async render(source: string, interactiveTasks: boolean, signal: AbortSignal, listPattern?: readonly OrderedListMarker[]) {
    const { markup } = await this.run({ kind: 'render', source, interactiveTasks, syntax: markdownSyntax(), listPattern }, signal);
    signal.throwIfAborted();
    return sanitizeMarkdown(markup);
  }

  private async run<Job extends NoteJob>(job: Job, signal?: AbortSignal) {
    const project = this.project.signal;
    const result = await this.dispatch(job, project, signal);
    project.throwIfAborted();
    signal?.throwIfAborted();
    if (result.kind !== job.kind) throw new Error('Unexpected note worker response');
    return result as Extract<NoteJobResult, { kind: Job['kind'] }>;
  }

  private async dispatch(job: NoteJob, project: AbortSignal, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!this.unavailable) {
      let worker: Worker | undefined;
      try { worker = this.worker ?? this.start(); }
      catch { this.unavailable = true; }
      if (worker) {
        const id = ++this.serial;
        const abort = () => this.pending.get(id)?.reject(signal?.reason);
        try {
          return await new Promise<NoteJobResult>((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            signal?.addEventListener('abort', abort, { once: true });
            worker.postMessage({ id, job } satisfies NoteJobRequest);
          });
        } catch (error) {
          if (!this.unavailable) throw error;
        } finally {
          signal?.removeEventListener('abort', abort);
          this.pending.delete(id);
        }
      }
    }
    // If a webview cannot start workers, still let the editor mount and keep indexing functional.
    await new Promise((resolve) => setTimeout(resolve, 0));
    project.throwIfAborted();
    signal?.throwIfAborted();
    return runNoteJob(job);
  }
}
