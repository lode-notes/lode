import type { PdfImportOptions, PdfProgress } from './pdf-file';
import { preparePdfEngine, withPdfDocument } from './pdf-engine';
import { pdfLines, pdfMarkdown } from './pdf-markdown';
import type { startPdfOcr } from './pdf-ocr';

function readPdf(file: File, signal: AbortSignal, progress: (value: PdfProgress) => void): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    signal.addEventListener('abort', abort, { once: true });
    reader.onloadend = () => signal.removeEventListener('abort', abort);
    reader.onabort = () => reject(signal.reason);
    reader.onerror = () => reject(new Error('Could not read this PDF.'));
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onprogress = ({ loaded }) => progress({ phase: 'read', loaded, total: file.size });
    reader.readAsArrayBuffer(file);
  });
}

export async function extractPdf(file: File, signal: AbortSignal, progress: (value: PdfProgress) => void,
  { plain, forceOcr, ocr: options, metadata, onPage, onOcrError }: PdfImportOptions) {
  const { pdfjs, createWorker } = await preparePdfEngine(signal, () => progress({ phase: 'setup' }));
  signal.throwIfAborted();
  progress({ phase: 'read', loaded: 0, total: file.size });
  const data = await readPdf(file, signal, progress);
  signal.throwIfAborted();
  progress({ phase: 'open' });

  return withPdfDocument({ pdfjs, createWorker }, data, signal, async (pdf, stopped, lifetime) => {
    let ocr: Awaited<ReturnType<typeof startPdfOcr>> | undefined;
    const info = metadata ? await Promise.race([pdf.getMetadata().then(({ info }) => info as Record<string, unknown>).catch(() => undefined), stopped]) : undefined;
    const fields: Record<string, string | number> | undefined = metadata ? { pages: pdf.numPages } : undefined;
    if (fields && info) {
      for (const [source, name] of [['Title', 'title'], ['Author', 'author'], ['Subject', 'subject'], ['Keywords', 'keywords'], ['CreationDate', 'created']]) {
        const value = info[source];
        if (typeof value === 'string' && value.trim()) fields[name] = value.trim().slice(0, 1000);
      }
    }
    const pages: (string | ReturnType<typeof pdfLines> | { markdown: string })[] = [];
    let ocrPages = 0;
    let ocrFailed = false;
    progress({ phase: 'extract', completed: 0, total: pdf.numPages });
    for (let number = 1; number <= pdf.numPages; number++) {
      signal.throwIfAborted();
      const page = await Promise.race([pdf.getPage(number), stopped]);
      let extracted: string | ReturnType<typeof pdfLines> | undefined;
      if (!forceOcr) {
        const [content, tree] = await Promise.race([Promise.all([
          page.getTextContent({ includeMarkedContent: !plain }),
          plain ? null : page.getStructTree().catch(() => null),
        ]), stopped]);
        extracted = plain
          ? content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').trim()
          : pdfLines(content.items, tree);
      }
      if (extracted?.length) {
        pages.push(extracted);
        onPage?.(number, typeof extracted === 'string' ? extracted : extracted.map(({ text }) => text).join('\n'));
      }
      else if (options && !ocrFailed) {
        try {
          if (!ocr) {
            let engine = options;
            if (typeof engine === 'function') {
              progress({ phase: 'ocr-setup', page: number, total: pdf.numPages });
              engine = await Promise.race([engine(lifetime), stopped]);
            }
            progress({ phase: 'ocr', page: number, total: pdf.numPages });
            const { startPdfOcr } = await Promise.race([import('./pdf-ocr'), stopped]);
            ocr = await Promise.race([startPdfOcr(engine, lifetime, plain), stopped]);
          } else {
            progress({ phase: 'ocr', page: number, total: pdf.numPages });
          }
          const { text, markdown } = await Promise.race([ocr(page), stopped]);
          if (text) {
            pages.push(markdown && !plain ? { markdown } : text);
            onPage?.(number, text);
            ocrPages++;
          }
        } catch (error) {
          if (!onOcrError || signal.aborted) throw error;
          ocrFailed = true;
          onOcrError();
        }
      }
      page.cleanup();
      progress({ phase: 'extract', completed: number, total: pdf.numPages });
    }
    return {
      text: plain ? pages.join('\n\n') : pdfMarkdown(pages),
      pagesWithoutText: pdf.numPages - pages.length,
      ocrPages,
      metadata: fields,
    };
  });
}
