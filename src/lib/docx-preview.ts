import { renderAsync } from 'docx-preview';
import { t } from './i18n.svelte';
import { docxByteLimit } from './docx-file';

const maxExpandedBytes = 96 * 1024 * 1024;
const maxPartBytes = 24 * 1024 * 1024;
const maxParts = 2048;

async function checkDeflate(part: Blob, size: number, signal: AbortSignal) {
  const reader = part.stream().pipeThrough(new DecompressionStream('deflate-raw'), { signal }).getReader();
  let expanded = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return expanded === size;
      expanded += value.byteLength;
      if (expanded > size) return false;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Check standard ZIP metadata and actual expansion before the renderer allocates the parts.
async function validatePackage(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>, signal: AbortSignal) {
  const data = ArrayBuffer.isView(bytes)
    ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new DataView(bytes);
  const u16 = (offset: number) => data.getUint16(offset, true);
  const u32 = (offset: number) => data.getUint32(offset, true);
  const invalid = () => new Error(t('This file is not a supported Word document.'));
  const tooLarge = () => new Error(t('This Word document is too large to preview.'));
  const earliestFooter = Math.max(0, data.byteLength - 22 - 0xffff);
  let footer = data.byteLength - 4;
  while (footer >= earliestFooter && u32(footer) !== 0x06054b50) footer--;
  if (footer < earliestFooter || footer + 22 > data.byteLength || footer + 22 + u16(footer + 20) !== data.byteLength ||
    u32(0) !== 0x04034b50 || u32(footer + 4) !== 0 || u16(footer + 8) !== u16(footer + 10)) throw invalid();

  const count = u16(footer + 10);
  let entry = u32(footer + 16);
  const directory = entry;
  if (!count || entry + u32(footer + 12) !== footer) throw invalid();
  if (count > maxParts) throw tooLarge();
  const compressedParts: { start: number; end: number; size: number }[] = [];
  let expanded = 0;
  for (let i = 0; i < count; i++) {
    if (entry + 46 > footer || u32(entry) !== 0x02014b50 || u16(entry + 34) !== 0) throw invalid();
    const method = u16(entry + 10);
    const packedSize = u32(entry + 20);
    const size = u32(entry + 24);
    const local = u32(entry + 42);
    entry += 46 + u16(entry + 28) + u16(entry + 30) + u16(entry + 32);
    expanded += size;
    if (size > maxPartBytes || expanded > maxExpandedBytes) throw tooLarge();
    if (local + 30 > directory || u32(local) !== 0x04034b50) throw invalid();
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    const end = start + packedSize;
    if (end > directory || (method !== 8 && (method !== 0 || packedSize !== size))) throw invalid();
    if (method === 8) compressedParts.push({ start, end, size });
  }
  if (entry !== footer) throw invalid();
  const archive = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  for (const { start, end, size } of compressedParts) {
    signal.throwIfAborted();
    if (!await checkDeflate(new Blob([archive.subarray(start, end)]), size, signal)) throw invalid();
  }
}

export async function previewDocx(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>, signal: AbortSignal) {
  if (bytes.byteLength > docxByteLimit) throw new Error(t('Choose a Word document no larger than 25 MiB.'));
  await validatePackage(bytes, signal);
  signal.throwIfAborted();

  // Render into inert template content; only put the result in a sandboxed document.
  const template = document.createElement('template');
  const styles = template.content.appendChild(document.createElement('div'));
  const body = template.content.appendChild(document.createElement('div'));
  await renderAsync(bytes, body, styles, { renderAltChunks: false, useBase64URL: true });
  signal.throwIfAborted();
  for (const link of body.querySelectorAll('a')) link.removeAttribute('href');
  // CSS text is serialized as raw HTML inside style elements.
  for (const style of styles.querySelectorAll('style')) style.textContent = style.textContent?.replaceAll('<', '\\3c ') ?? '';
  return `<!doctype html><html><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
    ${styles.innerHTML}
    <style>
      body { margin: 0; }
      .docx-wrapper { align-items: safe center; }
      @media (max-width: 850px) {
        .docx-wrapper { padding: 8px; }
        .docx-wrapper > section.docx { width: 100% !important; padding: 16px !important; overflow: auto; }
      }
    </style>
    </head><body>${body.innerHTML}</body></html>`;
}
