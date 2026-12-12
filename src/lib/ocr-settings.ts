export const ocrLanguages = {
  eng: 'English', spa: 'Spanish', fra: 'French', deu: 'German', ita: 'Italian',
  por: 'Portuguese', jpn: 'Japanese', chi_sim: 'Chinese (Simplified)',
} as const;

export type OcrLanguage = keyof typeof ocrLanguages;
export type ManagedOcr = { mode: 'best'; language: OcrLanguage };
export type PdfOcrOptions = ManagedOcr | { mode: 'native'; language: string };

const key = 'lode:pdf-ocr';

export function loadPdfOcr(): ManagedOcr | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value?.mode === 'fast') localStorage.removeItem(key);
    if (value?.mode === 'best' && Object.hasOwn(ocrLanguages, value.language)) {
      return { mode: value.mode, language: value.language };
    }
  } catch { /* Storage may be unavailable. */ }
}

export function savePdfOcr(options?: ManagedOcr) {
  try {
    if (options) localStorage.setItem(key, JSON.stringify(options));
    else localStorage.removeItem(key);
  } catch { /* Keep the setting for this session. */ }
}
