import type { ManagedOcr } from './ocr-settings';
import { readInstalledOcr } from './ocr-assets';
import type { OcrWorkerReply, OcrWorkerRequest } from './ocr-worker';
import workerSource from './ocr-worker.ts?classic-script';

export async function startManagedOcr(options: ManagedOcr, signal: AbortSignal) {
  const { core, model } = await readInstalledOcr(options);
  signal.throwIfAborted();
  const url = URL.createObjectURL(new Blob([core, '\n;\n', workerSource], { type: 'text/javascript' }));
  let worker: Worker;
  try {
    worker = new Worker(url, { name: 'lode-ocr' });
  } finally { URL.revokeObjectURL(url); }

  function request(data: OcrWorkerRequest, transfers: Transferable[] = []) {
    signal.throwIfAborted();
    return new Promise<OcrWorkerReply>((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error('OCR took too long on this page.')), 90_000);
      function cleanup() {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
      }
      function fail(error: unknown) { cleanup(); worker.terminate(); reject(error); }
      const abort = () => fail(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      worker.onerror = worker.onmessageerror = () => fail(new Error('Could not run the OCR worker.'));
      worker.onmessage = ({ data }: MessageEvent<OcrWorkerReply>) => {
        if (data.error) fail(new Error(data.error));
        else { cleanup(); resolve(data); }
      };
      try { worker.postMessage(data, transfers); }
      catch (error) { fail(error); }
    });
  }

  signal.addEventListener('abort', () => worker.terminate(), { once: true });
  await request({ model, language: options.language }, [model]);
  return (pixels: Uint8Array<ArrayBuffer>, width: number, height: number, tables: boolean) =>
    request({ image: pixels.buffer, width, height, tables }, [pixels.buffer]);
}
