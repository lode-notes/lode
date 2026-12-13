import { join } from '@tauri-apps/api/path';
import { open as chooseFolder } from '@tauri-apps/plugin-dialog';
import { exists, mkdir, open, remove } from '@tauri-apps/plugin-fs';
import { mobileApp, saveMobileExport } from '../../lib/mobile';
import type { DesktopVault } from '../../lib/vault';
import type { PublishedSite } from './site';

const encoder = new TextEncoder();
const maxImageBytes = 32 * 1024 * 1024;

async function createSiteFolder(parent: string, signal: AbortSignal) {
  for (let number = 1; ; number++) {
    signal.throwIfAborted();
    const path = await join(parent, number === 1 ? 'lode-site' : `lode-site-${number}`);
    if (await exists(path)) continue;
    try {
      await mkdir(path);
      return path;
    } catch (error) {
      if (!await exists(path)) throw error;
    }
  }
}

export async function saveSite(site: PublishedSite, vault: DesktopVault, signal: AbortSignal) {
  signal.throwIfAborted();
  if (mobileApp) return saveMobileExport({ type: 'site', project: vault.name, files: [...site.files], images: [...site.images] });
  const parent = await chooseFolder({ title: 'Choose where to export the website', directory: true, recursive: true });
  if (!parent) return;
  const destination = await createSiteFolder(parent, signal);
  const created = [destination];
  const write = async (relative: string, bytes: Uint8Array) => {
    signal.throwIfAborted();
    const path = await join(destination, ...relative.split('/'));
    const file = await open(path, { createNew: true, write: true });
    created.push(path);
    try {
      for (let offset = 0; offset < bytes.length;) {
        signal.throwIfAborted();
        const count = await file.write(bytes.subarray(offset, offset + 512 * 1024));
        if (!count) throw new Error('The file could not be written.');
        offset += count;
      }
    } finally {
      await file.close();
    }
  };
  try {
    for (const folder of site.images.size ? ['notes', 'images'] : ['notes']) {
      signal.throwIfAborted();
      const path = await join(destination, folder);
      await mkdir(path);
      created.push(path);
    }
    for (const [source, relative] of site.images) {
      try {
        await write(relative, await vault.readAttachmentWithin(source, maxImageBytes, signal));
      } catch (error) {
        throw new Error(`Could not include “${source}”. ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const [relative, html] of site.files) await write(relative, encoder.encode(html));
    signal.throwIfAborted();
    return join(destination, 'index.html');
  } catch (error) {
    let cleaned = true;
    for (const path of created.reverse()) {
      try { await remove(path); }
      catch { cleaned = false; }
    }
    if (cleaned) throw error;
    throw new Error(`${error instanceof Error ? error.message : String(error)} An incomplete export remains at ${destination}.`);
  }
}
