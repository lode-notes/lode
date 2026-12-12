import { createHash } from 'node:crypto';
import { readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assetTypes, cssAssets, isEmbeddedAsset, maxThemeBytes, validateThemeCss } from '../src/lib/theme-css.mjs';
import { parseManifest } from '../src/lib/theme-manifest.mjs';

async function inside(root, name) {
  if (!name || isAbsolute(name) || /[:?#\\]/.test(name)) throw new Error(`Use an asset path relative to the theme folder: ${name}`);
  const file = await realpath(resolve(root, name));
  const back = relative(root, file);
  if (!back || back === '..' || back.startsWith(`..${sep}`) || isAbsolute(back)) throw new Error(`Asset is outside the theme folder: ${name}`);
  return file;
}

async function bounded(file, limit) {
  const info = await stat(file);
  if (!info.isFile() || info.size > limit) throw new Error(`File exceeds the size limit: ${file}`);
  const bytes = await readFile(file);
  if (bytes.length > limit) throw new Error(`File exceeds the size limit: ${file}`);
  return bytes;
}

export async function buildTheme(folder, screenshot) {
  const root = await realpath(folder);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const manifest = parseManifest(JSON.parse(decoder.decode(await bounded(await inside(root, 'manifest.json'), 16384))));
  const source = decoder.decode(await bounded(await inside(root, 'theme.css'), maxThemeBytes)).replace(/^@charset\s+"utf-8"\s*;/i, '');
  const embedded = new Map();
  let cursor = 0;
  let css = '';
  for (const asset of cssAssets(source)) {
    if (isEmbeddedAsset(asset.value) || asset.value.startsWith('#')) continue;
    if (!embedded.has(asset.value)) {
      const file = await inside(root, asset.value);
      const ext = extname(file).slice(1).toLowerCase();
      if (!Object.hasOwn(assetTypes, ext)) throw new Error(`Unsupported font or image format: ${asset.value}`);
      embedded.set(asset.value, `data:${assetTypes[ext]};base64,${(await bounded(file, maxThemeBytes)).toString('base64')}`);
    }
    const url = JSON.stringify(embedded.get(asset.value));
    css += source.slice(cursor, asset.start) + (asset.quoted ? url : `url(${url})`);
    if (css.length > maxThemeBytes) throw new Error('Theme exceeds 4 MB after bundling assets.');
    cursor = asset.end;
  }
  css = validateThemeCss(css + source.slice(cursor));
  let image;
  if (screenshot) {
    const file = await inside(root, screenshot);
    const type = assetTypes[extname(file).slice(1).toLowerCase()];
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) throw new Error('Use a PNG, JPEG, or WebP screenshot.');
    image = `data:${type};base64,${(await bounded(file, 750000)).toString('base64')}`;
  }
  const content = JSON.stringify({ format: 1, manifest, css, image }) + '\n';
  if (Buffer.byteLength(content) > maxThemeBytes) throw new Error('Theme package exceeds 4 MB.');
  return { manifest, content, sha256: createHash('sha256').update(content).digest('hex') };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [folder, output, screenshot] = process.argv.slice(2);
    if (!folder) throw new Error('Usage: npm run pack:theme -- <theme-folder> [output.lode-theme] [screenshot relative to theme folder]');
    const { manifest, content, sha256 } = await buildTheme(folder, screenshot);
    const path = resolve(output ?? `${manifest.id}-${manifest.version}.lode-theme`);
    if (!path.endsWith('.lode-theme')) throw new Error('Output must have the .lode-theme extension.');
    const temporary = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
    await writeFile(temporary, content, { flag: 'wx' });
    try { await rename(temporary, path); }
    finally { await rm(temporary, { force: true }); }
    console.log(`${path}\nSHA-256 ${sha256}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
