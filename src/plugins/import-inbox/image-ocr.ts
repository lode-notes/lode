import type { OcrLanguage } from '../../lib/ocr-settings';
import { installOcr } from '../../lib/ocr-assets';
import { recognizeImage } from '../../lib/image-ocr';

export function imageOcr(bytes: Uint8Array<ArrayBuffer>, language: OcrLanguage, signal: AbortSignal) {
  return recognizeImage(bytes, { mode: 'best', language }, signal, (lifetime) => installOcr(language, lifetime));
}
