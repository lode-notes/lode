import { invoke, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { readFile, stat } from '@tauri-apps/plugin-fs';
import { styleTokens } from './theme';
import { parseManifest, styleLabel, styleRecord } from './theme-manifest.mjs';
import type { StyleManifest } from './theme-manifest.mjs';
import { maxSnippetBytes, maxThemeBytes, validateThemeCss } from './theme-css.mjs';
import { mobileApp } from './mobile';

export type StylePackage = StyleManifest & { css: string; image?: string };
export type CatalogEntry = Omit<StyleManifest, 'modes' | 'layout'> & { repository: string; tag: string; asset: string; sha256: string };
export type StyleOrigin = { repository: string; source: string; sha256: string };
export type StyleRelease = { theme: StylePackage; origin?: StyleOrigin };
export type InstalledStyle = { current: StyleRelease; previous?: StyleRelease };
export type CssSnippet = { id: string; name: string; css: string; enabled: boolean };
export type StyleLibrary = { installed: InstalledStyle[]; snippets: CssSnippet[] };
export const emptyLibrary: StyleLibrary = { installed: [], snippets: [] };
export const libraryLimit = 64;
const utf8 = new TextDecoder('utf-8', { fatal: true });

export function decodeStylePackage(text: string): StylePackage {
  if (new TextEncoder().encode(text).length > maxThemeBytes) throw new Error('Theme packages are limited to 4 MB.');
  const { format, manifest, css, image } = styleRecord(JSON.parse(text));
  if (format !== 1) throw new Error('This theme package requires a different Lode theme API.');
  if (image !== undefined && (typeof image !== 'string' || image.length > 1024 * 1024 || !/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/]+={0,2}$/i.test(image))) {
    throw new Error('The screenshot must be a bundled PNG, JPEG, or WebP image under 1 MB encoded.');
  }
  return { ...parseManifest(manifest), css: validateThemeCss(css, maxThemeBytes, styleTokens), image };
}

export function decodeLocalStyle(filename: string, text: string): StylePackage {
  if (!filename.toLowerCase().endsWith('.css')) return decodeStylePackage(text);
  const name = filename.slice(0, -4).trim().slice(0, 80) || 'Local theme';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 26) || 'theme';
  // Use the filename (not CSS contents) so author edits preserve identity.
  let hash = 2166136261;
  for (const char of filename.toLowerCase()) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  return { id: `local.${slug}-${(hash >>> 0).toString(36)}`, name, version: '0.0.0', author: 'Local stylesheet',
    description: 'Imported from a CSS file.', modes: ['dark', 'light'], css: validateThemeCss(text, maxThemeBytes, styleTokens) };
}

export function makeSnippet(name: string, css: string, existing?: CssSnippet): CssSnippet {
  return { id: existing?.id ?? crypto.randomUUID(), name: styleLabel(name.trim().slice(0, 80), 80), enabled: existing?.enabled ?? false, css: validateThemeCss(css, maxSnippetBytes) };
}

export function compareStyleVersions(a: string, b: string) {
  const av = a.split('.').map(Number), bv = b.split('.').map(Number);
  return av[0] - bv[0] || av[1] - bv[1] || av[2] - bv[2];
}

export function installStyle(library: StyleLibrary, release: StyleRelease): StyleLibrary {
  const existing = library.installed.find(({ current }) => current.theme.id === release.theme.id);
  if (!existing && library.installed.length >= libraryLimit) throw new Error('Remove an installed theme before adding more.');
  const origin = release.origin;
  if (existing && origin && ![existing.current, existing.previous].some((old) =>
    old?.origin?.repository === origin.repository && old?.origin?.source === origin.source)) {
    throw new Error('That theme ID is already installed from another source. Remove it first if you want to switch sources.');
  }
  if (existing && JSON.stringify(existing.current) === JSON.stringify(release)) return library;
  const item = { current: release, previous: existing?.current };
  return { ...library, installed: existing ? library.installed.map((old) => old === existing ? item : old) : [...library.installed, item] };
}

let database: Promise<IDBDatabase> | undefined;
function openLibrary() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('lode-style-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('profile');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Another Lode window is keeping the theme library open.'));
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); database = undefined; };
      resolve(request.result);
    };
  }).catch((error) => { database = undefined; throw error; });
}

export async function readStyleLibrary(): Promise<StyleLibrary> {
  const db = await openLibrary();
  return new Promise((resolve, reject) => {
    const request = db.transaction('profile', 'readonly').objectStore('profile').get('library');
    request.onsuccess = () => resolve(request.result ?? emptyLibrary);
    request.onerror = () => reject(request.error);
  });
}

export async function writeStyleLibrary(library: StyleLibrary) {
  const releases = library.installed.flatMap(({ current, previous }) => previous ? [current, previous] : [current]);
  const size = releases.reduce((total, { theme }) => total + theme.css.length + (theme.image?.length ?? 0), 0) +
    library.snippets.reduce((total, item) => total + item.css.length, 0);
  if (size > 32 * 1024 * 1024) throw new Error('The theme library is full. Remove a theme or snippet before adding more.');
  const db = await openLibrary();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('profile', 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Could not save the theme library.'));
    tx.objectStore('profile').put(library, 'library');
  });
}

export async function readStyleFile(path: string, limit = maxThemeBytes) {
  const info = await stat(path);
  if (!info.isFile || info.size > limit) throw new Error(`Choose a file under ${Math.floor(limit / 1024)} KB.`);
  const bytes = await readFile(path);
  if (bytes.length > limit) throw new Error('The selected file exceeds the size limit.');
  return utf8.decode(bytes);
}

export async function pickStyleFile(kind: 'theme' | 'snippet' | 'watch') {
  const extensions = kind === 'snippet' ? ['css'] : ['lode-theme', 'css'];
  const limit = kind === 'snippet' ? maxSnippetBytes : maxThemeBytes;
  const title = kind === 'watch' ? 'Watch a theme source file' : kind === 'theme' ? 'Install a CSS theme' : 'Import a CSS snippet';
  if (isTauri() && !mobileApp) {
    const path = await open({ title, filters: [{ name: 'Lode stylesheets', extensions }] });
    if (path) return { path, name: path.split(/[/\\]/).at(-1)!, text: await readStyleFile(path, limit) };
    return;
  }
  const file = await new Promise<File | undefined>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = extensions.map((ext) => `.${ext}`).join(',');
    input.onchange = () => resolve(input.files?.[0]);
    input.oncancel = () => resolve(undefined);
    input.click();
  });
  if (file) {
    if (file.size > limit) throw new Error(`Choose a file under ${Math.floor(limit / 1024)} KB.`);
    return { name: file.name, text: utf8.decode(await file.arrayBuffer()) };
  }
}

export type CatalogView = { themes: CatalogEntry[]; stale: boolean; repository: string };
export const browseStyleCatalog = (repositoryName: string) => invoke<CatalogView>('style_catalog', { repositoryName });

export async function downloadStyle(repository: string, entry: CatalogEntry): Promise<StyleRelease> {
  const bytes = await invoke<ArrayBuffer>('style_download', { repositoryName: repository, id: entry.id, sha256: entry.sha256 });
  const theme = decodeStylePackage(utf8.decode(bytes));
  if (theme.id !== entry.id || theme.version !== entry.version) throw new Error('The theme ID or version differs from the catalog listing.');
  return { theme, origin: { repository, source: entry.repository, sha256: entry.sha256 } };
}
