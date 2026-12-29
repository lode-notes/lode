import { isTauri } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { open } from '@tauri-apps/plugin-fs';
import { downloadBlob } from './browser-download';
import { t } from './i18n.svelte';
import { mobileApp } from './mobile';
import { writeBytes } from './vault';

async function diagramPng(svg: string) {
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = document.documentElement;
  const [, , width, height] = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (!(width > 0 && height > 0 && Number.isFinite(width + height))) throw new Error(t('The diagram has no exportable size.'));
  const scale = Math.min(2, 4096 / Math.max(width, height));
  const canvas = window.document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  root.setAttribute('width', String(canvas.width));
  root.setAttribute('height', String(canvas.height));
  const image = new Image();
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' }));
  try {
    image.src = url;
    await image.decode();
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t('Could not create the diagram image.'));
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error(t('Could not create the diagram image.'))), 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function saveDiagram(blob: Blob, extension: 'svg' | 'png') {
  const name = `diagram.${extension}`;
  if (!isTauri() || mobileApp) { downloadBlob(blob, name); return true; }
  const target = await save({ title: t('Save diagram'), defaultPath: name, filters: [
    { name: extension.toUpperCase(), extensions: [extension] },
  ] });
  if (!target) return false;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const file = await open(target, { write: true, create: true, truncate: true });
  try { await writeBytes(file, bytes); }
  finally { await file.close(); }
  return true;
}

export function diagramExportControls(svg: string, status: HTMLElement) {
  const controls = document.createElement('div');
  controls.className = 'mermaid-controls';
  const actions = [
    [t('Copy PNG'), async () => {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error(t('Image clipboard is unavailable.'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': diagramPng(svg) })]);
      return t('Copied PNG');
    }],
    [t('Copy SVG markup'), async () => {
      await navigator.clipboard.writeText(svg);
      return t('Copied SVG markup');
    }],
    [t('Save PNG'), async () => await saveDiagram(await diagramPng(svg), 'png') ? t('Saved PNG') : ''],
    [t('Save SVG'), async () => await saveDiagram(new Blob([svg], { type: 'image/svg+xml' }), 'svg') ? t('Saved SVG') : ''],
  ] as const;
  const buttons = actions.map(([label, run]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = label;
    button.addEventListener('click', async () => {
      buttons.forEach((item) => { item.disabled = true; });
      status.textContent = '';
      try { status.textContent = await run(); }
      catch (error) { status.textContent = t('Diagram export failed: {reason}', { reason: String(error).slice(0, 180) }); }
      finally { buttons.forEach((item) => { item.disabled = false; }); }
    });
    controls.append(button);
    return button;
  });
  controls.append(status);
  return controls;
}
