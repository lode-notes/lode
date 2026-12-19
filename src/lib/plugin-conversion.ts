import type { PluginDocumentConversion } from '@lode/plugin-sdk';
import { clipboardTextTable } from './paste-text';
import { installOcr } from './ocr-assets';
import { ocrLanguages, type OcrLanguage } from './ocr-settings';
import { importPdfFile } from './pdf-file';
import { withPluginSignal } from './plugin-signal';

function languageCode(language: string): OcrLanguage {
  if (!Object.hasOwn(ocrLanguages, language)) throw new Error('Choose a supported OCR language.');
  return language as OcrLanguage;
}

export function pluginConversion(projectSignal: AbortSignal): PluginDocumentConversion {
  return {
    ocrLanguages,
    pdf: (file, options, signal, progress) => withPluginSignal(projectSignal, signal, (live) => importPdfFile(file, live, progress, {
      forceOcr: options.ocr === 'always',
      ocr: options.ocr === 'off' ? undefined : async (lifetime) => {
        const language = languageCode(options.language);
        await installOcr(language, lifetime);
        return { mode: 'best', language };
      },
      metadata: true,
    })),
    image: (bytes, code, signal) => withPluginSignal(projectSignal, signal, async (lifetime) => {
      const language = languageCode(code);
      const { recognizeImage } = await import('./image-ocr');
      return recognizeImage(bytes, { mode: 'best', language }, lifetime, (active) => installOcr(language, active));
    }),
    html: async (html) => {
      const { convertClipboard } = await import('./paste');
      projectSignal.throwIfAborted();
      return convertClipboard(html, '').markdown;
    },
    table: (text) => {
      projectSignal.throwIfAborted();
      return clipboardTextTable(text, true);
    },
  };
}
