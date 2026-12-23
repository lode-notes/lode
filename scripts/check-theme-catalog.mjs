import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { maxThemeBytes } from '../src/lib/theme-css.ts';
import { compareStyleVersions, decodeStylePackage } from '../src/lib/theme-package.ts';

const [folder, option, ...extra] = process.argv.slice(2);
if (!folder || (option && option !== '--write') || extra.length) {
  console.error('Usage: node scripts/check-theme-catalog.mjs <catalog-folder> [--write]');
  process.exit(1);
}

const root = resolve(folder);
try {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const themes = new Map();
  for (const tier of ['sanitized', 'advanced']) {
    const group = join(root, tier);
    if (!(await lstat(group)).isDirectory()) throw new Error(`${tier} must be a directory.`);
    for (const theme of await readdir(group, { withFileTypes: true })) {
      if (theme.name === '.gitkeep' && theme.isFile()) continue;
      if (!theme.isDirectory() || themes.has(theme.name)) throw new Error(`Invalid or duplicate theme folder: ${tier}/${theme.name}`);
      const directory = join(group, theme.name);
      let newest;
      for (const file of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, file.name);
        const label = `${tier}/${theme.name}/${file.name}`;
        if (!file.isFile() || !file.name.endsWith('.lode-theme') || (await lstat(path)).size > maxThemeBytes) {
          throw new Error(`Expected a .lode-theme package under 4 MB: ${label}`);
        }
        try {
          const bytes = await readFile(path);
          const { id, name, author, description, version } = decodeStylePackage(decoder.decode(bytes), tier);
          if (id !== theme.name || file.name !== `${version}.lode-theme`) throw new Error('The path must match the manifest ID and version.');
          if ([name, author, description].some((value) => /[\u0080-\u009f]/.test(value))) throw new Error('Catalog text must be free of control characters.');
          if (!newest || compareStyleVersions(version, newest.version) > 0) {
            newest = { id, name, author, description, version, tier, sha256: createHash('sha256').update(bytes).digest('hex') };
          }
        } catch (problem) {
          throw new Error(`${label}: ${problem.message}`);
        }
      }
      if (!newest) throw new Error(`Theme folder has no releases: ${tier}/${theme.name}`);
      themes.set(theme.name, newest);
    }
  }
  const listings = [...themes.keys()].sort().map((id) => themes.get(id));
  const catalog = JSON.stringify({ format: 2, themes: listings }, null, 2) + '\n';
  if (listings.length > 1000 || Buffer.byteLength(catalog) > 1024 * 1024) throw new Error('The catalog exceeds Lode’s size limit.');
  const index = join(root, 'themes.json');
  const indexInfo = await lstat(index).catch((problem) => {
    if (problem.code !== 'ENOENT') throw problem;
  });
  if (indexInfo && !indexInfo.isFile()) throw new Error('themes.json must be a regular file.');
  if (option === '--write') await writeFile(index, catalog);
  else if (!indexInfo || indexInfo.size !== Buffer.byteLength(catalog) || await readFile(index, 'utf8') !== catalog) {
    throw new Error('themes.json is stale. Regenerate it with --write and commit it alongside the packages.');
  }
  console.log(`Validated ${listings.length} catalog listings and their packages.`);
} catch (problem) {
  console.error(problem.message);
  process.exitCode = 1;
}
