import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFWorker } from 'pdfjs-dist';

type Engine = {
  pdfjs: Pick<typeof import('pdfjs-dist'), 'getDocument' | 'PDFWorker' | 'TextLayer'>;
  createWorker: () => Worker;
};

let ready: Engine | undefined;
let pending: Promise<Engine> | undefined;

async function loadEngine(): Promise<Engine> {
  const options: WorkerOptions = { type: 'module', name: 'lode-pdf-import' };
  if (!isTauri()) {
    if (import.meta.env.DEV) {
      // The browser sample uses the local npm package; these imports are removed from desktop builds.
      const [pdfjs, { default: url }] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
      ]);
      return { pdfjs, createWorker: () => new Worker(url, options) };
    }
    throw new Error('Open Lode desktop to import PDFs.');
  }

  const bytes = await invoke<ArrayBuffer | number[]>('prepare_pdf_engine');
  const script = new Blob([Array.isArray(bytes) ? Uint8Array.from(bytes) : bytes], { type: 'text/javascript' });
  const url = convertFileSrc('pdf.min.mjs', 'pdf-engine');
  const pdfjs: Engine['pdfjs'] = await import(/* @vite-ignore */ url).catch(() => {
    throw new Error('Could not load the PDF import engine. Restart Lode and try again.');
  });
  return {
    pdfjs,
    createWorker() {
      const workerUrl = URL.createObjectURL(script);
      try { return new Worker(workerUrl, options); }
      finally { URL.revokeObjectURL(workerUrl); }
    },
  };
}

export async function preparePdfEngine(signal: AbortSignal, onSetup: () => void): Promise<Engine> {
  signal.throwIfAborted();
  if (ready) return ready;
  onSetup();
  // Share setup between import surfaces. Cancelling abandons this import, not a shared setup.
  const loading = pending ??= loadEngine().then((engine) => (ready = engine)).finally(() => { pending = undefined; });
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    const cleanup = () => signal.removeEventListener('abort', abort);
    void loading.then((engine) => { cleanup(); resolve(engine); }, (error) => { cleanup(); reject(error); });
  });
}

export async function withPdfDocument<T>(engine: Engine, data: ArrayBuffer | Uint8Array<ArrayBuffer>, signal: AbortSignal,
  run: (pdf: PDFDocumentProxy, stopped: Promise<never>, lifetime: AbortSignal) => Promise<T>) {
  signal.throwIfAborted();
  // Own the worker so failed or cancelled work cannot fall back to main-thread parsing.
  const worker = engine.createWorker();
  const lifetime = new AbortController();
  let pdfWorker: PDFWorker | undefined;
  let loading: PDFDocumentLoadingTask | undefined;
  let stop!: (reason: unknown) => void;
  const stopped = new Promise<never>((_, reject) => { stop = reject; });
  const abort = () => { lifetime.abort(signal.reason); stop(signal.reason); };
  signal.addEventListener('abort', abort, { once: true });
  worker.onerror = worker.onmessageerror = () => stop(new Error('Could not run the PDF worker.'));
  try {
    pdfWorker = engine.pdfjs.PDFWorker.create({ port: worker });
    loading = engine.pdfjs.getDocument({ data, worker: pdfWorker, disableFontFace: true, useWasm: false, disableWorkerRendering: true });
    loading.onPassword = () => stop(new Error('This PDF is password-protected. Unlock a copy and try again.'));
    const pdf = await Promise.race([loading.promise, stopped]);
    const result = await Promise.race([run(pdf, stopped, lifetime.signal), stopped]);
    await Promise.race([loading.destroy(), stopped]);
    loading = undefined;
    signal.throwIfAborted();
    return result;
  } finally {
    lifetime.abort();
    signal.removeEventListener('abort', abort);
    worker.onerror = worker.onmessageerror = null;
    if (loading) void loading.destroy().catch(() => {});
    pdfWorker?.destroy();
    worker.terminate();
  }
}
