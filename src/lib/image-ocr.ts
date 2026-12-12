import type { PdfOcrOptions } from './ocr-settings';
import { cleanText, grayscalePixels, startOcr } from './pdf-ocr';

export const imageOcrLimit = 25 * 1024 * 1024;

export async function recognizeImage(bytes: Uint8Array<ArrayBuffer>, options: PdfOcrOptions, signal: AbortSignal,
  setup?: (signal: AbortSignal) => Promise<void>) {
  if (bytes.byteLength > imageOcrLimit) throw new Error('Choose an image no larger than 25 MiB for OCR.');
  signal.throwIfAborted();
  const image = await createImageBitmap(new Blob([bytes])).catch(() => { throw new Error('Could not decode this image for OCR.'); });
  const canvas = document.createElement('canvas');
  const child = new AbortController();
  const stop = () => child.abort(signal.reason);
  try {
    signal.throwIfAborted();
    signal.addEventListener('abort', stop, { once: true });
    const ratio = Math.min(1, 4096 / Math.max(image.width, image.height), Math.sqrt(8_000_000 / (image.width * image.height)));
    const width = canvas.width = Math.max(1, Math.floor(image.width * ratio));
    const height = canvas.height = Math.max(1, Math.floor(image.height * ratio));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Could not render the image for OCR.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    await setup?.(child.signal);
    const recognize = await startOcr(options, child.signal);
    const { text } = await recognize(grayscalePixels(context, width, height), width, height, false);
    signal.throwIfAborted();
    return { text: cleanText(text ?? ''), width: image.width, height: image.height };
  } finally {
    image.close();
    canvas.width = canvas.height = 0;
    child.abort();
    signal.removeEventListener('abort', stop);
  }
}
