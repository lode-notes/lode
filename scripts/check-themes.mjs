import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { buildTheme } from './pack-theme.mjs';
import { validateThemeCss } from '../src/lib/theme-css.mjs';

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } });
test.after(() => server.close());
const { decodeStylePackage, installStyle, emptyLibrary } = await server.ssrLoadModule('/src/lib/style-library.ts');
const { normalizeTheme, setPaletteOverrides, colorValue, selectThemeFamily, setAppearanceTypography } = await server.ssrLoadModule('/src/lib/theme.ts');
const { themeFamilies, themePresets } = await server.ssrLoadModule('/src/lib/theme-presets.ts');

test('reference themes pack and validate with both modes', async () => {
  for (const name of ['folio', 'switchyard']) {
    const built = await buildTheme(`templates/themes/${name}`);
    const theme = decodeStylePackage(built.content);
    assert.equal(theme.id, `lode.${name}`);
    assert.equal(theme.modes.length, 2);
    assert.match(theme.css, /data-lode-part/);
    assert.match(built.sha256, /^[0-9a-f]{64}$/);
  }
});

test('offline asset packaging preserves embedded URLs and bounds reads to the source folder', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lode-theme-'));
  try {
    await writeFile(join(root, 'manifest.json'), JSON.stringify({ id: 'test.assets', name: 'Assets', author: 'Test', description: 'Test assets', version: '1.0.0', modes: ['dark'] }));
    await writeFile(join(root, 'mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"/>');
    const path = join(root, 'theme.css');
    await writeFile(path, `:root { --icon: url(mark.svg); --icon2: image-set('mark.svg' 1x); }`);
    const { css } = decodeStylePackage((await buildTheme(root)).content);
    assert.equal(css.match(/data:image\/svg\+xml;base64,/g).length, 2);
    await writeFile(path, `a { background: url('https://example.com/remote.png'); }`);
    await assert.rejects(buildTheme(root), /relative to the theme folder/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('unsafe and malformed stylesheet inputs fail before a theme replaces the current one', () => {
  for (const css of [
    '@import "https://example.com";', '@\\69mport "https://example.com";',
    'a { background: url(https://example.com/a); }', 'a { background: image-set("https://example.com" 1x); }',
    'a { color: red; }} b { color: blue; }', 'a { background: url("data:text/html;base64,AAAA"); }',
  ]) assert.throws(() => validateThemeCss(css), undefined, css);
  assert.doesNotThrow(() => validateThemeCss('@media (min-width: 600px) { a { content: "url(ignored)"; filter: url(#effect); } }'));
  assert.throws(() => decodeStylePackage(JSON.stringify({ format: 1, manifest: {}, css: '' })), /theme ID/);
});

test('updates keep a rollback release and preserve palette and typography overrides by identity', async () => {
  const original = decodeStylePackage((await buildTheme('templates/themes/folio')).content);
  const old = { theme: original, origin: { repository: 'lode/catalog', source: 'lode/folio', sha256: 'one' } };
  const next = { theme: { ...original, version: '1.1.0' }, origin: { ...old.origin, sha256: 'two' } };
  let library = installStyle(emptyLibrary, old);
  library = installStyle(library, next);
  assert.deepEqual(library.installed[0], { current: next, previous: old });
  assert.throws(() => installStyle(library, { ...next, origin: { ...next.origin, source: 'someone/else' } }), /another source/);
  const theme = normalizeTheme({ styles: { dark: original.id }, colors: { dark: { accent: '#bca8ee' } } });
  const customized = setAppearanceTypography(setPaletteOverrides(theme, { accent: '#123456' }), { bodySize: 20, smartDashes: false });
  assert.equal(colorValue(customized, 'accent'), '#123456');
  assert.equal(customized.styleTypography[original.id].bodySize, 20);
  assert.equal(customized.styleTypography[original.id].smartDashes, undefined);
  const defaults = { colors: { accent: '#445566' } };
  assert.equal(colorValue(setPaletteOverrides(customized, {}), 'accent', 'dark', defaults), '#445566');
  assert.equal(colorValue(selectThemeFamily(customized, 'classic'), 'accent'), '#bca8ee');
});

test('every built-in palette has exactly one family and a companion of the opposite mode', () => {
  const paired = [];
  for (const [family, { dark, light }] of Object.entries(themeFamilies)) {
    if (family === 'classic') continue; // Graphite/Paper are the defaults, without stored preset IDs.
    assert.equal(themePresets[dark]?.mode, 'dark', family);
    assert.equal(themePresets[light]?.mode, 'light', family);
    paired.push(dark, light);
  }
  assert.deepEqual(paired.sort(), Object.keys(themePresets).sort());
});
