import type { PdfOcrOptions } from './ocr-settings';

export const pdfByteLimit = 100 * 1024 * 1024;

export type PdfProgress =
  | { phase: 'read'; loaded: number; total: number }
  | { phase: 'setup' | 'open' }
  | { phase: 'extract'; completed: number; total: number }
  | { phase: 'ocr-setup' | 'ocr'; page: number; total: number };

export type PdfImportOptions = {
  plain?: boolean;
  forceOcr?: boolean;
  ocr?: PdfOcrOptions | ((signal: AbortSignal) => Promise<PdfOcrOptions>);
  metadata?: boolean;
  onPage?: (page: number, text: string) => void;
  onOcrError?: () => void;
};
export type PdfImportDetails = { pagesWithoutText: number; ocrPages: number };

export function pdfImportDetails({ pagesWithoutText, ocrPages }: PdfImportDetails) {
  return (ocrPages ? ` OCR recognized text on ${ocrPages} ${ocrPages === 1 ? 'page' : 'pages'}.` : '') +
    (pagesWithoutText ? ` Pages without text: ${pagesWithoutText}.` : '');
}

export function noPdfText(ocr?: PdfOcrOptions) {
  return !ocr ? 'No selectable text found. For scanned PDFs, enable OCR in Paste Lab in desktop Lode.'
    : 'No text found in this PDF, even with OCR.';
}

export function isPdfFile(file: File) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

export async function importPdfFile(file: File, signal: AbortSignal, progress: (value: PdfProgress) => void, options: PdfImportOptions = {}) {
  if (!isPdfFile(file)) throw new Error('Choose a PDF file to import.');
  if (file.size > pdfByteLimit) throw new Error('Choose a PDF no larger than 100 MiB.');
  const { extractPdf } = await import('./pdf-import');
  return extractPdf(file, signal, progress, options);
}
