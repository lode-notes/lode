import { invoke, Resource } from '@tauri-apps/api/core';
import type { PDFPageProxy } from 'pdfjs-dist';
import type { PdfOcrOptions } from './ocr-settings';

const maxSide = 4096;
const maxPixels = 8_000_000;

export async function startPdfOcr(options: PdfOcrOptions, signal: AbortSignal, plain?: boolean) {
  const recognize = await startOcr(options, signal);
  const tables = options.mode !== 'native' && !plain ? await import('./pdf-ocr-tables') : undefined;
  return async (page: PDFPageProxy) => {
    const { pixels, width, height } = await renderPage(page, signal);
    const grid = tables?.findOcrGrid(pixels, width, height);
    if (grid) tables?.maskOcrRules(pixels, width, height, grid);
    const { text, tsv } = await recognize(pixels, width, height, !!grid);
    const markdown = grid && tsv ? tables?.ocrTableMarkdown(grid, tsv) : undefined;
    return { text: cleanText(text ?? ''), markdown };
  };
}

export async function startOcr(options: PdfOcrOptions, signal: AbortSignal) {
  const { mode, language } = options;
  if (mode !== 'native') {
    const { startManagedOcr } = await import('./pdf-managed-ocr');
    return startManagedOcr(options, signal);
  }
  signal.throwIfAborted();
  const resource = new Resource(await invoke<number>('start_pdf_ocr', { language }));
  const close = () => { void resource.close().catch(() => {}); };
  if (signal.aborted) {
    close();
    signal.throwIfAborted();
  }
  signal.addEventListener('abort', close, { once: true });
  return async (pixels: Uint8Array<ArrayBuffer>, width: number, height: number, _tables: boolean) => {
    signal.throwIfAborted();
    // Raw IPC avoids turning a multi-megabyte image into a JSON array.
    const text = await invoke<string>('recognize_pdf_page', pixels, { headers: {
      'x-lode-ocr-id': String(resource.rid),
      'x-lode-ocr-width': String(width),
      'x-lode-ocr-height': String(height),
    } });
    signal.throwIfAborted();
    return { text, tsv: undefined };
  };
}

export function cleanText(text: string) {
  return text.replace(/\r\n?/g, '\n').trim();
}

async function renderPage(page: PDFPageProxy, signal: AbortSignal) {
  signal.throwIfAborted();
  const size = page.getViewport({ scale: 1 });
  const scale = Math.min(3, maxSide / Math.max(size.width, size.height), Math.sqrt(maxPixels / (size.width * size.height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  const width = canvas.width = Math.max(1, Math.floor(viewport.width));
  const height = canvas.height = Math.max(1, Math.floor(viewport.height));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not render a PDF page for OCR.');
  let cancel = () => {};
  try {
    const task = page.render({ canvas, canvasContext: context, viewport, background: '#ffffff' });
    cancel = () => task.cancel();
    signal.addEventListener('abort', cancel, { once: true });
    await task.promise;
    signal.throwIfAborted();
    return { pixels: grayscalePixels(context, width, height), width, height };
  } finally {
    signal.removeEventListener('abort', cancel);
    canvas.width = canvas.height = 0;
  }
}

export function grayscalePixels(context: CanvasRenderingContext2D, width: number, height: number) {
  const rgba = context.getImageData(0, 0, width, height).data;
  const pixels = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < pixels.length; i++, j += 4) {
    pixels[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2]) >> 8;
  }
  return pixels;
}
